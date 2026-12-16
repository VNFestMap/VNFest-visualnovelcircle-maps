package contest

import (
	"fmt"
	"reflect"
	"testing"
)

func bracketEvent(t *testing.T) Event {
	t.Helper()
	event := fixture("moe", 32)
	event.Entries = nil
	event.Rules = Rules{Module: "bracket", Identity: "account", Count: 32, Pools: 2, Minimum: 1, MaxSelect: 12, NominationLimit: 12, Mode: "votes", Visibility: "round_end"}
	if err := event.Publish(1); err != nil {
		t.Fatal(err)
	}
	for index := 1; index <= 40; index++ {
		if err := event.Nominate("manager", Entry{Title: fmt.Sprint(index), Sources: []Source{{Provider: "vndb_character", ID: fmt.Sprintf("c%d", index)}}}, true, 1); err != nil {
			t.Fatal(err)
		}
	}
	if err := event.Confirm(2, "", nil); err != nil {
		t.Fatal(err)
	}
	fill(t, &event)
	if err := event.Confirm(3, "", nil); err != nil {
		t.Fatal(err)
	}
	return event
}

func findGroupVote(stage *Stage, start int) *Unit {
	if stage == nil {
		return nil
	}
	for index := range stage.Units {
		unit := &stage.Units[index]
		if unit.GroupVote && (start == 0 || unit.StartRank == start) {
			return unit
		}
	}
	return nil
}

func settleBracketStage(t *testing.T, event *Event) {
	t.Helper()
	fill(t, event)
	stage := event.Active()
	if err := event.Confirm(stage.Deadline, "", nil); err != nil {
		t.Fatalf("%s: %v", stage.Name, err)
	}
}

func TestBracketPlacement(t *testing.T) {
	event := bracketEvent(t)

	stage1 := event.Active()
	if stage1.Round != 1 || stage1.Kind != "moe" || len(stage1.Units) != 16 || findGroupVote(stage1, 0) != nil {
		t.Fatalf("unexpected round 1: %+v", stage1)
	}
	settleBracketStage(t, &event)

	stage2 := event.Active()
	if stage2.Round != 2 || stage2.Name != "16 强" || len(stage2.Units) != 8 || findGroupVote(stage2, 0) != nil {
		t.Fatalf("unexpected round 2: %+v", stage2)
	}
	settleBracketStage(t, &event)

	stage3 := event.Active()
	if stage3.Round != 3 || stage3.Name != "八强" || len(stage3.Units) != 4 || findGroupVote(stage3, 0) != nil {
		t.Fatalf("quarterfinal stage should only contain matches: %+v", stage3)
	}
	settleBracketStage(t, &event)

	stage4 := event.Active()
	if stage4.Round != 4 || stage4.Name != "半决赛" || len(stage4.Units) != 2 || findGroupVote(stage4, 0) != nil {
		t.Fatalf("semifinal stage should only contain matches: %+v", stage4)
	}
	settleBracketStage(t, &event)

	stage5 := event.Active()
	if stage5.Round != 5 || stage5.Kind != "medals" || stage5.Name != "决赛与排位" || len(stage5.Units) != 4 {
		t.Fatalf("unexpected final stage: %+v", stage5)
	}
	if stage5.Units[0].Name != "决赛" || stage5.Units[1].Name != "季军赛" {
		t.Fatalf("unexpected final matches: %v / %v", stage5.Units[0].Name, stage5.Units[1].Name)
	}
	fiveToEightGroup := findGroupVote(stage5, 5)
	nineToTwelveGroup := findGroupVote(stage5, 9)
	if fiveToEightGroup == nil || nineToTwelveGroup == nil {
		t.Fatalf("final stage is missing placement groups: %+v", stage5.Units)
	}
	if len(fiveToEightGroup.Entries) != 4 || fiveToEightGroup.Take != 4 {
		t.Fatalf("unexpected 5-8 placement group: %+v", fiveToEightGroup)
	}
	if len(nineToTwelveGroup.Entries) != 8 || nineToTwelveGroup.Take != 4 {
		t.Fatalf("unexpected 9-12 placement group: %+v", nineToTwelveGroup)
	}

	quarterLosers := bracketLosers(event.bracketStage(3))
	round16Losers := bracketLosers(event.bracketStage(2))
	if len(quarterLosers) != 4 || !sameIDs(fiveToEightGroup.Entries, quarterLosers) {
		t.Fatalf("5-8 group should contain all quarterfinal losers: %v != %v", fiveToEightGroup.Entries, quarterLosers)
	}
	if len(round16Losers) != 8 || !sameIDs(nineToTwelveGroup.Entries, round16Losers) {
		t.Fatalf("9-12 group should contain all round-of-16 losers: %v != %v", nineToTwelveGroup.Entries, round16Losers)
	}

	settleBracketStage(t, &event)
	if event.Status != "completed" || len(event.Results) != 12 || !sameIDs(event.Results, event.Results) {
		t.Fatalf("completed bracket is incomplete: %v", event.Results)
	}
	settled5 := event.bracketStage(5)
	settledFiveToEight := findGroupVote(settled5, 5)
	settledNineToTwelve := findGroupVote(settled5, 9)
	topFour := []string{
		settled5.Units[0].Results[0].Entry,
		settled5.Units[0].Results[1].Entry,
		settled5.Units[1].Results[0].Entry,
		settled5.Units[1].Results[1].Entry,
	}
	fiveToEight := []string{}
	for _, row := range settledFiveToEight.Results {
		fiveToEight = append(fiveToEight, row.Entry)
	}
	nineToTwelve := []string{}
	for _, row := range settledNineToTwelve.Results[:4] {
		nineToTwelve = append(nineToTwelve, row.Entry)
	}
	if !reflect.DeepEqual(event.Results[:4], topFour) {
		t.Fatalf("top four order mismatch: %v != %v", event.Results[:4], topFour)
	}
	if !reflect.DeepEqual(event.Results[4:8], fiveToEight) {
		t.Fatalf("5-8 order mismatch: %v != %v", event.Results[4:8], fiveToEight)
	}
	if !reflect.DeepEqual(event.Results[8:12], nineToTwelve) {
		t.Fatalf("9-12 order mismatch: %v != %v", event.Results[8:12], nineToTwelve)
	}
}

func TestBracketReorderKeepsPlacementGroup(t *testing.T) {
	event := bracketEvent(t)
	settleBracketStage(t, &event)
	settleBracketStage(t, &event)
	settleBracketStage(t, &event)
	settleBracketStage(t, &event)

	stage := event.Active()
	group5 := findGroupVote(stage, 5)
	group9 := findGroupVote(stage, 9)
	if stage.Round != 5 || group5 == nil || group9 == nil {
		t.Fatalf("unexpected final stage: %+v", stage)
	}
	group5IDs := append([]string(nil), group5.Entries...)
	group9IDs := append([]string(nil), group9.Entries...)
	matchIDs := []string{}
	for _, match := range stage.Units {
		if !match.GroupVote {
			matchIDs = append(matchIDs, match.Entries...)
		}
	}
	matchIDs[0], matchIDs[1] = matchIDs[1], matchIDs[0]
	if err := event.Reorder(matchIDs); err != nil {
		t.Fatalf("reorder match pairings failed: %v", err)
	}
	after := event.Active()
	if !reflect.DeepEqual(findGroupVote(after, 5).Entries, group5IDs) || !reflect.DeepEqual(findGroupVote(after, 9).Entries, group9IDs) {
		t.Fatal("placement groups changed during match reorder")
	}
	withGroups := append(append([]string(nil), matchIDs...), group5IDs...)
	withGroups = append(withGroups, group9IDs...)
	if err := event.Reorder(withGroups); err == nil {
		t.Fatal("reorder accepted placement group entries")
	}
}

func TestBracketGroupVoteTieRules(t *testing.T) {
	ids := []string{"c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"}
	stage := Stage{ID: "placement", Kind: "medals", Round: 5, Status: "open", Units: []Unit{bracketPlacement("第 9–12 名排位", 9, 4, ids)}}
	event := Event{ID: "event", Type: "moe", Status: "active", Current: stage.ID, Rules: Rules{Module: "bracket", Mode: "votes"}, Stages: []Stage{stage}}
	unit := &event.Active().Units[0]
	cast := func(counts []int) {
		unit.Ballots = map[string]Ballot{}
		actor := 0
		for index, count := range counts {
			for n := 0; n < count; n++ {
				actor++
				unit.Ballots[fmt.Sprintf("v%d", actor)] = Ballot{Actor: fmt.Sprintf("v%d", actor), Values: map[string]int{unit.Entries[index]: 1}}
			}
		}
	}

	cast([]int{4, 3, 2, 1, 0, 0, 0, 0})
	preview, err := event.Preview(1)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Ties) != 0 {
		t.Fatalf("ties below the selected places should not create a runoff: %+v", preview.Ties)
	}

	cast([]int{3, 3, 2, 1, 0, 0, 0, 0})
	preview, err = event.Preview(1)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Ties) != 1 || !sameIDs(preview.Ties[0].Entries, []string{"c1", "c2"}) || preview.Ties[0].Need != 2 {
		t.Fatalf("top tie should create a two-entry runoff: %+v", preview.Ties)
	}
}

func TestBracketReorderPendingMatches(t *testing.T) {
	event := fixture("moe", 32)
	event.Entries = nil
	event.Rules = Rules{Module: "bracket", Identity: "account", Count: 32, Pools: 2, Minimum: 1, MaxSelect: 12, NominationLimit: 12, Mode: "votes", Visibility: "round_end"}
	if err := event.Publish(1); err != nil {
		t.Fatal(err)
	}
	for index := 1; index <= 40; index++ {
		if err := event.Nominate("manager", Entry{Title: fmt.Sprint(index), Sources: []Source{{Provider: "vndb_character", ID: fmt.Sprintf("c%d", index)}}}, true, 1); err != nil {
			t.Fatal(err)
		}
	}
	if err := event.Confirm(2, "", nil); err != nil {
		t.Fatal(err)
	}
	fill(t, &event)
	if err := event.Confirm(3, "", nil); err != nil {
		t.Fatal(err)
	}
	stage := event.Active()
	if stage.Kind != "moe" || stage.Status != "ready" || len(stage.Units) != 16 {
		t.Fatalf("unexpected opening round: %+v", stage)
	}
	order := []string{}
	for _, match := range stage.Units {
		order = append(order, match.Entries...)
	}
	order[0], order[len(order)-1] = order[len(order)-1], order[0]
	if err := event.Reorder(order); err != nil {
		t.Fatalf("pending bracket matches should be reorderable: %v", err)
	}
	got := []string{}
	for _, match := range event.Active().Units {
		got = append(got, match.Entries...)
	}
	if !sameIDs(got, order) || got[0] != order[0] || got[len(got)-1] != order[len(order)-1] {
		t.Fatalf("bracket reorder did not persist: %v", got)
	}
	event.Active().Status = "open"
	if err := event.Reorder(order); err == nil {
		t.Fatal("opened bracket stage accepted reorder")
	}
}
