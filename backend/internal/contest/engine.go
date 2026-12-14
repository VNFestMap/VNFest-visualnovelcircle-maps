// Package contest contains the new, versioned contest domain. It has no dependency
// on the retired vote engine or HTTP/session implementations.
package contest

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

func ID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func fail(s string) error { return errors.New(s) }

type Rules struct {
	Mode            string `json:"mode"`
	Identity        string `json:"identity"`
	Count           int    `json:"count"`
	MaxSelect       int    `json:"max_select"`
	NominationLimit int    `json:"nomination_limit"`
	Visibility      string `json:"visibility"`
	MembersOnly     bool   `json:"members_only"`
}
type Source struct {
	Provider string `json:"provider"`
	ID       string `json:"id"`
	URL      string `json:"url"`
}
type Entry struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Original   string   `json:"original"`
	Work       string   `json:"work"`
	Image      string   `json:"image"`
	ImageSmall string   `json:"image_small,omitempty"`
	ImageLarge string   `json:"image_large,omitempty"`
	Sources    []Source `json:"sources"`
	Status     string   `json:"status"`
	Nominator  string   `json:"nominator,omitempty"`
}
type Ballot struct {
	Actor   string         `json:"actor"`
	Key     string         `json:"key"`
	Values  map[string]int `json:"values"`
	At      int64          `json:"at"`
	Version int            `json:"version"`
}
type Score struct {
	Entry    string `json:"entry"`
	Total    int    `json:"total"`
	Count    int    `json:"count"`
	Position int    `json:"position"`
	Override int    `json:"override,omitempty"`
}
type Unit struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Entries   []string          `json:"entries"`
	Take      int               `json:"take"`
	ScoreMode bool              `json:"score_mode"`
	FullRank  bool              `json:"full_rank"`
	Ballots   map[string]Ballot `json:"ballots"`
	History   []Ballot          `json:"history,omitempty"`
	Results   []Score           `json:"results"`
}
type Stage struct {
	ID       string              `json:"id"`
	Kind     string              `json:"kind"`
	Name     string              `json:"name"`
	Status   string              `json:"status"`
	Deadline int64               `json:"deadline"`
	Units    []Unit              `json:"units"`
	Parent   string              `json:"parent,omitempty"`
	Round    int                 `json:"round"`
	Resolved map[string][]string `json:"resolved,omitempty"`
	Rules    Rules               `json:"rules"`
}
type Operation struct {
	ID      string `json:"id"`
	Actor   string `json:"actor"`
	Action  string `json:"action"`
	Reason  string `json:"reason"`
	At      int64  `json:"at"`
	Version int    `json:"version"`
	Public  bool   `json:"public"`
}
type Event struct {
	ClubName           string      `json:"club_name"`
	ID                 string      `json:"id"`
	Slug               string      `json:"slug"`
	Title              string      `json:"title"`
	Description        string      `json:"description"`
	Club               int64       `json:"club_id"`
	Country            string      `json:"country"`
	Type               string      `json:"type"`
	Status             string      `json:"status"`
	Version            int         `json:"version"`
	Rules              Rules       `json:"rules"`
	Entries            []Entry     `json:"entries"`
	Stages             []Stage     `json:"stages"`
	Current            string      `json:"current"`
	Operations         []Operation `json:"operations"`
	Results            []string    `json:"results"`
	NominationDeadline int64       `json:"nomination_deadline"`
	RoundSeconds       int64       `json:"round_seconds"`
}
type Tie struct {
	Unit    string   `json:"unit"`
	Entries []string `json:"entries"`
	Need    int      `json:"need"`
}
type Preview struct {
	Stage    string             `json:"stage"`
	Rankings map[string][]Score `json:"rankings"`
	Ties     []Tie              `json:"ties"`
}

func Defaults(kind string) Rules {
	n := 32
	if kind == "twelve" {
		n = 24
	}
	return Rules{Mode: "votes", Identity: "anonymous", Count: n, MaxSelect: 3, NominationLimit: 5, Visibility: "round_end"}
}
func (e *Event) Validate() error {
	if e.Type != "moe" && e.Type != "twelve" {
		return fail("活动类型无效")
	}
	if len(strings.TrimSpace(e.Title)) == 0 || len(e.Title) > 240 {
		return fail("请填写有效活动名称")
	}
	if e.Club <= 0 {
		return fail("请选择同好会")
	}
	r := e.Rules
	min := 4
	if e.Type == "twelve" {
		min = 12
	}
	if r.Count < min || r.Count > 128 {
		return fail("正式人数超出范围")
	}
	if r.Mode != "votes" && r.Mode != "score" {
		return fail("计票方式无效")
	}
	if r.Identity != "anonymous" && r.Identity != "code" && r.Identity != "account" {
		return fail("参与方式无效")
	}
	if r.Visibility != "round_end" && r.Visibility != "realtime" {
		return fail("公开方式无效")
	}
	if r.MaxSelect < 1 || r.MaxSelect > 128 || r.NominationLimit < 1 || r.NominationLimit > 100 {
		return fail("限选或提名数量无效")
	}
	if r.MembersOnly && r.Identity != "account" {
		return fail("成员限制需要账号参与")
	}
	if e.RoundSeconds < 60 || e.RoundSeconds > 86400*90 {
		return fail("轮次时长应为 1 分钟至 90 天")
	}
	return nil
}
func (e *Event) Log(actor, action, reason string, public bool) {
	e.Operations = append(e.Operations, Operation{ID: ID(), Actor: actor, Action: action, Reason: reason, Public: public, At: time.Now().Unix(), Version: e.Version + 1})
}
func (e *Event) Active() *Stage {
	for i := range e.Stages {
		if e.Stages[i].ID == e.Current {
			return &e.Stages[i]
		}
	}
	return nil
}
func (e *Event) Stage(id string) *Stage {
	for i := range e.Stages {
		if e.Stages[i].ID == id {
			return &e.Stages[i]
		}
	}
	return nil
}
func (e *Event) open(kind, name string, units []Unit, now int64) {
	status := "ready"
	if kind == "nomination" || kind == "runoff" {
		status = "open"
	}
	s := Stage{ID: ID(), Kind: kind, Name: name, Status: status, Deadline: now + e.RoundSeconds, Units: units, Rules: e.Rules, Resolved: map[string][]string{}}
	if kind == "groups" || kind == "final" {
		s.Rules.MaxSelect = 3
	}
	e.Stages = append(e.Stages, s)
	e.Current = s.ID
}
func unit(name string, ids []string, take int, score, full bool) Unit {
	return Unit{ID: ID(), Name: name, Entries: ids, Take: take, ScoreMode: score, FullRank: full, Ballots: map[string]Ballot{}, Results: []Score{}}
}
func (e *Event) Publish(now int64) error {
	if e.Status != "draft" {
		return fail("活动已经发布")
	}
	if err := e.Validate(); err != nil {
		return err
	}
	if e.NominationDeadline <= now {
		return fail("提名截止时间必须晚于当前时间")
	}
	e.Status = "active"
	e.open("nomination", "提名", nil, now)
	e.Active().Deadline = e.NominationDeadline
	return nil
}
func (e *Event) Nominate(actor string, x Entry, manager bool, now int64) error {
	s := e.Active()
	if !manager && (e.Status != "active" || s == nil || s.Kind != "nomination" || s.Status != "open" || now >= s.Deadline) {
		return fail("提名未开放或已截止")
	}
	if manager && e.Status != "draft" && (s == nil || s.Kind != "nomination") {
		return fail("海选开始后名单已冻结")
	}
	if strings.TrimSpace(x.Title) == "" || len(x.Title) > 480 {
		return fail("条目名称无效")
	}
	if len(e.Entries) >= 1000 {
		return fail("候选项已达到上限")
	}
	count := 0
	for _, v := range e.Entries {
		if v.Nominator == actor {
			count++
		}
		for _, a := range v.Sources {
			for _, b := range x.Sources {
				if a.Provider == b.Provider && a.ID == b.ID {
					return fail("此来源条目已经收录")
				}
			}
		}
	}
	if !manager && count >= e.Rules.NominationLimit {
		return fail("已达到提名数量限制")
	}
	if len(x.Sources) == 0 && !manager {
		return fail("请使用有效知识库来源")
	}
	x.ID = ID()
	x.Nominator = actor
	x.Status = "active"
	e.Entries = append(e.Entries, x)
	return nil
}
func (e *Event) EditEntries(ids []string, merge bool) error {
	s := e.Active()
	if e.Status != "draft" && (s == nil || s.Kind != "nomination") {
		return fail("海选名单已冻结")
	}
	if len(ids) == 0 || merge && len(ids) < 2 {
		return fail("请选择有效条目")
	}
	index := map[string]int{}
	for i, v := range e.Entries {
		index[v.ID] = i
	}
	for _, id := range ids {
		if _, ok := index[id]; !ok {
			return fail("条目不存在")
		}
	}
	for n, id := range ids {
		if merge && n == 0 {
			continue
		}
		i := index[id]
		e.Entries[i].Status = "excluded"
		if merge {
			j := index[ids[0]]
			e.Entries[j].Sources = append(e.Entries[j].Sources, e.Entries[i].Sources...)
		}
	}
	return nil
}

func (e *Event) EditEntry(x Entry) error {
	st := e.Active()
	if e.Status != "draft" && (st == nil || st.Kind != "nomination") {
		return fail("海选名单已冻结")
	}
	if strings.TrimSpace(x.Title) == "" || len(x.Title) > 480 {
		return fail("条目名称无效")
	}
	for i := range e.Entries {
		if e.Entries[i].ID == x.ID {
			e.Entries[i].Title = x.Title
			e.Entries[i].Work = x.Work
			return nil
		}
	}
	return fail("条目不存在")
}
func (e *Event) Vote(stageID, unitID, actor, key string, values map[string]int, now int64) error {
	s := e.Active()
	if e.Status != "active" || s == nil || s.ID != stageID || s.Status != "open" || now >= s.Deadline || s.Kind == "nomination" {
		return fail("当前轮次不接受提交")
	}
	if len(key) < 16 || len(key) > 128 {
		return fail("幂等键无效")
	}
	for i := range s.Units {
		u := &s.Units[i]
		if u.ID != unitID {
			continue
		}
		if len(u.Entries) == 1 {
			return fail("轮空场次无需投票")
		}
		if old, ok := u.Ballots[actor]; ok && old.Key == key {
			if equalValues(old.Values, values) {
				return nil
			}
			return fail("同一幂等键的内容不一致")
		}
		allowed := map[string]bool{}
		for _, id := range u.Entries {
			allowed[id] = true
		}
		if len(values) == 0 {
			return fail("请选择或评分")
		}
		for id, n := range values {
			if !allowed[id] || n < 1 || n > 10 {
				return fail("选项或评分无效")
			}
			if !u.ScoreMode && n != 1 {
				return fail("投票值无效")
			}
		}
		if u.ScoreMode && len(values) != len(u.Entries) {
			return fail("请为本组全部条目评分")
		}
		max := s.Rules.MaxSelect
		if s.Kind == "moe" || s.Kind == "medals" {
			max = 1
		}
		if !u.ScoreMode && len(values) > max {
			return fail("超过本轮限选数量")
		}
		version := 1
		if old, ok := u.Ballots[actor]; ok {
			version = old.Version + 1
			u.History = append(u.History, old)
		}
		u.Ballots[actor] = Ballot{Actor: actor, Key: key, Values: values, At: now, Version: version}
		return nil
	}
	return fail("投票单元不存在")
}
func equalValues(a, b map[string]int) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if b[k] != v {
			return false
		}
	}
	return true
}
func compare(a, b Score, avg bool) int {
	x, y := int64(a.Total), int64(b.Total)
	if avg {
		x *= int64(b.Count)
		y *= int64(a.Count)
	}
	if x > y {
		return -1
	}
	if x < y {
		return 1
	}
	if a.Override != b.Override {
		if a.Override > b.Override {
			return -1
		}
		return 1
	}
	return 0
}
func (e *Event) Preview(now int64) (Preview, error) {
	p := Preview{Rankings: map[string][]Score{}, Ties: []Tie{}}
	s := e.Active()
	if s == nil {
		return p, fail("没有当前阶段")
	}
	p.Stage = s.ID
	if s.Status == "ready" {
		return p, fail("本轮尚未开启")
	}
	if now < s.Deadline {
		return p, fail("阶段尚未截止")
	}
	if e.Status != "active" {
		return p, fail("活动已暂停或结束")
	}
	if s.Kind == "nomination" {
		return p, nil
	}
	for _, u := range s.Units {
		scores := make([]Score, len(u.Entries))
		for i, id := range u.Entries {
			scores[i] = Score{Entry: id}
			for _, b := range u.Ballots {
				if n, ok := b.Values[id]; ok {
					scores[i].Total += n
					scores[i].Count++
				}
			}
		}
		if len(u.Entries) > 1 && len(u.Ballots) == 0 {
			return p, fail("存在没有有效选票的单元")
		}
		if u.ScoreMode {
			for _, v := range scores {
				if v.Count == 0 {
					return p, fail("存在没有有效评分的条目")
				}
			}
		}
		if order := s.Resolved[u.ID]; len(order) > 0 {
			for i := range scores {
				for j, id := range order {
					if scores[i].Entry == id {
						scores[i].Override = len(order) - j
					}
				}
			}
		}
		sort.SliceStable(scores, func(i, j int) bool {
			c := compare(scores[i], scores[j], u.ScoreMode)
			if c == 0 {
				return scores[i].Entry < scores[j].Entry
			}
			return c < 0
		})
		for i := range scores {
			scores[i].Position = i + 1
		}
		for i := 0; i < len(scores); {
			j := i + 1
			for j < len(scores) && compare(scores[i], scores[j], u.ScoreMode) == 0 {
				j++
			}
			if j-i > 1 && (u.FullRank || i < u.Take && j > u.Take) {
				ids := []string{}
				for _, v := range scores[i:j] {
					ids = append(ids, v.Entry)
				}
				need := u.Take - i
				if u.FullRank {
					need = len(ids)
				}
				p.Ties = append(p.Ties, Tie{Unit: u.ID, Entries: ids, Need: need})
			}
			i = j
		}
		p.Rankings[u.ID] = scores
	}
	return p, nil
}
func (e *Event) Confirm(now int64, reason string, decision map[string][]string) error {
	s := e.Active()
	if s == nil {
		return fail("没有当前阶段")
	}
	if s.Status == "settled" {
		return fail("本轮已结算")
	}
	if len(decision) > 0 {
		if s.Kind != "runoff" || strings.TrimSpace(reason) == "" {
			return fail("仅加赛可裁定且必须填写原因")
		}
		if s.Resolved == nil {
			s.Resolved = map[string][]string{}
		}
		for unitID, order := range decision {
			var u *Unit
			for i := range s.Units {
				if s.Units[i].ID == unitID {
					u = &s.Units[i]
				}
			}
			if u == nil || !sameIDs(order, u.Entries) {
				return fail("裁定必须包含平票项的完整顺序")
			}
			s.Resolved[unitID] = order
		}
	}
	p, err := e.Preview(now)
	if err != nil {
		return err
	}
	if len(p.Ties) > 0 {
		if s.Kind == "runoff" {
			s.Status = "tie"
			return nil
		}
		units := []Unit{}
		for _, t := range p.Ties {
			scoreMode := false
			for _, original := range s.Units {
				if original.ID == t.Unit {
					scoreMode = original.ScoreMode
				}
			}
			units = append(units, unit(t.Unit, t.Entries, t.Need, scoreMode, true))
		}
		s.Status = "tie"
		parent := s.ID
		e.open("runoff", "平票加赛", units, now)
		e.Active().Parent = parent
		return nil
	}
	for i := range s.Units {
		s.Units[i].Results = p.Rankings[s.Units[i].ID]
	}
	s.Status = "settled"
	if s.Kind == "runoff" {
		parent := e.Stage(s.Parent)
		if parent == nil {
			return fail("原轮次不存在")
		}
		if parent.Resolved == nil {
			parent.Resolved = map[string][]string{}
		}
		for _, u := range s.Units {
			original := p.Rankings[u.ID]
			for _, x := range original {
				parent.Resolved[u.Name] = append(parent.Resolved[u.Name], x.Entry)
			}
		}
		e.Current = parent.ID
		parent.Status = "open"
		return e.Confirm(now, reason, nil)
	}
	if s.Kind == "nomination" {
		ids := []string{}
		for _, x := range e.Entries {
			if x.Status == "active" {
				ids = append(ids, x.ID)
			}
		}
		if len(ids) < e.Rules.Count {
			return fail("候选人数少于正式入选人数")
		}
		e.open("qualify", "海选", []Unit{unit("海选", ids, e.Rules.Count, false, false)}, now)
		return nil
	}
	winners := []string{}
	for _, u := range s.Units {
		for i, x := range u.Results {
			if i < u.Take {
				winners = append(winners, x.Entry)
			}
		}
	}
	switch s.Kind {
	case "qualify":
		if e.Type == "moe" {
			e.openMoe(winners, now, 1)
		} else {
			groups := make([][]string, 4)
			for i, id := range winners {
				g := i % 4
				if (i/4)%2 == 1 {
					g = 3 - g
				}
				groups[g] = append(groups[g], id)
			}
			units := []Unit{}
			for i, g := range groups {
				units = append(units, unit(fmt.Sprintf("%c 组", 'A'+i), g, 3, e.Rules.Mode == "score", false))
			}
			e.open("groups", "分组投票", units, now)
		}
	case "groups":
		if len(winners) != 12 {
			return fail("晋级名单必须为 12 项")
		}
		e.open("final", "12 强统一决选", []Unit{unit("最终决选", winners, 12, e.Rules.Mode == "score", true)}, now)
	case "final":
		e.Results = winners
		e.Status = "completed"
	case "moe":
		if len(s.Units) == 2 {
			losers := []string{}
			for _, u := range s.Units {
				for _, id := range u.Entries {
					if len(u.Results) > 0 && id != u.Results[0].Entry {
						losers = append(losers, id)
					}
				}
			}
			if len(losers) != 2 {
				return fail("季军赛名单不完整")
			}
			e.open("medals", "决赛与季军赛", []Unit{unit("决赛", winners, 1, false, false), unit("季军赛", losers, 1, false, false)}, now)
		} else {
			e.openMoe(winners, now, s.Round+1)
		}
	case "medals":
		if len(s.Units) != 2 || len(s.Units[0].Results) != 2 || len(s.Units[1].Results) != 2 {
			return fail("前三名结果不完整")
		}
		e.Results = []string{s.Units[0].Results[0].Entry, s.Units[0].Results[1].Entry, s.Units[1].Results[0].Entry}
		e.Status = "completed"
	}
	return nil
}
func sameIDs(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	seen := map[string]bool{}
	for _, x := range a {
		if seen[x] {
			return false
		}
		seen[x] = true
	}
	for _, x := range b {
		if !seen[x] {
			return false
		}
	}
	return true
}
func (e *Event) openMoe(ids []string, now int64, round int) {
	size := 1
	for size < len(ids) {
		size *= 2
	}
	slots := make([]string, size)
	copy(slots, ids)
	units := []Unit{}
	for i := 0; i < size/2; i++ {
		pair := []string{}
		for _, x := range []string{slots[i], slots[size-1-i]} {
			if x != "" {
				pair = append(pair, x)
			}
		}
		units = append(units, unit(fmt.Sprintf("第 %d 场", i+1), pair, 1, false, false))
	}
	e.open("moe", fmt.Sprintf("第 %d 轮", round), units, now)
	e.Active().Round = round
}

// Reorder changes only a round that has not received a ballot. The caller must
// also check deadline/status and record the adjustment reason.
func (e *Event) Reorder(order []string) error {
	s := e.Active()
	if s == nil || s.Status != "ready" {
		return fail("仅未开启的轮次可调整")
	}
	all := []string{}
	for _, u := range s.Units {
		if len(u.Ballots) > 0 {
			return fail("已有选票，不能调整分组或对阵")
		}
		all = append(all, u.Entries...)
	}
	if !sameIDs(order, all) {
		return fail("名单与当前轮次不一致")
	}
	pos := 0
	for i := range s.Units {
		n := len(s.Units[i].Entries)
		s.Units[i].Entries = append([]string{}, order[pos:pos+n]...)
		pos += n
	}
	return nil
}
