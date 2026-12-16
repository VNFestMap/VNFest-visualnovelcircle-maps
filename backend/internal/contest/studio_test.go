package contest

import (
	"fmt"
	"testing"
)

func TestStudioTier(t *testing.T) {
	e := Event{Title: "年度评选", Type: "twelve", Club: 1, Status: "draft", NominationDeadline: 100, RoundSeconds: 120, Rules: Rules{Module: "tier", Pools: 2, Count: 48, Minimum: 9, MaxSelect: 12, Mode: "score", Identity: "account", Visibility: "round_end", NominationLimit: 12}}
	if err := e.Publish(1); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 48; i++ {
		e.Entries = append(e.Entries, Entry{ID: fmt.Sprint(i), Status: "active"})
	}
	if err := e.Confirm(101, "", nil); err != nil {
		t.Fatal(err)
	}
	s := e.Active()
	if len(s.Units) != 2 {
		t.Fatal("expected two pools")
	}
	s.Status = "open"
	for _, u := range s.Units {
		for j := 0; j < 2; j++ {
			v := map[string]int{}
			for _, id := range u.Entries[j*12 : j*12+12] {
				v[id] = 1
			}
			if err := e.Vote(s.ID, u.ID, fmt.Sprint(j), ID(), v, 110); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := e.Confirm(230, "", nil); err != nil {
		t.Fatal(err)
	}
	s = e.Active()
	if s.Kind != "final" || len(s.Units[0].Entries) != 48 {
		t.Fatal("missing final")
	}
	s.Status = "open"
	u := s.Units[0]
	v := map[string]int{}
	for i, id := range u.Entries {
		v[id] = i%4 + 1
	}
	if err := e.Vote(s.ID, u.ID, "a", ID(), v, 240); err != nil {
		t.Fatal(err)
	}
	v[u.Entries[0]] = 4
	if err := e.Vote(s.ID, u.ID, "b", ID(), v, 241); err == nil {
		t.Fatal("invalid tier accepted")
	}
}

func TestStudioPublishedTiesAndRunoffLimit(t *testing.T) {
	ids := make([]string, 48)
	v := map[string]int{}
	for i := range ids {
		ids[i] = fmt.Sprintf("work%02d", i)
		v[ids[i]] = 4 - i%12/3
	}
	e := Event{Status: "active", Rules: Rules{Module: "tier", MaxSelect: 12}, RoundSeconds: 60}
	e.open("final", "分档", []Unit{unit("个人分档", ids, 12, true, false)}, 0)
	st := e.Active()
	st.Status = "open"
	for i := 0; i < 60; i++ {
		if err := e.Vote(st.ID, st.Units[0].ID, fmt.Sprint(i), ID(), v, 1); err != nil {
			t.Fatal(err)
		}
	}
	p, err := e.Preview(61)
	if err != nil || len(p.Ties) != 1 || len(p.Ties[0].Entries) != 12 {
		t.Fatal("only published positions require ordering", err, p.Ties)
	}
	sum := 0
	for _, score := range p.Rankings[st.Units[0].ID] {
		sum += score.Total
		if score.Count != 60 {
			t.Fatal(score)
		}
	}
	if sum != 7200 {
		t.Fatal(sum)
	}
	if err = e.Confirm(61, "", nil); err != nil || e.Active().Kind != "runoff" || !e.Active().Units[0].ScoreMode {
		t.Fatal(err)
	}
	e.Rules.Module = "classic"
	e.open("groups", "分组", []Unit{unit("A", ids[:4], 3, false, false)}, 200)
	st = e.Active()
	st.Status = "open"
	if err = e.Vote(st.ID, st.Units[0].ID, "p", ID(), map[string]int{ids[0]: 1, ids[1]: 1}, 201); err != nil {
		t.Fatal(err)
	}
	if err = e.Confirm(261, "", nil); err != nil {
		t.Fatal(err)
	}
	st = e.Active()
	if st.Kind != "runoff" || st.Rules.MaxSelect != 1 || st.Units[0].FullRank {
		t.Fatal("wrong runoff rules")
	}
	if e.Vote(st.ID, st.Units[0].ID, "p", ID(), map[string]int{ids[2]: 1, ids[3]: 1}, 262) == nil {
		t.Fatal("accepted both choices")
	}
}

func TestStudioTierCountback(t *testing.T) {
	ids := make([]string, 48)
	for i := range ids {
		ids[i] = fmt.Sprint(i)
	}
	e := Event{Status: "active", Rules: Rules{Module: "tier", TierCountback: true}, RoundSeconds: 60}
	e.open("final", "分档", []Unit{unit("个人分档", ids, 12, true, false)}, 0)
	st := e.Active()
	st.Status = "open"
	for voter := 0; voter < 2; voter++ {
		v := map[string]int{}
		for i, id := range ids {
			v[id] = 4 - i%12/3
		}
		if voter == 0 {
			v["1"], v["3"] = 3, 4
		} else {
			v["0"], v["6"] = 2, 4
			v["1"], v["4"] = 3, 4
		}
		if err := e.Vote(st.ID, st.Units[0].ID, fmt.Sprint(voter), ID(), v, 1); err != nil {
			t.Fatal(err)
		}
	}
	p, err := e.Preview(61)
	if err != nil {
		t.Fatal(err)
	}
	scores := map[string]Score{}
	for _, r := range p.Rankings[st.Units[0].ID] {
		scores[r.Entry] = r
	}
	x, y := scores["0"], scores["1"]
	if x.Total != 6 || y.Total != 6 || x.SCount != 1 || y.ACount != 2 || x.Position >= y.Position {
		t.Fatal(x, y)
	}
	if compare(Score{Total: 8, ACount: 2}, Score{Total: 8, ACount: 1}, false) >= 0 || compare(Score{Total: 9}, Score{Total: 8, SCount: 2}, false) >= 0 {
		t.Fatal("wrong precedence")
	}
}
