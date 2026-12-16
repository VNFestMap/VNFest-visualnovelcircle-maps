package httpapi

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
	_ "golang.org/x/image/webp"
)

func contestHash(s string) string { b := sha256.Sum256([]byte(s)); return hex.EncodeToString(b[:]) }
func (s *Server) contestSign(token string) string {
	m := hmac.New(sha256.New, []byte(s.cfg.SessionSecret))
	m.Write([]byte("contest-browser-v1:" + token))
	return token + "." + hex.EncodeToString(m.Sum(nil))
}
func (s *Server) contestBrowser(r *http.Request) string {
	c, err := r.Cookie("contest_browser")
	if err != nil || len(c.Value) != 129 {
		return ""
	}
	raw := c.Value[:64]
	if len(s.cfg.SessionSecret) < 16 {
		return ""
	}
	expected := s.contestSign(raw)
	if subtle.ConstantTimeCompare([]byte(expected), []byte(c.Value)) != 1 {
		return ""
	}
	return raw
}
func (s *Server) contestEnabled() bool { return os.Getenv("VNFEST_CONTESTS_ENABLED") == "true" }

// Shared campus networks must not share one browser's submission/search budget.
// Uninitialised clients keep the IP fallback until bootstrap issues a signed ID.
func (s *Server) contestRateIdentity(r *http.Request) string {
	if token := s.contestBrowser(r); token != "" {
		return contestHash(token)
	}
	return "ip:" + contestHash(clientIP(r))
}
func normalizeContestClubLogo(raw string) string {
	value := strings.TrimSpace(raw)
	if value == "" || len(value) > 600 || strings.ContainsAny(value, "\"'<>\\") {
		return ""
	}
	lower := strings.ToLower(value)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		parsed, err := url.Parse(value)
		if err == nil && parsed.Host != "" {
			return value
		}
		return ""
	}
	value = strings.TrimPrefix(value, "./")
	if strings.HasPrefix(value, "/") {
		if strings.HasPrefix(value, "//") {
			return ""
		}
		value = strings.TrimPrefix(value, "/")
	}
	if publicAPILogoPath.MatchString(value) {
		return "/" + value
	}
	return ""
}

func (s *Server) contestClubProfile(ctx context.Context, club int64, country string) (string, string, bool) {
	fallback := fmt.Sprintf("同好会 #%d", club)
	if s.files == nil {
		return fallback, "", false
	}
	file := "clubs.json"
	if country == "japan" {
		file = "clubs_japan.json"
	}
	var doc map[string]any
	if s.files.ReadJSON(ctx, file, &doc) != nil {
		return fallback, "", false
	}
	for _, v := range anySlice(doc["data"]) {
		if row, ok := v.(map[string]any); ok && integerValue(row["id"]) == club {
			return firstNonEmpty(stringValue(row["name"]), fallback), normalizeContestClubLogo(stringValue(row["logo_url"])), true
		}
	}
	return fallback, "", false
}

func contestError(w http.ResponseWriter, status int, code string, err error) {
	writeJSONStatus(w, status, map[string]any{"success": false, "code": code, "message": err.Error(), "server_time": time.Now().Unix()})
}
func contestOK(w http.ResponseWriter, data any) {
	writeJSON(w, map[string]any{"success": true, "data": data, "server_time": time.Now().Unix()})
}
func (s *Server) contestLoad(ctx context.Context, id string) (contest.Event, error) {
	var e contest.Event
	var raw string
	err := s.db.QueryRowContext(ctx, "SELECT payload FROM contest_events WHERE id=? OR slug=?", id, id).Scan(&raw)
	if err != nil {
		return e, err
	}
	err = json.Unmarshal([]byte(raw), &e)
	for i := range e.Entries {
		e.Entries[i].NominationCount = 0
		entry := &e.Entries[i]
		if !entry.TitleEdited && len(entry.Sources) == 1 && entry.Sources[0].Provider == "vndb_character" && strings.TrimSpace(entry.Original) != "" && !strings.ContainsFunc(entry.Title, func(r rune) bool { return r > 127 }) {
			entry.Title = entry.Original
		}
	}
	e.Template = e.Template.Normalized()
	if name, logo, found := s.contestClubProfile(ctx, e.Club, e.Country); found {
		if e.ClubName == "" || strings.HasPrefix(e.ClubName, "同好会 #") {
			e.ClubName = name
		}
		e.ClubLogo = logo
	}
	return e, err
}
func (s *Server) contestSave(ctx context.Context, e *contest.Event, expected int) error {
	return s.contestPersist(ctx, e, expected, "", "")
}

// Ballot writes change only the current stage, affected units and this voter's heads.
// Keep the same optimistic lock and immutable event snapshot for both write paths.
func (s *Server) contestPersist(ctx context.Context, e *contest.Event, expected int, voter, unitID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	e.Version = expected + 1
	raw, err := json.Marshal(e)
	if err != nil {
		return err
	}
	if expected == 0 {
		_, err = tx.ExecContext(ctx, "INSERT INTO contest_events(id,slug,club_id,country,kind,status,version,payload) VALUES(?,?,?,?,?,?,?,?)", e.ID, e.Slug, e.Club, e.Country, e.Type, e.Status, e.Version, string(raw))
	} else {
		var r sql.Result
		r, err = tx.ExecContext(ctx, "UPDATE contest_events SET status=?,version=?,payload=? WHERE id=? AND version=?", e.Status, e.Version, string(raw), e.ID, expected)
		if err == nil {
			n, _ := r.RowsAffected()
			if n != 1 {
				return fmt.Errorf("活动已被其他操作更新，请重新加载")
			}
		}
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO contest_snapshots(event_id,version,payload,created_at) VALUES(?,?,?,?)", e.ID, e.Version, string(raw), time.Now().Unix()); err != nil {
		return err
	}
	if voter != "" {
		st := e.Active()
		if st == nil {
			return fmt.Errorf("投票阶段不存在")
		}
		data, err := json.Marshal(st)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE contest_stages SET payload=? WHERE event_id=? AND id=?", string(data), e.ID, st.ID); err != nil {
			return err
		}
		for _, u := range st.Units {
			if unitID != "" && unitID != u.ID {
				continue
			}
			b, ok := u.Ballots[voter]
			if !ok {
				return fmt.Errorf("缺少分组选票")
			}
			data, err = json.Marshal(u)
			if err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "UPDATE contest_units SET payload=? WHERE event_id=? AND stage_id=? AND id=?", string(data), e.ID, st.ID, u.ID); err != nil {
				return err
			}
			data, err = json.Marshal(b)
			if err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM contest_ballots WHERE event_id=? AND stage_id=? AND unit_id=? AND actor=?", e.ID, st.ID, u.ID, voter); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "INSERT INTO contest_ballots(event_id,stage_id,unit_id,actor,version,payload) VALUES(?,?,?,?,?,?)", e.ID, st.ID, u.ID, voter, b.Version, string(data)); err != nil {
				return err
			}
		}
		return tx.Commit()
	}
	for _, table := range []string{"contest_stages", "contest_entries", "contest_sources", "contest_units", "contest_results"} {
		if _, err = tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE event_id=?", e.ID); err != nil {
			return err
		}
	}
	for _, entry := range e.Entries {
		b, _ := json.Marshal(entry)
		if _, err = tx.ExecContext(ctx, "INSERT INTO contest_entries(event_id,id,payload) VALUES(?,?,?)", e.ID, entry.ID, string(b)); err != nil {
			return err
		}
		if entry.Status == "active" {
			for _, src := range entry.Sources {
				if _, err = tx.ExecContext(ctx, "INSERT INTO contest_sources(event_id,provider,source_id,entry_id) VALUES(?,?,?,?)", e.ID, src.Provider, src.ID, entry.ID); err != nil {
					return err
				}
			}
		}
	}
	for _, st := range e.Stages {
		b, _ := json.Marshal(st)
		if _, err = tx.ExecContext(ctx, "INSERT INTO contest_stages(event_id,id,payload) VALUES(?,?,?)", e.ID, st.ID, string(b)); err != nil {
			return err
		}
		for _, u := range st.Units {
			b, _ := json.Marshal(u)
			if _, err = tx.ExecContext(ctx, "INSERT INTO contest_units(event_id,id,stage_id,payload) VALUES(?,?,?,?)", e.ID, u.ID, st.ID, string(b)); err != nil {
				return err
			}
			if st.Status == "settled" {
				b, _ = json.Marshal(u.Results)
				if _, err = tx.ExecContext(ctx, "INSERT INTO contest_results(event_id,stage_id,unit_id,payload) VALUES(?,?,?,?)", e.ID, st.ID, u.ID, string(b)); err != nil {
					return err
				}
			}
		}
	}
	// Keep private ballot projections separate from public event views. Full history
	// remains in immutable event snapshots; each projection stores only its head.
	for _, stage := range e.Stages {
		for _, unit := range stage.Units {
			for actor, b := range unit.Ballots {
				data, _ := json.Marshal(b)
				if _, err = tx.ExecContext(ctx, "DELETE FROM contest_ballots WHERE event_id=? AND stage_id=? AND unit_id=? AND actor=?", e.ID, stage.ID, unit.ID, actor); err != nil {
					return err
				}
				if _, err = tx.ExecContext(ctx, "INSERT INTO contest_ballots(event_id,stage_id,unit_id,actor,version,payload) VALUES(?,?,?,?,?,?)", e.ID, stage.ID, unit.ID, actor, b.Version, string(data)); err != nil {
					return err
				}
			}
		}
	}
	for _, op := range e.Operations {
		if op.Version != e.Version {
			continue
		}
		pub := 0
		if op.Public {
			pub = 1
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO contest_operations(id,event_id,actor,action,reason,created_at,public,version) VALUES(?,?,?,?,?,?,?,?)", op.ID, e.ID, op.Actor, op.Action, op.Reason, op.At, pub, op.Version); err != nil {
			return err
		}
	}
	return tx.Commit()
}
func (s *Server) contestManager(r *http.Request, club int64, country string) bool {
	id, role := s.optionalSessionUser(r)
	if id == nil || role == "" {
		return false
	}
	u, err := s.findUser(r.Context(), *id)
	return err == nil && u != nil && s.canManageClubCodes(r.Context(), u, club, country)
}
func (s *Server) contestCSRF(w http.ResponseWriter, r *http.Request) bool {
	if !sameOrigin(r) {
		return false
	}
	c, err := r.Cookie("contest_csrf")
	if err != nil || len(c.Value) != 32 {
		return false
	}
	v := r.Header.Get("X-Contest-CSRF")
	return len(v) == 32 && subtle.ConstantTimeCompare([]byte(v), []byte(c.Value)) == 1
}

func (s *Server) contestUpload(w http.ResponseWriter, r *http.Request) {
	if s.files == nil {
		contestError(w, 503, "storage_unavailable", fmt.Errorf("图片上传服务不可用"))
		return
	}
	if !s.contestCSRF(w, r) {
		contestError(w, 403, "csrf_invalid", fmt.Errorf("请求校验失败，请刷新页面"))
		return
	}
	if !allowRateKey("contest-upload:"+s.contestRateIdentity(r), 60, time.Minute) {
		contestError(w, 429, "rate_limited", fmt.Errorf("上传请求较多，请稍后重试"))
		return
	}
	eventID := strings.TrimSpace(r.URL.Query().Get("event_id"))
	if eventID == "" {
		contestError(w, 400, "event_required", fmt.Errorf("缺少活动标识"))
		return
	}
	e, err := s.contestLoad(r.Context(), eventID)
	if err != nil {
		contestError(w, 404, "not_found", fmt.Errorf("活动不存在"))
		return
	}
	if !s.contestManager(r, e.Club, e.Country) {
		contestError(w, 403, "forbidden", fmt.Errorf("没有同好会管理权限"))
		return
	}
	if !e.SettingsEditable() {
		contestError(w, 409, "settings_locked", fmt.Errorf("进入海选后模板素材已锁定"))
		return
	}
	uploaded, err := parseUploadedImage(w, r, "file", postImageMaxBytes)
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	if err != nil {
		contestError(w, 422, "invalid_upload", err)
		return
	}
	if len(uploaded.Bytes) > 5<<20 {
		contestError(w, 422, "invalid_upload", fmt.Errorf("图片大小不能超过 5MB"))
		return
	}
	width, height := 0, 0
	config, _, decodeErr := image.DecodeConfig(bytes.NewReader(uploaded.Bytes))
	if decodeErr != nil || config.Width < 1 || config.Height < 1 {
		contestError(w, 422, "invalid_upload", fmt.Errorf("图片内容无法识别"))
		return
	}
	if config.Width > postImageMaxSide || config.Height > postImageMaxSide || int64(config.Width)*int64(config.Height) > postImageMaxPixels {
		contestError(w, 422, "invalid_upload", fmt.Errorf("图片尺寸过大"))
		return
	}
	width, height = config.Width, config.Height
	relative := filepath.ToSlash(filepath.Join("contests", safeUploadID(e.ID), contest.ID()+"."+uploaded.Ext))
	if err := s.files.SaveUpload(r.Context(), relative, bytes.NewReader(uploaded.Bytes)); err != nil {
		contestError(w, 500, "upload_failed", fmt.Errorf("无法保存图片"))
		return
	}
	result := map[string]any{"url": "/uploads/" + relative}
	if width > 0 {
		result["width"] = width
		result["height"] = height
	}
	contestOK(w, result)
}

func (s *Server) contestIdentity(w http.ResponseWriter, r *http.Request, e contest.Event, code string) (string, error) {
	now := time.Now().Unix()
	actor := ""
	kind := e.Rules.Identity
	if kind == "account" {
		id, role := s.optionalSessionUser(r)
		if id == nil || role == "" {
			return "", fmt.Errorf("请先登录")
		}
		actor = fmt.Sprintf("user:%d", *id)
		if e.Rules.MembersOnly {
			var n int
			if err := s.db.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM club_memberships WHERE user_id=? AND club_id=? AND country=? AND status='active'", *id, e.Club, e.Country).Scan(&n); err != nil || n == 0 {
				return "", fmt.Errorf("仅本同好会成员可参与")
			}
		}
	} else {
		if len(s.cfg.SessionSecret) < 16 {
			return "", fmt.Errorf("参与身份签名配置未完成")
		}
		token := s.contestBrowser(r)
		if token == "" {
			token = contest.ID() + contest.ID()
			http.SetCookie(w, &http.Cookie{Name: "contest_browser", Value: s.contestSign(token), Path: "/api/contests/", HttpOnly: true, Secure: r.TLS != nil || strings.HasPrefix(s.cfg.SiteURL, "https:"), SameSite: http.SameSiteLaxMode, MaxAge: 86400 * 90})
		}
		actor = "browser:" + contestHash(token)
		if kind == "code" {
			var digest, bound, id string
			var expires int64
			var revoked int
			var err error
			if code != "" {
				err = s.db.QueryRowContext(r.Context(), "SELECT id,digest,bound_actor,expires_at,revoked FROM contest_codes WHERE event_id=? AND digest=?", e.ID, contestHash(code)).Scan(&id, &digest, &bound, &expires, &revoked)
			} else {
				err = s.db.QueryRowContext(r.Context(), "SELECT id,digest,bound_actor,expires_at,revoked FROM contest_codes WHERE event_id=? AND bound_actor=? AND revoked=0", e.ID, actor).Scan(&id, &digest, &bound, &expires, &revoked)
			}
			if err != nil || revoked != 0 || expires <= now {
				return "", fmt.Errorf("请输入有效参与码")
			}
			if bound != "" && bound != actor {
				return "", fmt.Errorf("参与码已绑定其他浏览器")
			}
			if bound == "" {
				res, err := s.db.ExecContext(r.Context(), "UPDATE contest_codes SET bound_actor=? WHERE id=? AND bound_actor='' AND revoked=0", actor, id)
				if err != nil {
					return "", err
				}
				n, _ := res.RowsAffected()
				if n != 1 {
					return "", fmt.Errorf("参与码绑定冲突")
				}
			}
			actor = "code:" + id
		}
	}
	var n int
	if err := s.db.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM contest_participants WHERE event_id=? AND actor=?", e.ID, actor).Scan(&n); err != nil {
		return "", err
	}
	if n == 0 {
		if _, err := s.db.ExecContext(r.Context(), "INSERT INTO contest_participants(event_id,actor,kind,created_at) VALUES(?,?,?,?)", e.ID, actor, kind, now); err != nil {
			return "", fmt.Errorf("参与身份初始化冲突，请重试")
		}
	}
	return actor, nil
}
func contestPublic(e contest.Event, actor string) map[string]any {
	e.Template = e.Template.Normalized()
	entries := append([]contest.Entry{}, e.Entries...)
	for i := range entries {
		entries[i].Nominator = ""
		entries[i].Nominators = nil
		entries[i].NominationCount = 0
	}
	stages := []map[string]any{}
	for _, st := range e.Stages {
		if st.Status != "settled" && st.Status != "tie" && st.ID != e.Current {
			continue
		}
		units := []map[string]any{}
		for _, u := range st.Units {
			view := map[string]any{"id": u.ID, "name": u.Name, "entries": u.Entries, "take": u.Take, "score_mode": u.ScoreMode}
			if u.GroupVote {
				view["group_vote"] = true
				view["start_rank"] = u.StartRank
			}
			if b, ok := u.Ballots[actor]; ok {
				view["ballot"] = map[string]any{"values": b.Values, "version": b.Version}
			}
			if st.Status == "settled" {
				view["results"] = u.Results
			} else if e.Rules.Visibility == "realtime" {
				tally := map[string]int{}
				counts := map[string]int{}
				for _, b := range u.Ballots {
					for id, n := range b.Values {
						tally[id] += n
						counts[id]++
					}
				}
				view["tally"] = tally
				view["rating_counts"] = counts
			}
			units = append(units, view)
		}
		stages = append(stages, map[string]any{"id": st.ID, "kind": st.Kind, "name": st.Name, "round": st.Round, "parent": st.Parent, "status": st.Status, "deadline": st.Deadline, "units": units, "rules": st.Rules})
	}
	ops := []map[string]any{}
	for _, op := range e.Operations {
		if op.Public {
			ops = append(ops, map[string]any{"action": op.Action, "reason": op.Reason, "at": op.At})
		}
	}
	return map[string]any{"id": e.ID, "slug": e.Slug, "title": e.Title, "description": e.Description, "club_name": e.ClubName, "club_logo": e.ClubLogo, "club_id": e.Club, "country": e.Country, "type": e.Type, "status": e.Status, "version": e.Version, "rules": e.Rules, "template": e.Template, "entries": entries, "stages": stages, "current": e.Current, "results": e.Results, "operations": ops}
}

func contestManageView(e contest.Event) contest.Event {
	view := e
	view.Template = view.Template.Normalized()
	view.Entries = append([]contest.Entry(nil), e.Entries...)
	for i := range view.Entries {
		view.Entries[i].NominationCount = view.Entries[i].NominatorCount()
		view.Entries[i].Nominator = ""
		view.Entries[i].Nominators = nil
	}
	return view
}

// Qualifying entries are disjoint. A single flat ballot covers every pool.
func splitPoolVote(st *contest.Stage, in *contestInput) error {
	if in.Unit != "" || len(st.Units) == 0 {
		return fmt.Errorf("请完成全部海选分组后统一提交")
	}
	in.pools = make(map[string]map[string]int)
	matched := 0
	for _, u := range st.Units {
		group := map[string]int{}
		for _, id := range u.Entries {
			if n, ok := in.Values[id]; ok {
				group[id] = n
				matched++
			}
		}
		if len(group) < st.Rules.Minimum || len(group) > st.Rules.MaxSelect {
			return fmt.Errorf("每组请选择 %d 至 %d 部作品", st.Rules.Minimum, st.Rules.MaxSelect)
		}
		in.pools[u.ID] = group
	}
	if matched != len(in.Values) {
		return fmt.Errorf("存在无效海选作品")
	}
	return nil
}

type contestInput struct {
	Early        bool `json:"early"`
	pools        map[string]map[string]int
	replays      int
	Version      int                 `json:"version"`
	Title        string              `json:"title"`
	Description  string              `json:"description"`
	Type         string              `json:"type"`
	Club         int64               `json:"club_id"`
	Country      string              `json:"country"`
	Rules        contest.Rules       `json:"rules"`
	Template     *contest.Template   `json:"template"`
	Deadline     int64               `json:"deadline"`
	RoundSeconds int64               `json:"round_seconds"`
	Reason       string              `json:"reason"`
	Code         string              `json:"code"`
	Count        int                 `json:"count"`
	Entry        contest.Entry       `json:"entry"`
	IDs          []string            `json:"ids"`
	Merge        bool                `json:"merge"`
	Decisions    map[string][]string `json:"decisions"`
	Values       map[string]int      `json:"values"`
	Key          string              `json:"key"`
	Unit         string              `json:"unit_id"`
	Stage        string              `json:"stage_id"`
}

func (s *Server) contests(w http.ResponseWriter, r *http.Request) {
	if !s.contestEnabled() {
		contestError(w, 404, "feature_disabled", fmt.Errorf("赛事功能尚未启用"))
		return
	}
	if s.db == nil {
		contestError(w, 503, "storage_unavailable", fmt.Errorf("数据服务不可用"))
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	path := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/contests/v1/"), "/")
	parts := strings.Split(path, "/")
	if path == "bootstrap" && r.Method == "GET" {
		if s.contestBrowser(r) == "" && len(s.cfg.SessionSecret) >= 16 {
			raw := contest.ID() + contest.ID()
			http.SetCookie(w, &http.Cookie{Name: "contest_browser", Value: s.contestSign(raw), Path: "/api/contests/", HttpOnly: true, Secure: r.TLS != nil || strings.HasPrefix(s.cfg.SiteURL, "https:"), SameSite: http.SameSiteLaxMode, MaxAge: 86400 * 90})
		}
		token := contest.ID()
		if c, err := r.Cookie("contest_csrf"); err == nil && len(c.Value) == 32 {
			token = c.Value
		}
		http.SetCookie(w, &http.Cookie{Name: "contest_csrf", Value: token, Path: "/api/contests/", HttpOnly: true, Secure: r.TLS != nil || strings.HasPrefix(s.cfg.SiteURL, "https:"), SameSite: http.SameSiteStrictMode})
		id, role := s.optionalSessionUser(r)
		memberships := []map[string]any{}
		nickname := ""
		if id != nil && role != "" {
			memberships = s.memberships(r.Context(), *id)
			_ = s.db.QueryRowContext(r.Context(), "SELECT COALESCE(NULLIF(TRIM(nickname), ''), username) FROM users WHERE id = ?", *id).Scan(&nickname)
		}
		contestOK(w, map[string]any{"csrf": token, "user_id": id, "role": role, "nickname": nickname, "memberships": memberships})
		return
	}
	if path == "catalog/search" || strings.HasPrefix(path, "catalog/entries/") {
		if !allowRateKey("contest-search:"+s.contestRateIdentity(r), 60, time.Minute) {
			contestError(w, 429, "rate_limited", fmt.Errorf("搜索请求较多，请稍后重试"))
			return
		}
		if r.Method != "GET" {
			methodNotAllowed(w, "GET")
			return
		}
		if path == "catalog/search" {
			s.contestCatalog(w, r)
		} else {
			s.contestCatalogDetail(w, r, parts)
		}
		return
	}
	if path == "uploads" {
		if r.Method != http.MethodPost {
			methodNotAllowed(w, "POST")
			return
		}
		s.contestUpload(w, r)
		return
	}
	if parts[0] != "events" {
		contestError(w, 404, "not_found", fmt.Errorf("接口不存在"))
		return
	}
	if len(parts) > 3 {
		contestError(w, 404, "not_found", fmt.Errorf("接口不存在"))
		return
	}
	if r.Method != "GET" && r.Method != "POST" && r.Method != "PUT" {
		methodNotAllowed(w, "GET, POST, PUT")
		return
	}
	var in contestInput
	if r.Method != "GET" {
		if !s.contestCSRF(w, r) {
			contestError(w, 403, "csrf_invalid", fmt.Errorf("请求校验失败，请刷新页面"))
			return
		}
		if err := decodeJSON(r, &in, 1<<20); err != nil {
			contestError(w, 400, "invalid_json", fmt.Errorf("请求内容无效"))
			return
		}
	}
	if len(parts) == 1 {
		if r.Method == "GET" {
			s.contestList(w, r)
			return
		}
		if r.Method != "POST" {
			methodNotAllowed(w, "GET, POST")
			return
		}
		if !s.contestManager(r, in.Club, in.Country) {
			contestError(w, 403, "forbidden", fmt.Errorf("没有同好会管理权限"))
			return
		}
		in.Rules.Reviewed = false
		template := contest.Template{Preset: "neutral"}
		if in.Template != nil {
			template = in.Template.Normalized()
		}
		e := contest.Event{ID: contest.ID(), Title: in.Title, Description: in.Description, Club: in.Club, Country: in.Country, Type: in.Type, Status: "draft", Rules: in.Rules, Template: template, RoundSeconds: in.RoundSeconds, NominationDeadline: in.Deadline, Entries: []contest.Entry{}, Stages: []contest.Stage{}}
		e.ClubName, e.ClubLogo, _ = s.contestClubProfile(r.Context(), e.Club, e.Country)
		e.Slug = e.ID
		if err := e.Validate(); err != nil {
			contestError(w, 400, "invalid_settings", err)
			return
		}
		id, _ := s.optionalSessionUser(r)
		e.Log(fmt.Sprint(*id), "create", "", false)
		if err := s.contestSave(r.Context(), &e, 0); err != nil {
			contestError(w, 500, "storage_error", err)
			return
		}
		contestOK(w, e)
		return
	}
	e, err := s.contestLoad(r.Context(), parts[1])
	if err != nil {
		contestError(w, 404, "not_found", fmt.Errorf("活动不存在"))
		return
	}
	if (in.Club != 0 && in.Club != e.Club) || (in.Country != "" && in.Country != e.Country) || (r.URL.Query().Has("club_id") && (r.URL.Query().Get("club_id") != fmt.Sprint(e.Club) || r.URL.Query().Get("country") != e.Country)) {
		contestError(w, 404, "not_found", fmt.Errorf("该同好会没有此活动"))
		return
	}
	manager := s.contestManager(r, e.Club, e.Country)
	action := ""
	if len(parts) > 2 {
		action = parts[2]
	}
	if r.Method == "GET" {
		if e.Status == "draft" && !manager {
			contestError(w, 404, "not_found", fmt.Errorf("活动尚未发布"))
			return
		}
		if action == "members" {
			w.Header().Set("Cache-Control", "private, no-store")
			if !manager {
				contestError(w, 403, "forbidden", fmt.Errorf("没有管理权限"))
				return
			}
			report, reportErr := s.contestMembers(r.Context(), e)
			if reportErr != nil {
				contestError(w, 500, "storage_error", fmt.Errorf("成员详情加载失败"))
				return
			}
			contestOK(w, report)
			return
		}
		if action == "manage" {
			if !manager {
				contestError(w, 403, "forbidden", fmt.Errorf("没有管理权限"))
				return
			}
			contestOK(w, contestManageView(e))
			return
		}
		if action == "operations" || action == "codes" {
			if !manager {
				contestError(w, 403, "forbidden", fmt.Errorf("没有管理权限"))
				return
			}
			query := "SELECT id,action,reason,created_at,actor,version FROM contest_operations WHERE event_id=? ORDER BY created_at DESC,id LIMIT 500"
			if action == "codes" {
				query = "SELECT id,bound_actor,expires_at,revoked FROM contest_codes WHERE event_id=? ORDER BY id LIMIT 1000"
			}
			rows, err := s.db.QueryContext(r.Context(), query, e.ID)
			if err != nil {
				contestError(w, 500, "storage_error", err)
				return
			}
			defer rows.Close()
			out := []map[string]any{}
			for rows.Next() {
				if action == "codes" {
					var id, bound string
					var expires int64
					var revoked int
					if err := rows.Scan(&id, &bound, &expires, &revoked); err != nil {
						contestError(w, 500, "storage_error", err)
						return
					}
					out = append(out, map[string]any{"id": id, "bound": bound != "", "expires_at": expires, "revoked": revoked != 0})
				} else {
					var id, action, reason, actor string
					var at int64
					var version int
					if err := rows.Scan(&id, &action, &reason, &at, &actor, &version); err != nil {
						contestError(w, 500, "storage_error", err)
						return
					}
					out = append(out, map[string]any{"id": id, "action": action, "reason": reason, "at": at, "actor": actor, "version": version})
				}
			}
			contestOK(w, out)
			return
		}
		if action == "preview" {
			if !manager {
				contestError(w, 403, "forbidden", fmt.Errorf("没有管理权限"))
				return
			}
			now := time.Now().Unix()
			p, err := e.Preview(now)
			p.Version = e.Version
			if err != nil {
				contestError(w, 409, "not_ready", err)
				return
			}
			contestOK(w, p)
			return
		}
		if action != "" {
			contestError(w, 404, "not_found", fmt.Errorf("接口不存在"))
			return
		}
		actor := ""
		if token := s.contestBrowser(r); token != "" {
			actor = "browser:" + contestHash(token)
		}
		if e.Rules.Identity == "account" {
			if id, role := s.optionalSessionUser(r); id != nil && role != "" {
				actor = fmt.Sprintf("user:%d", *id)
			}
		}
		if e.Rules.Identity == "code" {
			var id string
			if s.db.QueryRowContext(r.Context(), "SELECT id FROM contest_codes WHERE event_id=? AND bound_actor=? AND revoked=0 AND expires_at>?", e.ID, actor, time.Now().Unix()).Scan(&id) == nil {
				actor = "code:" + id
			} else {
				actor = ""
			}
		}
		view := contestPublic(e, actor)
		var participantCount int
		if actor != "" {
			_ = s.db.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM contest_participants WHERE event_id=? AND actor=?", e.ID, actor).Scan(&participantCount)
		}
		view["participating"] = participantCount > 0
		view["can_withdraw"] = (e.Type == "twelve" || e.Rules.Module == "bracket")
		if (e.Type == "twelve" || e.Rules.Module == "bracket") && actor != "" {
			mine := []string{}
			for _, entry := range e.Entries {
				if entry.HasNominator(actor) && entry.Status == "active" {
					mine = append(mine, entry.ID)
				}
			}
			view["my_nominations"] = mine
		}
		contestOK(w, view)
		return
	}
	now := time.Now().Unix()
	if action == "participation" {
		if !allowRateKey("contest-identity:"+s.contestRateIdentity(r), 60, time.Minute) {
			contestError(w, 429, "rate_limited", fmt.Errorf("请求较多，请稍后重试"))
			return
		}
		if e.Status != "active" {
			contestError(w, 409, "not_open", fmt.Errorf("活动未开放"))
			return
		}
		actor, err := s.contestIdentity(w, r, e, in.Code)
		if err != nil {
			contestError(w, 403, "identity_required", err)
			return
		}
		contestOK(w, map[string]any{"ready": actor != ""})
		return
	}
	if action == "nominations" || action == "withdraw" || action == "ballot" {
		actor, err := s.contestIdentity(w, r, e, "")
		if err != nil {
			contestError(w, 403, "identity_required", err)
			return
		}
		if action == "ballot" {
			if st := e.Stage(in.Stage); st != nil {
				if st.Kind == "qualify" && st.Rules.Module != "" {
					if err := splitPoolVote(st, &in); err != nil {
						contestError(w, 409, "submission_rejected", err)
						return
					}
				}
				for _, u := range st.Units {
					if u.ID != in.Unit && in.pools == nil {
						continue
					}
					heads := append([]contest.Ballot{}, u.History...)
					if b, ok := u.Ballots[actor]; ok {
						heads = append(heads, b)
					}
					for _, b := range heads {
						if b.Actor == actor && b.Key == in.Key {
							expected := in.Values
							if in.pools != nil {
								expected = in.pools[u.ID]
							}
							if !maps.Equal(b.Values, expected) {
								contestError(w, 409, "idempotency_conflict", fmt.Errorf("幂等键内容不同"))
								return
							}
							if in.pools != nil {
								in.replays++
								break
							}
							contestOK(w, contestPublic(e, actor))
							return
						}
					}
				}
			}
		}
		if in.replays > 0 {
			if in.replays != len(in.pools) {
				contestError(w, 409, "idempotency_conflict", fmt.Errorf("分组选票不一致"))
				return
			}
			contestOK(w, contestPublic(e, actor))
			return
		}
		limit := 60
		if action == "ballot" {
			limit = 120
		}
		if !allowRateKey("contest-submit:"+e.ID+actor, limit, time.Minute) {
			contestError(w, 429, "rate_limited", fmt.Errorf("提交较多，请稍后重试"))
			return
		}
		if in.Version != e.Version {
			contestError(w, 409, "version_conflict", fmt.Errorf("活动已更新，请重新加载后提交"))
			return
		}
		if action == "withdraw" {
			err = e.WithdrawNomination(actor, in.Entry.ID, now)
		} else if action == "nominations" {
			if e.Type == "twelve" && strings.TrimSpace(in.Entry.ID) != "" {
				err = e.Nominate(actor, in.Entry, false, now)
			} else {
				err = s.contestValidateForEvent(r, e, &in.Entry)
				if err == nil {
					err = e.Nominate(actor, in.Entry, false, now)
				}
			}
		} else {
			if in.pools != nil && (e.Active() == nil || e.Current != in.Stage) {
				err = fmt.Errorf("海选已结束")
			} else if in.pools != nil {
				// The request owns this snapshot. Persist only once, after all groups pass.
				for _, u := range e.Active().Units {
					if err = e.Vote(in.Stage, u.ID, actor, in.Key, in.pools[u.ID], now); err != nil {
						break
					}
				}
			} else {
				err = e.Vote(in.Stage, in.Unit, actor, in.Key, in.Values, now)
			}
		}
		if err != nil {
			contestError(w, 409, "submission_rejected", err)
			return
		}
		if action == "ballot" {
			err = s.contestPersist(r.Context(), &e, in.Version, actor, in.Unit)
		} else {
			err = s.contestSave(r.Context(), &e, in.Version)
		}
		if err != nil {
			contestError(w, 409, "version_conflict", err)
			return
		}
		contestOK(w, contestPublic(e, actor))
		return
	}
	if !manager {
		contestError(w, 403, "forbidden", fmt.Errorf("没有管理权限"))
		return
	}
	if e.Version != in.Version {
		contestError(w, 409, "version_conflict", fmt.Errorf("活动已更新，请重新加载"))
		return
	}
	if action == "codes" {
		s.contestCodes(w, r, e, in)
		return
	}
	userID, _ := s.optionalSessionUser(r)
	public := false
	switch action {
	case "settings", "review":
		if (e.Rules.Module != "" && in.Rules.Module == "") || (e.Type == "moe" && in.Rules.Module != e.Rules.Module) {
			err = fmt.Errorf("请在独立工作台配置赛制")
			break
		}
		if !e.SettingsEditable() {
			err = fmt.Errorf("进入海选后规则已锁定")
			break
		}
		draft := e.Status == "draft"
		in.Rules.Reviewed = draft && action == "review" && in.Rules.Module != ""
		e.Title = in.Title
		e.Description = in.Description
		e.Rules = in.Rules
		if in.Template != nil {
			e.Template = in.Template.Normalized()
		}
		e.RoundSeconds = in.RoundSeconds
		e.NominationDeadline = in.Deadline
		if !draft {
			if stage := e.Active(); stage != nil && stage.Kind == "nomination" {
				stage.Deadline = e.NominationDeadline
				stage.Rules = e.Rules
			}
		}
		err = e.Validate()
	case "publish":
		if e.Rules.Module != "" && !e.Rules.Reviewed {
			err = fmt.Errorf("请先提交启动配置")
			break
		}
		err = e.Publish(now)
	case "open":
		st := e.Active()
		if st == nil || st.Status != "ready" || e.Status != "active" {
			err = fmt.Errorf("本轮不可开启")
		} else {
			st.Status = "open"
			st.Deadline = now + e.RoundSeconds
		}
	case "entries":
		if in.Entry.ID != "" {
			err = e.EditEntry(in.Entry)
		} else if len(in.IDs) > 0 {
			err = e.EditEntries(in.IDs, in.Merge)
		} else {
			err = s.contestValidateForEvent(r, e, &in.Entry)
			if len(in.Entry.Sources) == 0 {
				in.Entry.Image = ""
				in.Entry.ImageSmall = ""
				in.Entry.ImageLarge = ""
				err = nil
			}
			if err == nil {
				err = e.Nominate(fmt.Sprint(*userID), in.Entry, true, now)
			}
		}
	case "confirm":
		st := e.Active()
		if st == nil || e.Status != "active" || (in.Stage != "" && in.Stage != st.ID) {
			err = fmt.Errorf("请结算当前开放中的阶段")
			break
		}
		if len(in.Decisions) > 0 {
			if st.Kind != "runoff" || (st.Status != "open" && st.Status != "tie") {
				err = fmt.Errorf("仅平票加赛可进行裁定")
				break
			}
		} else if st.Status != "open" {
			err = fmt.Errorf("当前阶段不在开放状态")
			break
		}
		if strings.TrimSpace(in.Reason) == "" {
			if len(in.Decisions) > 0 {
				in.Reason = "平票裁定"
			} else {
				in.Reason = "手动截止并结算 · " + st.Name
			}
		}
		err = e.Confirm(now, in.Reason, in.Decisions)
		public = len(in.Decisions) > 0 || in.Early
	case "unstart":
		st := e.Active()
		if st == nil || st.ID != in.Stage || (st.Kind != "qualify" && !(st.Kind == "final" && st.Rules.Module == "tier")) || st.Status != "open" || e.Status != "active" || st.Rules.Module == "" {
			err = fmt.Errorf("仅开放中的海选或偏好排序可以退回")
			break
		}
		for _, u := range st.Units {
			if len(u.Ballots) > 0 || len(u.History) > 0 {
				err = fmt.Errorf("已有选票，无法退回分组")
				break
			}
		}
		if err == nil {
			st.Status = "ready"
			st.ID = contest.ID()
			for i := range st.Units {
				st.Units[i].ID = contest.ID()
			}
			e.Current = st.ID
			in.Reason = "退回待开启，重新核对分组"
			public = true
		}
	case "reorder":
		err = e.Reorder(in.IDs)
	case "pause", "resume":
		if action == "pause" && e.Status == "active" {
			e.Status = "paused"
		} else if action == "resume" && e.Status == "paused" {
			e.Status = "active"
		} else {
			err = fmt.Errorf("当前状态不可执行此操作")
		}
		public = true
	case "deadline":
		st := e.Active()
		if st == nil || e.Status == "completed" || in.Deadline <= 0 || (in.Stage != "" && in.Stage != st.ID) {
			err = fmt.Errorf("请为当前阶段选择有效的提醒时间")
			break
		}
		st.Deadline = in.Deadline
		if st.Kind == "nomination" {
			e.NominationDeadline = in.Deadline
		}
		public = true
	default:
		contestError(w, 404, "not_found", fmt.Errorf("接口不存在"))
		return
	}
	if err != nil {
		contestError(w, 409, "operation_rejected", err)
		return
	}
	if public && strings.TrimSpace(in.Reason) == "" {
		in.Reason = map[string]string{"pause": "暂停活动", "resume": "恢复活动", "deadline": "调整提醒时间", "confirm": "平票裁定"}[action]
	}
	e.Log(fmt.Sprint(*userID), action, in.Reason, public)
	if err = s.contestSave(r.Context(), &e, in.Version); err != nil {
		contestError(w, 409, "version_conflict", err)
		return
	}
	if action == "confirm" && e.Rules.Module != "" && e.Status == "active" {
		if st := e.Active(); st != nil && st.Status == "ready" {
			wanted := map[string]bool{}
			for _, u := range st.Units {
				for _, id := range u.Entries {
					wanted[id] = true
				}
			}
			for _, x := range e.Entries {
				if wanted[x.ID] {
					s.queueCover(x.ImageSmall)
					s.queueCover(x.Image)
				}
			}
		}
	}
	contestOK(w, contestManageView(e))
}
func (s *Server) contestList(w http.ResponseWriter, r *http.Request) {
	club, _ := strconv.ParseInt(r.URL.Query().Get("club_id"), 10, 64)
	country := r.URL.Query().Get("country")
	manage := r.URL.Query().Get("manage") == "1"
	if manage && !s.contestManager(r, club, country) {
		contestError(w, 403, "forbidden", fmt.Errorf("没有同好会管理权限"))
		return
	}
	q := "SELECT payload FROM contest_events WHERE 1=1"
	args := []any{}
	if club > 0 {
		q += " AND club_id=? AND country=?"
		args = append(args, club, country)
	}
	if !manage {
		q += " AND status<>'draft'"
	}
	if kind := r.URL.Query().Get("type"); kind != "" {
		q += " AND kind=?"
		args = append(args, kind)
	}
	pageMode := !manage && r.URL.Query().Has("page")
	const pageSize = 12
	if pageMode {
		page, err := strconv.Atoi(r.URL.Query().Get("page"))
		if err != nil || page < 1 || page > 1000000 {
			contestError(w, 400, "invalid_page", fmt.Errorf("页码无效"))
			return
		}
		if status := r.URL.Query().Get("status"); status != "" {
			q += " AND status=?"
			args = append(args, status)
		}
		if term := strings.TrimSpace(r.URL.Query().Get("q")); term != "" {
			title, clubName := "json_extract(payload,'$.title')", "json_extract(payload,'$.club_name')"
			if s.cfg.DBDriver == "mysql" {
				title = "JSON_UNQUOTE(" + title + ")"
				clubName = "JSON_UNQUOTE(" + clubName + ")"
			}
			q += " AND (instr(lower(" + title + "),?)>0 OR instr(lower(" + clubName + "),?)>0)"
			term = strings.ToLower(term)
			args = append(args, term, term)
		}
		q += " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, id DESC LIMIT ? OFFSET ?"
		args = append(args, pageSize+1, (page-1)*pageSize)
	} else {
		q += " ORDER BY id DESC LIMIT 100"
	}
	rows, err := s.db.QueryContext(r.Context(), q, args...)
	if err != nil {
		contestError(w, 503, "schema_unavailable", fmt.Errorf("赛事数据尚未准备"))
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var raw string
		var e contest.Event
		if rows.Scan(&raw) == nil && json.Unmarshal([]byte(raw), &e) == nil {
			row := map[string]any{"id": e.ID, "slug": e.Slug, "title": e.Title, "type": e.Type, "status": e.Status, "version": e.Version, "club_name": e.ClubName, "club_id": e.Club, "country": e.Country}
			if st := e.Active(); st != nil && e.Status == "active" {
				row["phase"] = st.Kind
				row["phase_status"] = st.Status
				if st.Status == "open" {
					row["deadline"] = st.Deadline
				}
			}
			out = append(out, row)
		}
	}
	if err := rows.Err(); err != nil {
		contestError(w, 500, "storage_error", err)
		return
	}
	if pageMode {
		more := len(out) > pageSize
		if more {
			out = out[:pageSize]
		}
		contestOK(w, map[string]any{"items": out, "more": more})
		return
	}
	contestOK(w, out)
}
func (s *Server) contestCodes(w http.ResponseWriter, r *http.Request, e contest.Event, in contestInput) {
	if e.Rules.Identity != "code" {
		contestError(w, 409, "invalid_mode", fmt.Errorf("活动未使用参与码"))
		return
	}
	userID, _ := s.optionalSessionUser(r)
	tx, err := s.db.BeginTx(r.Context(), nil)
	if err != nil {
		contestError(w, 500, "storage_error", err)
		return
	}
	defer tx.Rollback()
	codes := []map[string]string{}
	action := "codes_generate"
	reason := fmt.Sprintf("生成 %d 个参与码", in.Count)
	if in.Code != "" {
		action = "codes_revoke"
		reason = "撤销参与码"
		res, err := tx.ExecContext(r.Context(), "UPDATE contest_codes SET revoked=1 WHERE event_id=? AND id=?", e.ID, in.Code)
		if err != nil {
			contestError(w, 500, "storage_error", err)
			return
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			contestError(w, 404, "not_found", fmt.Errorf("参与码不存在"))
			return
		}
	} else {
		if in.Count < 1 || in.Count > 100 || in.Deadline <= time.Now().Unix() {
			contestError(w, 400, "invalid_count", fmt.Errorf("数量应为 1–100，且必须指定有效期"))
			return
		}
		for i := 0; i < in.Count; i++ {
			code, id := contest.ID()+contest.ID(), contest.ID()
			if _, err = tx.ExecContext(r.Context(), "INSERT INTO contest_codes(id,event_id,digest,bound_actor,expires_at,revoked) VALUES(?,?,?,'',?,0)", id, e.ID, contestHash(code), in.Deadline); err != nil {
				contestError(w, 500, "storage_error", err)
				return
			}
			codes = append(codes, map[string]string{"id": id, "code": code})
		}
	}
	if _, err = tx.ExecContext(r.Context(), "INSERT INTO contest_operations(id,event_id,actor,action,reason,created_at,public,version) VALUES(?,?,?,?,?,?,0,?)", contest.ID(), e.ID, fmt.Sprint(*userID), action, reason, time.Now().Unix(), e.Version); err != nil {
		contestError(w, 500, "storage_error", err)
		return
	}
	if err = tx.Commit(); err != nil {
		contestError(w, 500, "storage_error", err)
		return
	}
	if in.Code != "" {
		contestOK(w, map[string]any{"revoked": true})
	} else {
		contestOK(w, codes)
	}
}

// Validate against the upstream detail endpoint rather than trusting arbitrary
// participant-supplied titles, image URLs or source identifiers.
func (s *Server) contestValidateSource(r *http.Request, x *contest.Entry) error {
	if len(x.Sources) != 1 {
		return fmt.Errorf("请选择一个知识库来源")
	}
	source := x.Sources[0]
	item, err := s.contestCatalogEntry(r, source.Provider, source.ID)
	if err != nil {
		return err
	}
	*x = item.Entry
	return nil
}

func (s *Server) contestValidateForEvent(r *http.Request, e contest.Event, x *contest.Entry) error {
	if len(x.Sources) == 1 {
		p := x.Sources[0].Provider
		character := strings.HasSuffix(p, "character")
		if character != (e.Type == "moe") {
			return fmt.Errorf("来源类型与活动不一致")
		}
	}
	return s.contestValidateSource(r, x)
}
func contestSourceFailure(status int, err error) string {
	if status == http.StatusTooManyRequests {
		return "rate_limited"
	}
	var timeout interface{ Timeout() bool }
	if errors.Is(err, context.DeadlineExceeded) || errors.As(err, &timeout) && timeout.Timeout() {
		return "timeout"
	}
	var syntax *json.SyntaxError
	var shape *json.UnmarshalTypeError
	if errors.As(err, &syntax) || errors.As(err, &shape) || status == 200 && err != nil {
		return "parse_error"
	}
	return "upstream_error"
}

func (s *Server) contestPage(w http.ResponseWriter, r *http.Request) {
	if !s.contestEnabled() {
		http.NotFound(w, r)
		return
	}
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(parts) < 1 || len(parts) > 2 {
		http.NotFound(w, r)
		return
	}
	if _, err := url.PathUnescape(parts[len(parts)-1]); err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
	if file, ok := regularStaticFile(s.cfg.Root, "contests/index.html"); ok {
		copy := r.Clone(r.Context())
		copy.URL.Path = "/contests/"
		copy.Header.Del("If-Modified-Since")
		copy.Header.Del("If-None-Match")
		http.ServeFile(w, copy, file)
	} else {
		http.NotFound(w, r)
	}
}
