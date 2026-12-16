package httpapi

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
)

type memberRound struct {
	Submitted int   `json:"submitted"`
	Last      int64 `json:"last"`
}

type contestMember struct {
	Name          string                 `json:"name"`
	Username      string                 `json:"username"`
	Local         bool                   `json:"local"`
	NominationIDs []string               `json:"nomination_ids,omitempty"`
	Nominations   []string               `json:"nominations"`
	Rounds        map[string]memberRound `json:"rounds"`
	Last          int64                  `json:"last"`
}

func (s *Server) contestMembers(ctx context.Context, event contest.Event) (map[string]any, error) {
	members := map[string]*contestMember{}
	member := func(actor string) *contestMember {
		if members[actor] == nil {
			members[actor] = &contestMember{Name: "匿名参与者", Nominations: []string{}, Rounds: map[string]memberRound{}}
		}
		return members[actor]
	}
	for _, entry := range event.Entries {
		if entry.Status != "active" {
			continue
		}
		entry.NormalizeNominators()
		for _, actor := range entry.Nominators {
			if strings.Contains(actor, ":") {
				person := member(actor)
				person.NominationIDs = append(person.NominationIDs, entry.ID)
				person.Nominations = append(person.Nominations, entry.Title)
			}
		}
	}
	for _, stage := range event.Stages {
		for _, unit := range stage.Units {
			for actor, ballot := range unit.Ballots {
				person := member(actor)
				progress := person.Rounds[stage.ID]
				progress.Submitted++
				progress.Last = max(progress.Last, ballot.At)
				person.Rounds[stage.ID] = progress
				person.Last = max(person.Last, ballot.At)
			}
		}
	}
	if event.Rules.Identity == "account" {
		rows, err := s.db.QueryContext(ctx, "SELECT DISTINCT user_id FROM club_memberships WHERE club_id=? AND country=? AND status='active'", event.Club, event.Country)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			member(fmt.Sprintf("user:%d", id)).Local = true
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		var ids []any
		for actor, person := range members {
			if id, err := strconv.ParseInt(strings.TrimPrefix(actor, "user:"), 10, 64); err == nil && strings.HasPrefix(actor, "user:") {
				ids = append(ids, id)
				person.Name = "未找到账号"
			}
		}
		for len(ids) > 0 {
			size := min(len(ids), 500)
			query := "SELECT id,username,COALESCE(nickname,'') FROM users WHERE id IN (" + strings.Repeat("?,", size-1) + "?)"
			users, err := s.db.QueryContext(ctx, query, ids[:size]...)
			if err != nil {
				return nil, err
			}
			for users.Next() {
				var id int64
				var username, nickname string
				if err := users.Scan(&id, &username, &nickname); err != nil {
					users.Close()
					return nil, err
				}
				person := member(fmt.Sprintf("user:%d", id))
				person.Username = username
				person.Name = firstNonEmpty(nickname, username)
			}
			if err := users.Err(); err != nil {
				return nil, err
			}
			ids = ids[size:]
		}
	}
	list := make([]*contestMember, 0, len(members))
	for _, person := range members {
		list = append(list, person)
	}
	sort.Slice(list, func(left, right int) bool {
		first, second := list[left], list[right]
		if first.Last != second.Last {
			return first.Last > second.Last
		}
		if len(first.Nominations) != len(second.Nominations) {
			return len(first.Nominations) > len(second.Nominations)
		}
		return first.Username < second.Username
	})
	return map[string]any{"members": list, "version": event.Version}, nil
}
