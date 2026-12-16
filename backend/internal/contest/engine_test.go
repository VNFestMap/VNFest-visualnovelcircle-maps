package contest

import (
	"encoding/json"
	"fmt"
	"strings"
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
func TestVotingIdempotencyAndReplacementPastReminder(t *testing.T) {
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
	if err := e.Vote(s.ID, u.ID, "actor", ID(), map[string]int{u.Entries[1]: 1}, s.Deadline+3600); err != nil {
		t.Fatal("replacement after reminder was rejected", err)
	}
	if len(s.Units[0].Ballots) != 1 || len(s.Units[0].History) != 1 {
		t.Fatal("replacement failed")
	}
}

func TestReminderTimeDoesNotChangeStageState(t *testing.T) {
	e := fixture("twelve", 12)
	e.Entries = nil
	if err := e.Publish(101); err != nil {
		t.Fatal("past reminder blocked publication", err)
	}
	s := e.Active()
	if s.Status != "open" {
		t.Fatalf("published stage not open: %s", s.Status)
	}
	x := Entry{Title: "提醒时间后的提名", Sources: []Source{{Provider: "vndb_vn", ID: "v1"}}}
	if err := e.Nominate("actor", x, false, 10_000); err != nil {
		t.Fatal("nomination after reminder was rejected", err)
	}
	id := e.Entries[len(e.Entries)-1].ID
	if err := e.WithdrawNomination("actor", id, 10_001); err != nil {
		t.Fatal("withdrawal after reminder was rejected", err)
	}
	if err := e.Nominate("actor", x, false, 10_002); err != nil {
		t.Fatal(err)
	}
	for i := 1; i < e.Rules.Count; i++ {
		e.Entries = append(e.Entries, Entry{ID: fmt.Sprint("candidate-", i), Title: fmt.Sprint("候选 ", i), Status: "active"})
	}
	if err := e.Confirm(10_003, "", nil); err != nil {
		t.Fatal("manual close before reminder was rejected", err)
	}
	next := e.Active()
	if next == nil || next.Kind != "qualify" || next.Status != "ready" {
		t.Fatalf("manual close did not advance to ready stage: %+v", next)
	}
	next.Status = "open"
	next.Deadline = 500_000
	u := next.Units[0]
	if err := e.Vote(next.ID, u.ID, "actor", ID(), map[string]int{u.Entries[0]: 1}, 10_004); err != nil {
		t.Fatal("vote before reminder was rejected", err)
	}
	if _, err := e.Preview(10_005); err != nil {
		t.Fatal("preview before reminder was rejected", err)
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

func TestSettingsEditableThroughNomination(t *testing.T) {
	e := fixture("twelve", 48)
	e.Rules.Module = "tier"
	e.Rules.Pools = 2
	e.Rules.Minimum = 9
	e.Rules.MaxSelect = 12
	e.Rules.Identity = "account"
	e.Rules.Mode = "score"
	if !e.SettingsEditable() {
		t.Fatal("draft settings should be editable")
	}
	if err := e.Publish(0); err != nil {
		t.Fatal(err)
	}
	if !e.SettingsEditable() {
		t.Fatal("active nomination settings should remain editable")
	}
	e.Status = "paused"
	if !e.SettingsEditable() {
		t.Fatal("paused nomination settings should remain editable")
	}
	e.Status = "active"
	if err := e.Confirm(100, "", nil); err != nil {
		t.Fatal(err)
	}
	if e.Active() == nil || e.Active().Kind != "qualify" {
		t.Fatalf("expected qualification stage, got %+v", e.Active())
	}
	if e.SettingsEditable() {
		t.Fatal("settings should lock after nomination advances")
	}
	e.Status = "completed"
	if e.SettingsEditable() {
		t.Fatal("completed settings should stay locked")
	}
}

func TestWithdrawPersonalNomination(t *testing.T) {
	e := fixture("twelve", 12)
	if err := e.Publish(0); err != nil {
		t.Fatal(err)
	}
	e.Rules.NominationLimit = 1
	x := Entry{Title: "作品", Sources: []Source{{Provider: "vndb_vn", ID: "v1"}}}
	if err := e.Nominate("me", x, false, 1); err != nil {
		t.Fatal(err)
	}
	id := e.Entries[len(e.Entries)-1].ID
	if e.WithdrawNomination("other", id, 2) == nil {
		t.Fatal("unauthorized withdrawal")
	}
	if err := e.WithdrawNomination("me", id, 100); err != nil {
		t.Fatal("withdrawal after reminder was rejected", err)
	}
	if err := e.Nominate("me", x, false, 101); err != nil {
		t.Fatal(err)
	}
}

func TestTwelveEntryAccumulatesNominatorsAndMerges(t *testing.T) {
	e := fixture("twelve", 12)
	e.Entries = nil
	e.Rules.NominationLimit = 2
	if err := e.Publish(0); err != nil {
		t.Fatal(err)
	}
	bangumi := Entry{Title: "同名作品", Sources: []Source{{Provider: "bangumi_subject", ID: "b1"}}}
	vndb := Entry{Title: "同名作品", Sources: []Source{{Provider: "vndb_vn", ID: "v1"}}}
	if err := e.Nominate("user:1", bangumi, false, 1); err != nil {
		t.Fatal(err)
	}
	if err := e.Nominate("user:2", bangumi, false, 2); err != nil {
		t.Fatal(err)
	}
	if len(e.Entries) != 1 || e.Entries[0].NominatorCount() != 2 ||
		!e.Entries[0].HasNominator("user:1") || !e.Entries[0].HasNominator("user:2") {
		t.Fatalf("shared nomination was not accumulated: %+v", e.Entries)
	}
	sharedID := e.Entries[0].ID
	if err := e.Nominate("user:3", Entry{ID: sharedID}, false, 3); err != nil {
		t.Fatalf("direct pool nomination by id failed: %v", err)
	}
	if e.Entries[0].NominatorCount() != 3 {
		t.Fatalf("direct pool nomination was not counted: %+v", e.Entries[0])
	}
	if err := e.Nominate("user:4", vndb, false, 4); err != nil {
		t.Fatal(err)
	}
	if len(e.Entries) != 2 {
		t.Fatalf("cross-source entries should await admin merge: %+v", e.Entries)
	}
	if err := e.EditEntries([]string{sharedID, e.Entries[1].ID}, true); err != nil {
		t.Fatal(err)
	}
	merged := e.Entries[0]
	if len(merged.Sources) != 2 || merged.NominatorCount() != 4 {
		t.Fatalf("merge did not union sources and nominators: %+v", merged)
	}
	if e.Entries[1].Status != "excluded" || e.Entries[1].NominatorCount() != 0 {
		t.Fatalf("merged-away entry retained nominators: %+v", e.Entries[1])
	}
	for _, actor := range []string{"user:1", "user:2", "user:3", "user:4"} {
		if err := e.WithdrawNomination(actor, sharedID, 10); err != nil {
			t.Fatal(err)
		}
	}
	if len(e.Entries) != 1 || e.Entries[0].Status != "excluded" {
		t.Fatalf("entry without nominators remained active: %+v", e.Entries)
	}

	legacy := Entry{ID: ID(), Title: "旧数据", Status: "active", Nominator: "legacy:1", Sources: []Source{{Provider: "vndb_vn", ID: "legacy"}}}
	e.Entries = append(e.Entries, legacy)
	if err := e.Nominate("legacy:2", Entry{Sources: legacy.Sources}, false, 20); err != nil {
		t.Fatal(err)
	}
	if e.Entries[len(e.Entries)-1].NominatorCount() != 2 {
		t.Fatalf("legacy nominator was not migrated in memory: %+v", e.Entries[len(e.Entries)-1])
	}
}

func TestTemplateDefaultsNormalizationAndValidation(t *testing.T) {
	e := fixture("twelve", 12)
	if err := e.Validate(); err != nil {
		t.Fatal(err)
	}
	if e.Template.Preset != "neutral" {
		t.Fatalf("missing template must default to neutral: %+v", e.Template)
	}

	cleared := Template{
		Preset: "neutral", ExportTitle: "旧标题", ExportSubtitle: "旧副标题",
		Emblem: "/uploads/contests/other/file.png", Accent: "#123456",
	}.Normalized()
	if cleared.Preset != "neutral" || cleared.ExportTitle != "" || cleared.Emblem != "" || cleared.Accent != "" {
		t.Fatalf("neutral preset retained custom fields: %+v", cleared)
	}

	eventID := ID()
	own := "/uploads/contests/" + eventID + "/hero.webp"
	custom := Template{
		Preset: " Custom ", ExportTitle: "  年度\n  作品\t评选  ", ExportSubtitle: " 同好会 · 作品评选 ",
		ExportFooter: "年度作品评选 · 提名阶段", Accent: " #1F6F50 ", Emblem: own, Chibi: own,
		HeroImages: []string{own, own, " "}, StageArt: map[string]string{"nomination": own},
	}.Normalized()
	if custom.Preset != "custom" || custom.ExportTitle != "年度 作品 评选" || custom.Accent != "#1f6f50" ||
		len(custom.HeroImages) != 1 || custom.StageArt["nomination"] != own {
		t.Fatalf("unexpected normalized template: %+v", custom)
	}
	if err := custom.Validate(eventID); err != nil {
		t.Fatal(err)
	}
	shared := Template{Preset: "custom", Chibi: "/contest-assets/templates/shared/chibi-127.webp"}
	if err := shared.Validate(eventID); err != nil {
		t.Fatalf("shared template asset was rejected: %v", err)
	}
	removed := Template{Preset: "custom", Emblem: "/contest-assets/templates/neutral/emblem.svg"}
	if err := removed.Validate(eventID); err == nil {
		t.Fatal("removed neutral emblem asset was accepted")
	}

	long := custom
	long.ExportTitle = strings.Repeat("活", 120)
	long.ExportSubtitle = strings.Repeat("动", 120)
	long.ExportFooter = strings.Repeat("页", 160)
	if err := long.Normalized().Validate(eventID); err != nil {
		t.Fatalf("boundary-length Chinese copy was rejected: %v", err)
	}
	for name, mutate := range map[string]func(*Template){
		"title":    func(x *Template) { x.ExportTitle = strings.Repeat("活", 121) },
		"subtitle": func(x *Template) { x.ExportSubtitle = strings.Repeat("动", 121) },
		"footer":   func(x *Template) { x.ExportFooter = strings.Repeat("页", 161) },
		"accent":   func(x *Template) { x.Accent = "green" },
		"heroes":   func(x *Template) { x.HeroImages = []string{own, own + "?1", own + "?2", own + "?3"} },
		"cross":    func(x *Template) { x.Emblem = "/uploads/contests/another-event/file.png" },
		"escape":   func(x *Template) { x.Chibi = "/contest-assets/templates/neutral/../legacy/file.png" },
		"stage":    func(x *Template) { x.StageArt = map[string]string{"unknown": own} },
	} {
		invalid := custom
		invalid.HeroImages = append([]string(nil), custom.HeroImages...)
		invalid.StageArt = map[string]string{"nomination": own}
		mutate(&invalid)
		if err := invalid.Normalized().Validate(eventID); err == nil {
			t.Fatalf("invalid template %s was accepted: %+v", name, invalid)
		}
	}

	legacy := `{"id":"legacy","title":"旧活动","type":"twelve","club_id":1,"country":"china","status":"active","round_seconds":600,"nomination_deadline":4102444800,"rules":{"mode":"votes","identity":"anonymous","count":48,"max_select":5,"nomination_limit":5,"visibility":"round_end"}}`
	var loaded Event
	if err := json.Unmarshal([]byte(legacy), &loaded); err != nil {
		t.Fatal(err)
	}
	if err := loaded.Validate(); err != nil {
		t.Fatal(err)
	}
	if loaded.Template.Preset != "neutral" {
		t.Fatalf("legacy event did not normalize to neutral: %+v", loaded.Template)
	}
}
