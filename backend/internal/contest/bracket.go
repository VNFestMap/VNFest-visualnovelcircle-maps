package contest

import "fmt"

func bracketMatches(label string, players []string) []Unit {
	matches := make([]Unit, 0, len(players)/2)
	for index := 0; index < len(players)/2; index++ {
		name := label
		if len(players) > 2 {
			name += fmt.Sprintf(" · 第 %d 场", index+1)
		}
		matches = append(matches, unit(name, []string{players[index], players[len(players)-1-index]}, 1, false, false))
	}
	return matches
}

func bracketPlacement(name string, start, take int, players []string) Unit {
	return Unit{
		ID:        ID(),
		Name:      name,
		Entries:   append([]string(nil), players...),
		Take:      take,
		GroupVote: true,
		StartRank: start,
		Ballots:   map[string]Ballot{},
		Results:   []Score{},
	}
}

// openBracket opens a knockout round. Placement votes are created together
// with the final stage once both elimination groups are known.
func (event *Event) openBracket(round int, main []string, now int64) {
	title := map[int]string{1: "32 强", 2: "16 强", 3: "八强", 4: "半决赛"}[round]
	label := map[int]string{1: "32 进 16", 2: "16 进 8", 3: "8 进 4", 4: "半决赛"}[round]
	units := bracketMatches(label, main)
	event.open("moe", title, units, now)
	event.Active().Round = round
}

func (event *Event) openBracketFinal(finalists, thirdPlace, fiveToEight, nineToTwelve []string, now int64) {
	event.open("medals", "决赛与排位", []Unit{
		unit("决赛", append([]string(nil), finalists...), 1, false, false),
		unit("季军赛", append([]string(nil), thirdPlace...), 1, false, false),
		bracketPlacement("第 5–8 名排位", 5, 4, fiveToEight),
		bracketPlacement("第 9–12 名排位", 9, 4, nineToTwelve),
	}, now)
	event.Active().Round = 5
}

func (event *Event) bracketStage(round int) *Stage {
	for index := range event.Stages {
		if event.Stages[index].Round == round {
			return &event.Stages[index]
		}
	}
	return nil
}

func bracketLosers(stage *Stage) []string {
	if stage == nil {
		return nil
	}
	out := make([]string, 0, len(stage.Units))
	for _, unit := range stage.Units {
		if unit.GroupVote {
			continue
		}
		if len(unit.Results) < 2 {
			return nil
		}
		out = append(out, unit.Results[1].Entry)
	}
	return out
}

func bracketPlacementResults(stage *Stage, start int) []string {
	if stage == nil {
		return nil
	}
	for _, unit := range stage.Units {
		if !unit.GroupVote || unit.StartRank != start {
			continue
		}
		out := make([]string, 0, unit.Take)
		for _, row := range unit.Results {
			if len(out) >= unit.Take {
				break
			}
			out = append(out, row.Entry)
		}
		return out
	}
	return nil
}

func (event *Event) advanceBracket(stage *Stage, now int64) error {
	expected := map[int]int{1: 16, 2: 8, 3: 4, 4: 2, 5: 4}[stage.Round]
	if expected == 0 || len(stage.Units) != expected {
		return fail("萌战对阵数量异常")
	}
	var winners, losers []string
	for _, match := range stage.Units {
		if match.GroupVote {
			if len(match.Results) < match.Take {
				return fail("排位投票结果不完整")
			}
			continue
		}
		if len(match.Results) != 2 {
			return fail("对阵结果不完整")
		}
		winners = append(winners, match.Results[0].Entry)
		losers = append(losers, match.Results[1].Entry)
	}
	switch stage.Round {
	case 1:
		if len(winners) != 16 {
			return fail("32 强晋级人数异常")
		}
		event.openBracket(2, winners, now)
	case 2:
		if len(winners) != 8 {
			return fail("16 强晋级人数异常")
		}
		event.openBracket(3, winners, now)
	case 3:
		if len(winners) != 4 {
			return fail("八强晋级人数异常")
		}
		event.openBracket(4, winners, now)
	case 4:
		if len(winners) != 2 || len(losers) != 2 {
			return fail("半决赛晋级人数异常")
		}
		quarterLosers := bracketLosers(event.bracketStage(3))
		round16Losers := bracketLosers(event.bracketStage(2))
		if len(quarterLosers) != 4 || len(round16Losers) != 8 {
			return fail("排位候选名单不完整")
		}
		event.openBracketFinal(winners, losers, quarterLosers, round16Losers, now)
	case 5:
		if len(winners) != 2 || len(losers) != 2 {
			return fail("决赛结果不完整")
		}
		fiveToEight := bracketPlacementResults(stage, 5)
		nineToTwelve := bracketPlacementResults(stage, 9)
		if len(fiveToEight) != 4 || len(nineToTwelve) != 4 {
			return fail("排位投票结果不完整")
		}
		event.Results = []string{winners[0], losers[0], winners[1], losers[1]}
		event.Results = append(event.Results, fiveToEight...)
		event.Results = append(event.Results, nineToTwelve...)
		event.Status = "completed"
	}
	return nil
}
