// Package contest contains the new, versioned contest domain. It has no dependency
// on the retired vote engine or HTTP/session implementations.
package contest

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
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
	TierCountback   bool   `json:"tier_countback,omitempty"`
	Module          string `json:"module,omitempty"`
	Pools           int    `json:"pools,omitempty"`
	Minimum         int    `json:"minimum,omitempty"`
	Reviewed        bool   `json:"reviewed,omitempty"`
	Mode            string `json:"mode"`
	Identity        string `json:"identity"`
	Count           int    `json:"count"`
	MaxSelect       int    `json:"max_select"`
	NominationLimit int    `json:"nomination_limit"`
	Visibility      string `json:"visibility"`
	MembersOnly     bool   `json:"members_only"`
}

// Template stores optional event-level visual configuration. Empty or
// "neutral" presets use the shared neutral artwork; custom events point only
// at neutral assets or files uploaded for that same event.
type Template struct {
	Preset         string            `json:"preset,omitempty"`
	ExportTitle    string            `json:"export_title,omitempty"`
	ExportSubtitle string            `json:"export_subtitle,omitempty"`
	ExportFooter   string            `json:"export_footer,omitempty"`
	Emblem         string            `json:"emblem,omitempty"`
	Chibi          string            `json:"chibi,omitempty"`
	StageArt       map[string]string `json:"stage_art,omitempty"`
	HeroImages     []string          `json:"hero_images,omitempty"`
	Accent         string            `json:"accent,omitempty"`
}

var templateAccentRE = regexp.MustCompile(`^#[0-9a-f]{6}$`)

var templateStageKeys = map[string]struct{}{
	"nomination": {},
	"qualify":    {},
	"groups":     {},
	"voting":     {},
	"final":      {},
	"runoff":     {},
}

func normalizeTemplateCopy(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

// Normalized returns a clean copy while preserving invalid values so Validate
// can report them instead of silently discarding operator input.
func (t Template) Normalized() Template {
	t.Preset = strings.ToLower(strings.TrimSpace(t.Preset))
	if t.Preset == "" {
		return Template{Preset: "neutral"}
	}
	if t.Preset == "neutral" {
		return Template{Preset: "neutral"}
	}
	t.ExportTitle = normalizeTemplateCopy(t.ExportTitle)
	t.ExportSubtitle = normalizeTemplateCopy(t.ExportSubtitle)
	t.ExportFooter = normalizeTemplateCopy(t.ExportFooter)
	t.Emblem = strings.TrimSpace(t.Emblem)
	t.Chibi = strings.TrimSpace(t.Chibi)
	t.Accent = strings.ToLower(strings.TrimSpace(t.Accent))
	if len(t.HeroImages) > 0 {
		images := make([]string, 0, len(t.HeroImages))
		seen := make(map[string]struct{}, len(t.HeroImages))
		for _, raw := range t.HeroImages {
			value := strings.TrimSpace(raw)
			if value == "" {
				continue
			}
			if _, exists := seen[value]; exists {
				continue
			}
			seen[value] = struct{}{}
			images = append(images, value)
		}
		if len(images) == 0 {
			t.HeroImages = nil
		} else {
			t.HeroImages = images
		}
	}
	if len(t.StageArt) > 0 {
		clean := make(map[string]string, len(t.StageArt))
		for key, raw := range t.StageArt {
			value := strings.TrimSpace(raw)
			if value != "" {
				clean[strings.ToLower(strings.TrimSpace(key))] = value
			}
		}
		if len(clean) == 0 {
			t.StageArt = nil
		} else {
			t.StageArt = clean
		}
	}
	return t
}

func allowedTemplateAsset(value, eventID string) bool {
	if len(value) > 600 || strings.Contains(value, "..") || strings.Contains(value, "//") || strings.ContainsAny(value, "?#\\\"'<>") {
		return false
	}
	prefix := ""
	if eventID != "" {
		prefix = "/uploads/contests/" + eventID + "/"
	}
	var rest string
	switch {
	case strings.HasPrefix(value, "/contest-assets/templates/shared/"):
		rest = strings.TrimPrefix(value, "/contest-assets/templates/shared/")
	case prefix != "" && strings.HasPrefix(value, prefix):
		rest = strings.TrimPrefix(value, prefix)
	default:
		return false
	}
	if rest == "" || strings.HasPrefix(rest, "/") || strings.HasSuffix(rest, "/") {
		return false
	}
	for _, char := range rest {
		switch {
		case char >= 'a' && char <= 'z':
		case char >= 'A' && char <= 'Z':
		case char >= '0' && char <= '9':
		case char == '.', char == '_', char == '-', char == '/':
		default:
			return false
		}
	}
	return true
}

func (t Template) Validate(eventID string) error {
	if t.Preset != "neutral" && t.Preset != "custom" {
		return fail("活动模板类型无效")
	}
	if t.Preset == "neutral" {
		return nil
	}
	if utf8.RuneCountInString(t.ExportTitle) > 120 || utf8.RuneCountInString(t.ExportSubtitle) > 120 || utf8.RuneCountInString(t.ExportFooter) > 160 {
		return fail("导出海报文字超出长度限制")
	}
	if t.Accent != "" && !templateAccentRE.MatchString(t.Accent) {
		return fail("主题色应使用 #RRGGBB 格式")
	}
	if len(t.HeroImages) > 3 {
		return fail("轮播壁纸最多设置 3 张")
	}
	for _, value := range t.HeroImages {
		if !allowedTemplateAsset(value, eventID) {
			return fail("轮播壁纸地址无效，请使用当前活动上传的图片")
		}
	}
	for _, value := range []string{t.Emblem, t.Chibi} {
		if value != "" && !allowedTemplateAsset(value, eventID) {
			return fail("模板图片地址无效，请重新上传")
		}
	}
	if len(t.StageArt) > 8 {
		return fail("阶段装饰图数量过多")
	}
	for key, value := range t.StageArt {
		if _, ok := templateStageKeys[key]; !ok {
			return fail("阶段装饰图标识无效")
		}
		if !allowedTemplateAsset(value, eventID) {
			return fail("阶段装饰图地址无效，请重新上传")
		}
	}
	return nil
}

type Source struct {
	Provider string `json:"provider"`
	ID       string `json:"id"`
	URL      string `json:"url"`
}
type Entry struct {
	ID              string   `json:"id"`
	Title           string   `json:"title"`
	Original        string   `json:"original"`
	TitleEdited     bool     `json:"title_edited,omitempty"`
	Work            string   `json:"work"`
	Image           string   `json:"image"`
	ImageSmall      string   `json:"image_small,omitempty"`
	ImageLarge      string   `json:"image_large,omitempty"`
	Sources         []Source `json:"sources"`
	Status          string   `json:"status"`
	Nominator       string   `json:"nominator,omitempty"`
	Nominators      []string `json:"nominators,omitempty"`
	NominationCount int      `json:"nomination_count,omitempty"`
}

// NormalizeNominators keeps the legacy single-nominator field in sync with
// the multi-nominator list so existing stored events need no offline migration.
func (x *Entry) NormalizeNominators() {
	seen := make(map[string]struct{}, len(x.Nominators)+1)
	out := make([]string, 0, len(x.Nominators)+1)
	add := func(actor string) {
		actor = strings.TrimSpace(actor)
		if actor == "" {
			return
		}
		if _, ok := seen[actor]; ok {
			return
		}
		seen[actor] = struct{}{}
		out = append(out, actor)
	}
	add(x.Nominator)
	for _, actor := range x.Nominators {
		add(actor)
	}
	x.Nominators = out
	if len(out) > 0 {
		x.Nominator = out[0]
	} else {
		x.Nominator = ""
	}
}

func (x Entry) HasNominator(actor string) bool {
	actor = strings.TrimSpace(actor)
	if actor == "" {
		return false
	}
	if x.Nominator == actor {
		return true
	}
	for _, candidate := range x.Nominators {
		if candidate == actor {
			return true
		}
	}
	return false
}

func (x Entry) NominatorCount() int {
	seen := make(map[string]struct{}, len(x.Nominators)+1)
	if actor := strings.TrimSpace(x.Nominator); actor != "" {
		seen[actor] = struct{}{}
	}
	for _, actor := range x.Nominators {
		if actor = strings.TrimSpace(actor); actor != "" {
			seen[actor] = struct{}{}
		}
	}
	return len(seen)
}

func (x *Entry) AddNominator(actor string) bool {
	actor = strings.TrimSpace(actor)
	if actor == "" {
		return false
	}
	x.NormalizeNominators()
	if x.HasNominator(actor) {
		return false
	}
	x.Nominators = append(x.Nominators, actor)
	x.Nominator = x.Nominators[0]
	return true
}

func (x *Entry) RemoveNominator(actor string) bool {
	actor = strings.TrimSpace(actor)
	if actor == "" {
		return false
	}
	x.NormalizeNominators()
	if !x.HasNominator(actor) {
		return false
	}
	remaining := make([]string, 0, len(x.Nominators))
	for _, candidate := range x.Nominators {
		if candidate != actor {
			remaining = append(remaining, candidate)
		}
	}
	x.Nominators = remaining
	if len(remaining) > 0 {
		x.Nominator = remaining[0]
	} else {
		x.Nominator = ""
	}
	return true
}

func entryHasSource(entry Entry, source Source) bool {
	for _, existing := range entry.Sources {
		if existing.Provider == source.Provider && existing.ID == source.ID {
			return true
		}
	}
	return false
}

func entrySharesSource(entry Entry, sources []Source) bool {
	for _, source := range sources {
		if entryHasSource(entry, source) {
			return true
		}
	}
	return false
}

func mergeSources(base, extra []Source) []Source {
	seen := map[string]struct{}{}
	out := make([]Source, 0, len(base)+len(extra))
	for _, source := range append(append([]Source{}, base...), extra...) {
		key := source.Provider + "\x00" + source.ID
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, source)
	}
	return out
}

type Ballot struct {
	Actor   string         `json:"actor"`
	Key     string         `json:"key"`
	Values  map[string]int `json:"values"`
	At      int64          `json:"at"`
	Version int            `json:"version"`
}
type Score struct {
	SCount   int    `json:"s_count,omitempty"`
	ACount   int    `json:"a_count,omitempty"`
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
	GroupVote bool              `json:"group_vote,omitempty"`
	StartRank int               `json:"start_rank,omitempty"`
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
	ClubLogo           string      `json:"club_logo,omitempty"`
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
	Template           Template    `json:"template"`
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
	Version  int                `json:"version,omitempty"`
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
	e.Template = e.Template.Normalized()
	if err := e.Template.Validate(e.ID); err != nil {
		return err
	}
	r := e.Rules
	min := 4
	if e.Type == "twelve" {
		min = 12
	}
	if r.Count < min || r.Count > 128 {
		return fail("正式人数超出范围")
	}
	if (e.Type == "moe") != (r.Module == "bracket") && r.Module != "" {
		return fail("活动类型与赛制不匹配")
	}
	if r.Module != "" {
		if (r.Pools != 2 && r.Pools != 4) || r.Minimum < 1 || r.Minimum > r.MaxSelect || r.Count%r.Pools != 0 || r.Identity != "account" {
			return fail("请检查分组和每组选择范围")
		}
		switch r.Module {
		case "bracket":
			if r.Count != 32 || r.Mode != "votes" || r.MaxSelect > 32/r.Pools {
				return fail("萌战需选出 32 名角色，每组限选不能超过晋级人数")
			}
		case "tier":
			if r.Count != 48 || r.Mode != "score" {
				return fail("两两分档需要 48 部作品")
			}
		case "classic":
			if r.Count%4 != 0 || r.Count < 16 {
				return fail("晋级作品须能均分四组，每组至少四部")
			}
		case "direct":
			if r.Count != 12 || r.Mode != "votes" {
				return fail("直接票选需要选出十二部")
			}
		default:
			return fail("投票方式无效")
		}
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
		return fail("轮次提醒时长应为 1 分钟至 90 天")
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
func (e *Event) SettingsEditable() bool {
	if e.Status == "draft" {
		return true
	}
	if e.Status != "active" && e.Status != "paused" {
		return false
	}
	s := e.Active()
	return s != nil && s.Kind == "nomination" && s.Status != "settled"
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
	if kind == "runoff" && e.Rules.Module != "" {
		s.Rules.MaxSelect = 1
	}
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
	e.Status = "active"
	e.open("nomination", "提名", nil, now)
	e.Active().Deadline = e.NominationDeadline
	return nil
}
func (e *Event) Nominate(actor string, x Entry, manager bool, now int64) error {
	s := e.Active()
	if !manager && (e.Status != "active" || s == nil || s.Kind != "nomination" || s.Status != "open") {
		return fail("提名未开放或已结束")
	}
	if manager && e.Status != "draft" && (s == nil || s.Kind != "nomination") {
		return fail("海选开始后名单已冻结")
	}
	if e.Rules.Module == "bracket" && (len(x.Sources) != 1 || (x.Sources[0].Provider != "bangumi_character" && x.Sources[0].Provider != "vndb_character")) {
		return fail("萌战仅接受角色条目")
	}
	if !manager && (e.Type == "twelve" || e.Rules.Module == "bracket") {
		actor = strings.TrimSpace(actor)
		if actor == "" {
			return fail("请先登录")
		}
		count := 0
		for _, existing := range e.Entries {
			if existing.Status == "active" && existing.HasNominator(actor) {
				count++
			}
		}
		addToExisting := func(index int) error {
			entry := &e.Entries[index]
			if entry.Status != "active" {
				return fail("此作品当前不可提名")
			}
			if entry.HasNominator(actor) {
				return fail("你已提名该作品")
			}
			if count >= e.Rules.NominationLimit {
				return fail("已达到提名数量限制")
			}
			entry.AddNominator(actor)
			return nil
		}
		if strings.TrimSpace(x.ID) != "" {
			for i := range e.Entries {
				if e.Entries[i].ID == x.ID {
					return addToExisting(i)
				}
			}
			return fail("作品不存在")
		}
		for i := range e.Entries {
			if e.Entries[i].Status == "active" && entrySharesSource(e.Entries[i], x.Sources) {
				return addToExisting(i)
			}
		}
	}
	if strings.TrimSpace(x.Title) == "" || len(x.Title) > 480 {
		return fail("条目名称无效")
	}
	count := 0
	for _, existing := range e.Entries {
		if !manager && existing.HasNominator(actor) && (e.Type != "twelve" || existing.Status == "active") {
			count++
		}
		if entrySharesSource(existing, x.Sources) {
			if e.Type == "twelve" && !manager {
				return fail("此作品当前不可提名")
			}
			return fail("此来源条目已经收录")
		}
	}
	if !manager && count >= e.Rules.NominationLimit {
		return fail("已达到提名数量限制")
	}
	if len(e.Entries) >= 1000 {
		return fail("候选项已达到上限")
	}
	if len(x.Sources) == 0 && !manager {
		return fail("请使用有效知识库来源")
	}
	x.ID = ID()
	x.Status = "active"
	x.NominationCount = 0
	if e.Type == "twelve" || e.Rules.Module == "bracket" {
		x.Nominator = ""
		x.Nominators = nil
		if !manager {
			x.AddNominator(actor)
		}
	} else {
		x.Nominator = actor
		x.Nominators = nil
	}
	e.Entries = append(e.Entries, x)
	return nil
}

// WithdrawNomination removes only the caller from an active entry. The shared
// candidate remains in the pool while another nominator still supports it.
func (e *Event) WithdrawNomination(actor, id string, now int64) error {
	st := e.Active()
	if (e.Type != "twelve" && e.Rules.Module != "bracket") || e.Status != "active" || st == nil || st.Kind != "nomination" || st.Status != "open" {
		return fail("提名未开放或已结束")
	}
	for i := range e.Entries {
		x := &e.Entries[i]
		if actor == "" || x.ID != id || x.Status != "active" || !x.HasNominator(actor) {
			continue
		}
		legacyMerged := len(x.Nominators) == 0 && x.Nominator == actor && len(x.Sources) > 1
		x.RemoveNominator(actor)
		if x.NominatorCount() == 0 && !legacyMerged {
			e.Entries = append(e.Entries[:i], e.Entries[i+1:]...)
		}
		return nil
	}
	return fail("该作品不在你的提名名单中")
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
	seenIDs := map[string]bool{}
	for _, id := range ids {
		if seenIDs[id] {
			return fail("重复选择了同一条目")
		}
		seenIDs[id] = true
		if i, ok := index[id]; !ok || e.Entries[i].Status != "active" {
			return fail("条目不存在")
		}
	}
	for n, id := range ids {
		if merge && n == 0 {
			continue
		}
		i := index[id]
		if merge {
			j := index[ids[0]]
			if i == j {
				continue
			}
			e.Entries[i].NormalizeNominators()
			for _, actor := range e.Entries[i].Nominators {
				e.Entries[j].AddNominator(actor)
			}
			e.Entries[j].Sources = mergeSources(e.Entries[j].Sources, e.Entries[i].Sources)
			e.Entries[i].Nominator = ""
			e.Entries[i].Nominators = nil
		}
		e.Entries[i].Status = "excluded"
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
			e.Entries[i].TitleEdited = true
			e.Entries[i].Title = x.Title
			e.Entries[i].Work = x.Work
			return nil
		}
	}
	return fail("条目不存在")
}
func (e *Event) Vote(stageID, unitID, actor, key string, values map[string]int, now int64) error {
	s := e.Active()
	if e.Status != "active" || s == nil || s.ID != stageID || s.Status != "open" || s.Kind == "nomination" {
		return fail("当前轮次不接受提交")
	}
	if s.Kind == "qualify" && len(values) < s.Rules.Minimum {
		return fail("未达到每组最低选择数")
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
		if s.Kind == "final" && s.Rules.Module == "tier" {
			if len(u.Entries) != 48 {
				return fail("正式投票名单不完整")
			}
			for start := 0; start < 48; start += 12 {
				var counts [4]int
				for _, id := range u.Entries[start : start+12] {
					n := values[id]
					if n < 1 || n > 4 {
						return fail("分档分值无效")
					}
					counts[n-1]++
				}
				if counts != [4]int{3, 3, 3, 3} {
					return fail("每组每档须有三部作品")
				}
			}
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
	// Optional tier countback applies only after an exact points tie.
	if a.SCount != b.SCount {
		return b.SCount - a.SCount
	}
	if a.ACount != b.ACount {
		return b.ACount - a.ACount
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
	if e.Status != "active" {
		return p, fail("活动已暂停或结束")
	}
	if s.Kind == "nomination" {
		return p, nil
	}
	for _, u := range s.Units {
		scores := make([]Score, len(u.Entries))
		index := make(map[string]int, len(u.Entries))
		for i, id := range u.Entries {
			scores[i] = Score{Entry: id}
			index[id] = i
		}
		for _, b := range u.Ballots {
			for id, n := range b.Values {
				if i, ok := index[id]; ok {
					scores[i].Total += n
					scores[i].Count++
					if s.Kind == "final" && s.Rules.Module == "tier" && s.Rules.TierCountback {
						switch n {
						case 4:
							scores[i].SCount++
						case 3:
							scores[i].ACount++
						}
					}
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
			// Rank every published finalist without forcing runoffs below the cut.
			// Group ranking votes use the same rule for their selected places.
			ranked := u.FullRank || ((s.Kind == "final" && s.Rules.Module == "tier" || u.GroupVote) && i < u.Take)
			if j-i > 1 && (ranked || i < u.Take && j > u.Take) {
				ids := []string{}
				for _, v := range scores[i:j] {
					ids = append(ids, v.Entry)
				}
				need := u.Take - i
				if ranked {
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
		if s.Kind != "runoff" {
			return fail("仅加赛可裁定")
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
			full := s.Rules.Module == "" || s.Kind == "final"
			for _, original := range s.Units {
				if original.ID == t.Unit {
					scoreMode = original.ScoreMode
					full = full || original.FullRank || original.GroupVote
				}
			}
			units = append(units, unit(t.Unit, t.Entries, t.Need, scoreMode, full))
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
		if e.Rules.Module != "" {
			groups := make([][]string, e.Rules.Pools)
			for i, id := range ids {
				g := i % len(groups)
				if i/len(groups)%2 == 1 {
					g = len(groups) - 1 - g
				}
				groups[g] = append(groups[g], id)
			}
			var units []Unit
			for i, group := range groups {
				if len(group) < e.Rules.MaxSelect {
					return fail("每组候选不足，请补充作品")
				}
				units = append(units, unit(fmt.Sprintf("%c 组", 'A'+i), group, e.Rules.Count/len(groups), false, false))
			}
			e.open("qualify", "海选", units, now)
			return nil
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
		if e.Rules.Module == "direct" {
			e.Results = winners
			e.Status = "completed"
			return nil
		}
		if e.Rules.Module == "bracket" {
			seeds := make([]string, 0, 32)
			for rank := 0; rank < s.Units[0].Take; rank++ {
				for _, pool := range s.Units {
					seeds = append(seeds, pool.Results[rank].Entry)
				}
			}
			if len(seeds) != 32 {
				return fail("海选晋级人数不足")
			}
			e.openBracket(1, seeds, now)
			return nil
		}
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
			if e.Rules.Module == "tier" {
				var all []string
				for _, g := range groups {
					all = append(all, g...)
				}
				if len(all) != 48 {
					return fail("正式投票需要四十八部作品")
				}
				e.open("final", "偏好排序", []Unit{unit("个人分档", all, 12, true, false)}, now)
				return nil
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
		if e.Rules.Module == "bracket" {
			return e.advanceBracket(s, now)
		}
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
		if e.Rules.Module == "bracket" {
			return e.advanceBracket(s, now)
		}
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
// also check status and record the adjustment reason.
func (e *Event) Reorder(order []string) error {
	s := e.Active()
	if s == nil || s.Status != "ready" {
		return fail("仅未开启的轮次可调整")
	}
	all := []string{}
	for _, u := range s.Units {
		if len(u.Ballots) > 0 || len(u.History) > 0 {
			return fail("已有选票，不能调整分组或对阵")
		}
		if !u.GroupVote {
			all = append(all, u.Entries...)
		}
	}
	if !sameIDs(order, all) {
		return fail("名单与当前轮次不一致")
	}
	pos := 0
	for i := range s.Units {
		if s.Units[i].GroupVote {
			continue
		}
		n := len(s.Units[i].Entries)
		s.Units[i].Entries = append([]string{}, order[pos:pos+n]...)
		pos += n
	}
	return nil
}
