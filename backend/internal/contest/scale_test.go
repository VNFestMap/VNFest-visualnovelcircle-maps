package contest

import (
	"encoding/json"
	"fmt"
	"testing"
)

// Large lists use controlled identities, not upstream catalog traffic.
func TestScaleCompatibilityMatrix(t *testing.T) {
	for _, nominated := range []int{150, 300, 1000} {
		for _, count := range []int{48, 64, 96, 128} {
			for _, kind := range []string{"moe", "twelve-votes", "twelve-score"} {
				t.Run(fmt.Sprintf("%s/%d-to-%d", kind, nominated, count), func(t *testing.T) {
					typ := "twelve"
					if kind == "moe" {
						typ = "moe"
					}
					e := Event{ID: ID(), Title: "规模校验", Type: typ, Club: 1, Status: "draft", Rules: Defaults(typ), RoundSeconds: 60, NominationDeadline: 1000}
					e.Rules.Count = count
					if kind == "twelve-score" {
						e.Rules.Mode = "score"
					}
					for i := 0; i < nominated; i++ {
						if err := e.Nominate("manager", Entry{Title: fmt.Sprintf("候选 %04d", i)}, true, 0); err != nil {
							t.Fatal(err)
						}
					}
					raw, _ := json.Marshal(e)
					var restored Event
					if err := json.Unmarshal(raw, &restored); err != nil || len(restored.Entries) != nominated {
						t.Fatal("large list round trip", err)
					}
					if nominated == 1000 && e.Nominate("manager", Entry{Title: "超额"}, true, 0) == nil {
						t.Fatal("1000-item guard missing")
					}
					if err := e.Publish(0); err != nil {
						t.Fatal(err)
					}
					if err := e.Confirm(1000, "", nil); err != nil {
						t.Fatal(err)
					}
					for round := 0; round < 12 && e.Status != "completed"; round++ {
						st := e.Active()
						st.Status = "open"
						for _, u := range st.Units {
							if len(u.Entries) == 1 {
								continue
							}
							cast := func(actor string, v map[string]int) {
								if err := e.Vote(st.ID, u.ID, actor, ID(), v, st.Deadline-1); err != nil {
									t.Fatal(err)
								}
							}
							switch {
							case st.Kind == "qualify":
								for i := 0; i < count; i++ {
									cast(fmt.Sprint(i), map[string]int{u.Entries[i]: 1})
								}
							case u.ScoreMode:
								for actor := 0; actor < 2; actor++ {
									v := map[string]int{}
									for i, id := range u.Entries {
										score := 1
										if u.FullRank {
											score = (20 - i + actor) / 2
										} else if i < 3 {
											score = 10 - i
										}
										v[id] = score
									}
									cast(fmt.Sprint(actor), v)
								}
							case u.FullRank:
								for i, id := range u.Entries {
									for k := 0; k < len(u.Entries)-i; k++ {
										cast(fmt.Sprintf("%d-%d", i, k), map[string]int{id: 1})
									}
								}
							case st.Kind == "groups":
								for i := 0; i < 3; i++ {
									cast(fmt.Sprint(i), map[string]int{u.Entries[i]: 1})
								}
							default:
								cast("actor", map[string]int{u.Entries[0]: 1})
							}
						}
						if st.Kind == "qualify" && typ == "moe" { /* pairing is verified after the transition below */
						}
						if err := e.Confirm(st.Deadline, "", nil); err != nil {
							t.Fatal(err)
						}
						next := e.Active()
						if next.Kind == "moe" && next.Round == 1 && count == 48 {
							byes, matches := 0, 0
							for _, u := range next.Units {
								if len(u.Entries) == 1 {
									byes++
								} else {
									matches++
								}
							}
							if byes != 16 || matches != 16 {
								t.Fatalf("48 bracket: byes=%d matches=%d", byes, matches)
							}
						}
						if next.Kind == "groups" {
							for _, u := range next.Units {
								if len(u.Entries) != count/4 {
									t.Fatal("unbalanced group")
								}
							}
						}
					}
					want := 12
					if typ == "moe" {
						want = 3
					}
					if e.Status != "completed" || len(e.Results) != want {
						t.Fatalf("incomplete: %s %v", e.Status, e.Results)
					}
					seen := map[string]bool{}
					for _, id := range e.Results {
						if seen[id] {
							t.Fatal("duplicate rank")
						}
						seen[id] = true
					}
				})
			}
		}
	}
}
