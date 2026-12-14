package contest

import (
	"encoding/json"
	"fmt"
	"testing"
)

func fixture(kind string, n int) Event {
	e := Event{ID: ID(), Title: "测试", Type: kind, Club: 1, Status: "draft", Rules: Defaults(kind), RoundSeconds: 60, NominationDeadline: 100}
	e.Rules.Count = n
	for i := 0; i < n+2; i++ {
		e.Entries = append(e.Entries, Entry{ID: fmt.Sprint(i), Title: fmt.Sprint(i), Status: "active"})
	}
	return e
}
func fill(t *testing.T, e *Event) {
	t.Helper()
	s := e.Active()
	if s.Status == "ready" {
		s.Status = "open"
	}
	for _, u := range s.Units {
		if len(u.Entries) == 1 {
			continue
		}
		for i, id := range u.Entries {
			v := map[string]int{id: 1}
			if u.ScoreMode {
				v = map[string]int{}
				for j, x := range u.Entries {
					v[x] = 1
					if j <= i {
						v[x] = 10
					}
				}
			}
			for k := 0; k <= i; k++ {
				if err := e.Vote(s.ID, u.ID, fmt.Sprintf("%d-%d", i, k), ID(), v, s.Deadline-1); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
}
func TestMoeByesAndMedals(t *testing.T) {
	for _, n := range []int{4, 5, 8, 31, 32} {
		e := fixture("moe", n)
		if err := e.Publish(0); err != nil {
			t.Fatal(err)
		}
		if err := e.Confirm(100, "", nil); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 20 && e.Status != "completed"; i++ {
			fill(t, &e)
			if err := e.Confirm(e.Active().Deadline, "", nil); err != nil {
				t.Fatal(err)
			}
		}
		if e.Status != "completed" || len(e.Results) != 3 {
			t.Fatalf("%d incomplete: %+v", n, e.Results)
		}
		if !sameIDs(e.Results, e.Results) {
			t.Fatal("duplicate medals")
		}
	}
}
func TestVotingIdempotencyDeadlineAndReplacement(t *testing.T) {
	e := fixture("moe", 4)
	e.Publish(0)
	e.Confirm(100, "", nil)
	s := e.Active()
	s.Status = "open"
	u := s.Units[0]
	key := ID()
	v := map[string]int{u.Entries[0]: 1}
	if err := e.Vote(s.ID, u.ID, "actor", key, v, 101); err != nil {
		t.Fatal(err)
	}
	if err := e.Vote(s.ID, u.ID, "actor", key, v, 102); err != nil {
		t.Fatal(err)
	}
	if len(s.Units[0].History) != 0 {
		t.Fatal("retry duplicated history")
	}
	if err := e.Vote(s.ID, u.ID, "actor", key, map[string]int{u.Entries[1]: 1}, 103); err == nil {
		t.Fatal("changed idempotency accepted")
	}
	if e.Vote(s.ID, u.ID, "actor", ID(), v, s.Deadline) == nil {
		t.Fatal("accepted deadline vote")
	}
	if err := e.Vote(s.ID, u.ID, "actor", ID(), map[string]int{u.Entries[1]: 1}, 104); err != nil {
		t.Fatal(err)
	}
	if len(s.Units[0].Ballots) != 1 || len(s.Units[0].History) != 1 {
		t.Fatal("replacement failed")
	}
}
func TestTwelveBothModes(t *testing.T) {
	for _, mode := range []string{"votes", "score"} {
		e := fixture("twelve", 24)
		e.Rules.Mode = mode
		e.Publish(0)
		e.Confirm(100, "", nil)
		for step := 0; step < 10 && e.Status != "completed"; step++ {
			fill(t, &e)
			s := e.Active()
			p, err := e.Preview(s.Deadline)
			if err != nil {
				t.Fatal(err)
			}
			if s.Kind == "runoff" && len(p.Ties) > 0 {
				d := map[string][]string{}
				for _, u := range s.Units {
					d[u.ID] = u.Entries
				}
				err = e.Confirm(s.Deadline, "再次平票裁定", d)
			} else {
				err = e.Confirm(s.Deadline, "", nil)
			}
			if err != nil {
				t.Fatal(err)
			}
		}
		if e.Status != "completed" || len(e.Results) != 12 {
			t.Fatalf("%s incomplete: %s %d", mode, e.Status, len(e.Results))
		}
	}
}
func TestTieRunoffAndEmptyGuard(t *testing.T) {
	e := fixture("moe", 4)
	e.Publish(0)
	e.Confirm(100, "", nil)
	s := e.Active()
	s.Status = "open"
	if _, err := e.Preview(s.Deadline); err == nil {
		t.Fatal("empty vote accepted")
	}
	for _, u := range s.Units {
		for _, id := range u.Entries {
			e.Vote(s.ID, u.ID, id, ID(), map[string]int{id: 1}, s.Deadline-1)
		}
	}
	if err := e.Confirm(s.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.Active().Kind != "runoff" {
		t.Fatal("missing runoff")
	}
	run := e.Active()
	fill(t, &e)
	if err := e.Confirm(run.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.Active().Kind != "moe" {
		t.Fatal("parent did not advance")
	}
}

// Resolved is serialized with omitempty, so stages reloaded from storage have a
// nil map. Decision and runoff-settle paths must initialize it instead of
// panicking (assignment to entry in nil map).
func TestTieDecisionAfterStorageReload(t *testing.T) {
	e := fixture("moe", 4)
	e.Publish(0)
	e.Confirm(100, "", nil)
	s := e.Active() // qualify: one unit, take = count, n+2 fixture entries
	s.Status = "open"
	for i, x := range s.Units[0].Entries {
		for k := 0; k <= i; k++ { // distinct totals keep the cut line clear of ties
			if err := e.Vote(s.ID, s.Units[0].ID, fmt.Sprintf("%d-%d", i, k), ID(), map[string]int{x: 1}, s.Deadline-1); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := e.Confirm(s.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	s = e.Active() // moe round 1: two 1v1 units
	if s.Kind != "moe" || len(s.Units) != 2 {
		t.Fatalf("expected moe round, got %s", s.Kind)
	}
	s.Status = "open"
	u := s.Units[0]
	if err := e.Vote(s.ID, u.ID, "a", ID(), map[string]int{u.Entries[0]: 1}, s.Deadline-1); err != nil {
		t.Fatal(err)
	}
	if err := e.Vote(s.ID, u.ID, "b", ID(), map[string]int{u.Entries[1]: 1}, s.Deadline-1); err != nil {
		t.Fatal(err)
	}
	u2 := s.Units[1]
	if err := e.Vote(s.ID, u2.ID, "c", ID(), map[string]int{u2.Entries[0]: 1}, s.Deadline-1); err != nil {
		t.Fatal(err)
	}
	if err := e.Confirm(s.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.Active().Kind != "runoff" {
		t.Fatal("missing runoff")
	}
	raw, err := json.Marshal(e)
	if err != nil {
		t.Fatal(err)
	}
	var re Event
	if err := json.Unmarshal(raw, &re); err != nil {
		t.Fatal(err)
	}
	run := re.Active()
	if err := re.Vote(run.ID, run.Units[0].ID, "a", ID(), map[string]int{run.Units[0].Entries[0]: 1}, run.Deadline-1); err != nil {
		t.Fatal(err)
	}
	if err := re.Vote(run.ID, run.Units[0].ID, "b", ID(), map[string]int{run.Units[0].Entries[1]: 1}, run.Deadline-1); err != nil {
		t.Fatal(err)
	}
	if err := re.Confirm(run.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if re.Active().Status != "tie" {
		t.Fatal("expected tie state after repeated tie")
	}
	d := map[string][]string{run.Units[0].ID: run.Units[0].Entries}
	if err := re.Confirm(run.Deadline+1, "裁定", d); err != nil {
		t.Fatal(err)
	}
	m := re.Active() // medals, ready
	if m.Kind != "medals" {
		t.Fatalf("expected medals after decision, got %s/%s", m.Kind, m.Status)
	}
	m.Status = "open"
	for _, mu := range m.Units {
		if err := re.Vote(m.ID, mu.ID, "z", ID(), map[string]int{mu.Entries[0]: 1}, m.Deadline-1); err != nil {
			t.Fatal(err)
		}
	}
	if err := re.Confirm(m.Deadline+1, "", nil); err != nil {
		t.Fatal(err)
	}
	if re.Status != "completed" || len(re.Results) != 3 {
		t.Fatalf("decision did not settle: %s %v", re.Status, re.Results)
	}
}

func TestTwelveQualifyingRunoffKeepsVoteMode(t *testing.T) {
	e := fixture("twelve", 12)
	e.Rules.Mode = "score"
	if err := e.Publish(0); err != nil {
		t.Fatal(err)
	}
	if err := e.Confirm(100, "", nil); err != nil {
		t.Fatal(err)
	}
	s := e.Active()
	if _, err := e.Preview(s.Deadline); err == nil {
		t.Fatal("ready stage can settle")
	}
	s.Status = "open"
	u := s.Units[0]
	for _, id := range u.Entries {
		if err := e.Vote(s.ID, u.ID, id, ID(), map[string]int{id: 1}, s.Deadline-1); err != nil {
			t.Fatal(err)
		}
	}
	if err := e.Confirm(s.Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.Active().Kind != "runoff" || e.Active().Units[0].ScoreMode {
		t.Fatal("qualifying runoff changed to score mode")
	}
}

func TestContestNominationMergeFreezeAndReorder(t *testing.T) {
	e := fixture("moe", 4)
	if err := e.Publish(0); err != nil {
		t.Fatal(err)
	}
	x := Entry{Title: "同名角色", Sources: []Source{{Provider: "bangumi_character", ID: "1"}}}
	if err := e.Nominate("actor", x, false, 1); err != nil {
		t.Fatal(err)
	}
	if err := e.Nominate("another", x, false, 2); err == nil {
		t.Fatal("duplicate source accepted")
	}
	x.Sources = []Source{{Provider: "vndb_character", ID: "c1"}}
	if err := e.Nominate("actor", x, false, 3); err != nil {
		t.Fatal("cross-source same name must not auto-merge", err)
	}
	a, b := e.Entries[len(e.Entries)-2].ID, e.Entries[len(e.Entries)-1].ID
	if err := e.EditEntries([]string{a, b}, true); err != nil {
		t.Fatal(err)
	}
	if len(e.Entries[len(e.Entries)-2].Sources) != 2 || e.Entries[len(e.Entries)-1].Status != "excluded" {
		t.Fatal("merge lost source history")
	}
	if err := e.Confirm(100, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.EditEntry(Entry{ID: a, Title: "changed"}) == nil || e.EditEntries([]string{a}, false) == nil || e.Nominate("admin", x, true, 101) == nil {
		t.Fatal("frozen roster changed")
	}
	s := e.Active()
	order := append([]string{}, s.Units[0].Entries...)
	for i, j := 0, len(order)-1; i < j; i, j = i+1, j-1 {
		order[i], order[j] = order[j], order[i]
	}
	if err := e.Reorder(order); err != nil {
		t.Fatal(err)
	}
	s.Status = "open"
	if err := e.Reorder(order); err == nil {
		t.Fatal("open unit reordered")
	}
}

func TestContestExactAverageAndDecisionOrder(t *testing.T) {
	if compare(Score{Total: 5, Count: 1}, Score{Total: 10, Count: 2}, true) != 0 {
		t.Fatal("equivalent averages do not tie")
	}
	if compare(Score{Total: 11, Count: 2}, Score{Total: 5, Count: 1}, true) >= 0 {
		t.Fatal("averages sorted incorrectly")
	}
	if compare(Score{Total: 2, Override: 1}, Score{Total: 1, Override: 100}, false) >= 0 {
		t.Fatal("decision changed unequal totals")
	}
}
