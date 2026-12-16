package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestContestListFiltersBeforeLimitAndHidesDraft(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	for i := 0; i < 102; i++ {
		kind, id, status := "twelve", fmt.Sprintf("z%03d", i), "active"
		if i == 0 {
			kind, id = "moe", "a-old-moe"
		}
		if i == 101 {
			kind, status = "moe", "draft"
		}
		e := contest.Event{ID: id, Slug: id, Club: 1, Country: "china", Type: kind, Title: "列表筛选", Status: status, Rules: contest.Defaults(kind), Entries: []contest.Entry{}, Stages: []contest.Stage{}}
		if err := s.contestSave(context.Background(), &e, 0); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string]int{"events?page=1": 12, "events?page=9": 5, "events?page=1&type=moe&q=列表": 1, "events?page=1&status=draft": 0} {
		res := contestTestRequest(s, "GET", path, nil, nil)
		var page struct {
			Data struct {
				Items []map[string]any
				More  bool
			}
		}
		if json.Unmarshal(res.Body.Bytes(), &page) != nil || res.Code != 200 || len(page.Data.Items) != want || page.Data.More != (want == 12) {
			t.Fatalf("%s: %s", path, res.Body.String())
		}
	}
	w := contestTestRequest(s, "GET", "events?type=moe", nil, nil)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var result struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Data) != 1 || result.Data[0]["id"] != "a-old-moe" {
		t.Fatalf("filter omitted older matching event or exposed draft: %s", w.Body.String())
	}
}

func contestTestRequest(s *Server, method, path string, body any, cookies []*http.Cookie) *httptest.ResponseRecorder {
	raw := ""
	if body != nil {
		b, _ := json.Marshal(body)
		raw = string(b)
	}
	r := httptest.NewRequest(method, "http://test/api/contests/v1/"+path, strings.NewReader(raw))
	r.Header.Set("Origin", "http://test")
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Contest-CSRF", strings.Repeat("a", 32))
	r.AddCookie(&http.Cookie{Name: "contest_csrf", Value: strings.Repeat("a", 32)})
	for _, c := range cookies {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}
func TestContestStorageAuthorizationAndCAS(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	rules := contest.Defaults("moe")
	rules.Count = 4
	body := map[string]any{"title": "测试活动", "club_id": 1, "country": "china", "type": "moe", "rules": rules, "round_seconds": 60, "deadline": time.Now().Unix() + 300}
	w := contestTestRequest(s, "POST", "events", body, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var out struct {
		Data contest.Event `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &out)
	e := out.Data
	if contestTestRequest(s, "GET", "events/"+e.ID, nil, nil).Code != 404 {
		t.Fatal("draft exposed")
	}
	if contestTestRequest(s, "POST", "events/"+e.ID+"/publish", map[string]any{"version": e.Version}, nil).Code != 403 {
		t.Fatal("guest managed event")
	}
	if contestTestRequest(s, "POST", "events/"+e.ID+"/publish", map[string]any{"version": 0}, []*http.Cookie{cookie}).Code != 409 {
		t.Fatal("stale update accepted")
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/publish", map[string]any{"version": e.Version}, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	loaded, err := s.contestLoad(context.Background(), e.ID)
	if err != nil || loaded.Version != 2 {
		t.Fatal(err)
	}
	old := loaded
	if err := s.contestSave(context.Background(), &loaded, 2); err != nil {
		t.Fatal(err)
	}
	if err := s.contestSave(context.Background(), &old, 2); err == nil {
		t.Fatal("CAS lost update")
	}
	pub := contestTestRequest(s, "GET", "events/"+e.ID, nil, nil)
	if pub.Code != 200 || strings.Contains(pub.Body.String(), "nominator") || strings.Contains(pub.Body.String(), "ballots") {
		t.Fatal("private fields exposed", pub.Body.String())
	}
	t.Setenv("VNFEST_CONTESTS_ENABLED", "false")
	if contestTestRequest(s, "GET", "events", nil, nil).Code != 404 {
		t.Fatal("feature flag ignored")
	}
}
func TestContestCodesAndIdentity(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Rules: contest.Defaults("moe"), Status: "active"}
	e.Rules.Identity = "code"
	plain := contest.ID()
	_, err := s.db.Exec("INSERT INTO contest_codes(id,event_id,digest,bound_actor,expires_at,revoked) VALUES(?,?,?,'',?,0)", "test-code", e.ID, contestHash(plain), time.Now().Unix()+300)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "http://test/api/contests/v1/events", nil)
	r.AddCookie(&http.Cookie{Name: "contest_browser", Value: s.contestSign(strings.Repeat("b", 64))})
	actor, err := s.contestIdentity(httptest.NewRecorder(), r, e, plain)
	if err != nil || actor != "code:test-code" {
		t.Fatal(actor, err)
	}
	other := httptest.NewRequest("POST", "http://test/api/contests/v1/events", nil)
	other.AddCookie(&http.Cookie{Name: "contest_browser", Value: s.contestSign(strings.Repeat("c", 64))})
	if _, err = s.contestIdentity(httptest.NewRecorder(), other, e, plain); err == nil {
		t.Fatal("code reused on other browser")
	}
	s.db.Exec("UPDATE contest_codes SET revoked=1")
	if _, err = s.contestIdentity(httptest.NewRecorder(), r, e, ""); err == nil {
		t.Fatal("revoked code accepted")
	}
}
func TestContestPublicDoesNotLeakLiveVotes(t *testing.T) {
	e := contest.Event{Current: "stage", Rules: contest.Defaults("moe"), Stages: []contest.Stage{{ID: "stage", Status: "open", Deadline: time.Now().Unix() + 3600, Units: []contest.Unit{{ID: "unit", Entries: []string{"x"}, Ballots: map[string]contest.Ballot{"private": {Actor: "private", Key: "private-key", Values: map[string]int{"x": 1}}}}}}}}
	b, _ := json.Marshal(contestPublic(e, ""))
	if strings.Contains(string(b), "private") || strings.Contains(string(b), "tally") {
		t.Fatal("leaked live vote", string(b))
	}
	e.Rules.Visibility = "realtime"
	b, _ = json.Marshal(contestPublic(e, ""))
	if !strings.Contains(string(b), "tally") {
		t.Fatal("missing realtime tally")
	}
}

func TestContestCatalogSourceShapesAndPartialFailure(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	vndbFail := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v0/search/characters":
			w.Write([]byte(`{"data":[{"id":42,"name":"角色","images":{"medium":"http://lain.bgm.tv/pic/crt/m/example.jpg"}}]}`))
		case "/v0/search/subjects":
			w.Write([]byte(`{"data":[{"id":43,"name":"作品","type":4,"images":{"medium":"https://lain.bgm.tv/pic/cover/m/example.jpg"}}],"total":1}`))
		case "/character":
			if vndbFail {
				w.WriteHeader(429)
				return
			}
			w.Write([]byte(`{"results":[{"id":"c9","name":"VNDB角色","image":{"url":"https://t.vndb.org/ch/9.jpg"}}]}`))
		case "/vn":
			w.Write([]byte(`{"results":[{"id":"v10","title":"VNDB作品","image":{"url":"https://t.vndb.org/cv/10.jpg"}}]}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL
	s.cfg.VNDBAPIURL = upstream.URL
	for _, kind := range []string{"character", "work"} {
		res := contestTestRequest(s, "GET", "catalog/search?type="+kind+"&keyword=test", nil, nil)
		if res.Code != 200 {
			t.Fatal(res.Body.String())
		}
		var d struct {
			Data struct {
				Items   []contest.Entry   `json:"items"`
				Sources map[string]string `json:"sources"`
			} `json:"data"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		if len(d.Data.Items) != 2 || d.Data.Items[0].Sources[0].ID == "" || d.Data.Items[1].Sources[0].ID == "" {
			t.Fatal("source ID normalization", res.Body.String())
		}
		for _, x := range d.Data.Items {
			if !strings.HasPrefix(x.Image, "/api/image_proxy.php?") {
				t.Fatal("unproxied image", x.Image)
			}
		}
	}
	vndbFail = true
	res := contestTestRequest(s, "GET", "catalog/search?type=character&keyword=partial", nil, nil)
	if !strings.Contains(res.Body.String(), "rate_limited") || !strings.Contains(res.Body.String(), "角色") {
		t.Fatal("partial failure erased results", res.Body.String())
	}
	if contestImage("https://evil.invalid/pic.jpg") != "" {
		t.Fatal("untrusted image")
	}
}

func TestContestCodeGenerationAuditAndSignature(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Club: 1, Country: "china", Title: "参与码测试", Type: "moe", Status: "draft", Rules: contest.Defaults("moe"), RoundSeconds: 60}
	e.Rules.Identity = "code"
	if err := s.contestSave(context.Background(), &e, 0); err != nil {
		t.Fatal(err)
	}
	res := contestTestRequest(s, "POST", "events/"+e.ID+"/codes", map[string]any{"version": e.Version, "count": 2, "deadline": time.Now().Unix() + 300}, []*http.Cookie{cookie})
	if res.Code != 200 {
		t.Fatal(res.Body.String())
	}
	var doc struct {
		Data []map[string]string `json:"data"`
	}
	json.Unmarshal(res.Body.Bytes(), &doc)
	if len(doc.Data) != 2 {
		t.Fatal("missing codes")
	}
	plain := doc.Data[0]["code"]
	res = contestTestRequest(s, "GET", "events/"+e.ID+"/codes", nil, []*http.Cookie{cookie})
	if res.Code != 200 || strings.Contains(res.Body.String(), plain) || strings.Contains(res.Body.String(), "digest") {
		t.Fatal("code listing leaked secret")
	}
	res = contestTestRequest(s, "GET", "events/"+e.ID+"/operations", nil, []*http.Cookie{cookie})
	if !strings.Contains(res.Body.String(), "codes_generate") {
		t.Fatal("code issuance not audited", res.Body.String())
	}
	r := httptest.NewRequest("GET", "http://test", nil)
	r.AddCookie(&http.Cookie{Name: "contest_browser", Value: s.contestSign(strings.Repeat("d", 64))})
	if s.contestBrowser(r) == "" {
		t.Fatal("valid signature rejected")
	}
	r = httptest.NewRequest("GET", "http://test", nil)
	r.AddCookie(&http.Cookie{Name: "contest_browser", Value: strings.Repeat("d", 64) + "." + strings.Repeat("0", 64)})
	if s.contestBrowser(r) != "" {
		t.Fatal("forged signature accepted")
	}
}
func TestContestMemberReport(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	server := multiDeviceFixture(t, "manager")
	cookie := multiCookie(t, multiRequest(server, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	if _, err := server.db.Exec("INSERT INTO club_memberships(id,user_id,club_id,country,role,status) VALUES(1,1,1,'china','manager','active')"); err != nil {
		t.Fatal(err)
	}
	event := contest.Event{ID: contest.ID(), Slug: contest.ID(), Club: 1, Country: "china", Type: "twelve", Status: "active", Rules: contest.Rules{Identity: "account"},
		Entries: []contest.Entry{{ID: "one", Title: "shared", Status: "active", Nominators: []string{"user:1", "user:2"}}, {ID: "two", Title: "excluded", Status: "excluded", Nominator: "user:1"}},
		Stages: []contest.Stage{{ID: "stage", Units: []contest.Unit{{ID: "pool", Ballots: map[string]contest.Ballot{"user:1": {At: 123, Values: map[string]int{"secret": 1}}}}}}}}
	if err := server.contestSave(context.Background(), &event, 0); err != nil {
		t.Fatal(err)
	}
	path := "events/" + event.ID + "/members"
	if contestTestRequest(server, "GET", path, nil, nil).Code != 403 {
		t.Fatal("public member list")
	}
	response := contestTestRequest(server, "GET", path, nil, []*http.Cookie{cookie})
	body := response.Body.String()
	if response.Code != 200 || strings.Count(body, "shared") != 2 || strings.Contains(body, "excluded") || strings.Contains(body, "secret") || !strings.Contains(body, `"submitted":1`) || !strings.Contains(body, `"username":"reader"`) {
		t.Fatal(body)
	}
	if _, err := server.db.Exec("UPDATE club_memberships SET club_id=2 WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	if contestTestRequest(server, "GET", path, nil, []*http.Cookie{cookie}).Code != 403 {
		t.Fatal("other club accessed report")
	}
}

func TestContestConcurrentCASAndCrossClub(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "manager")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	s.db.Exec("INSERT INTO club_memberships(id,user_id,club_id,country,role,status) VALUES(1,1,1,'china','manager','active')")
	body := map[string]any{"club_id": 2, "country": "china", "type": "moe", "title": "越权", "rules": contest.Defaults("moe"), "round_seconds": 60}
	if res := contestTestRequest(s, "POST", "events", body, []*http.Cookie{cookie}); res.Code != 403 {
		t.Fatal("cross-club allowed")
	}
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Club: 1, Country: "china", Title: "并发", Type: "moe", Status: "draft", Rules: contest.Defaults("moe"), RoundSeconds: 60}
	if err := s.contestSave(context.Background(), &e, 0); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		copy := e
		wg.Add(1)
		go func() { defer wg.Done(); errs <- s.contestSave(context.Background(), &copy, 1) }()
	}
	wg.Wait()
	close(errs)
	ok := 0
	for err := range errs {
		if err == nil {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("CAS committed %d concurrent writers", ok)
	}
	r := httptest.NewRequest("POST", "http://test/api/contests/v1/events", strings.NewReader(`{}`))
	r.Header.Set("Origin", "https://other.invalid")
	r.AddCookie(cookie)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("cross origin write accepted")
	}
}

func TestContestManagementMemberCountSingleConnection(t *testing.T) {
	s := multiDeviceFixture(t, "super_admin")
	for _, col := range []string{"joined_at TEXT", "application_email_enabled INTEGER DEFAULT 1", "qq_account TEXT", "contact_account TEXT", "apply_role TEXT", "is_student INTEGER DEFAULT 0", "join_method TEXT", "external_club_name TEXT", "external_club_role TEXT", "apply_reason TEXT"} {
		if _, err := s.db.Exec("SELECT " + strings.Split(col, " ")[0] + " FROM club_memberships LIMIT 0"); err != nil {
			if _, err = s.db.Exec("ALTER TABLE club_memberships ADD COLUMN " + col); err != nil {
				t.Fatal(err)
			}
		}
	}
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	r := httptest.NewRequest("GET", "http://test/api/membership.php?action=members&club_id=1&country=china", nil).WithContext(ctx)
	r.AddCookie(cookie)
	w := httptest.NewRecorder()
	start := time.Now()
	s.ServeHTTP(w, r)
	if w.Code != 200 || time.Since(start) > 500*time.Millisecond {
		t.Fatalf("single-connection management blocked: %d %s", w.Code, w.Body.String())
	}
}

func TestContestCatalogCacheAndFailureStates(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	mode, calls := "empty", 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		if strings.HasPrefix(r.URL.Path, "/v0/") {
			w.Write([]byte(`{"data":[]}`))
			return
		}
		switch mode {
		case "parse":
			w.Write([]byte(`{`))
		case "shape":
			w.Write([]byte(`{"unexpected":[]}`))
		case "rate":
			w.WriteHeader(429)
		case "error":
			w.WriteHeader(503)
		default:
			w.Write([]byte(`{"results":[]}`))
		}
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL, s.cfg.VNDBAPIURL = upstream.URL, upstream.URL
	for _, tc := range []struct{ mode, want string }{{"empty", "empty"}, {"parse", "parse_error"}, {"shape", "parse_error"}, {"rate", "rate_limited"}, {"error", "upstream_error"}} {
		mode = tc.mode
		res := contestTestRequest(s, "GET", "catalog/search?type=character&keyword="+mode, nil, nil)
		var d struct {
			Data struct {
				Sources map[string]string `json:"sources"`
			} `json:"data"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		if d.Data.Sources["vndb"] != tc.want || d.Data.Sources["bangumi"] != "empty" {
			t.Fatal(res.Body.String())
		}
	}
	before := calls
	contestTestRequest(s, "GET", "catalog/search?type=character&keyword=empty", nil, nil)
	if calls != before {
		t.Fatal("successful empty response not cached")
	}
	if contestSourceFailure(0, context.DeadlineExceeded) != "timeout" {
		t.Fatal("timeout not distinguished")
	}
}

func TestContestEntryCacheAfterCanonicalRedirect(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	for _, name := range []string{"admin/contests/index.html", "admin/contests/moe.html", "admin/contests/twelve.html", "contests/index.html"} {
		file := filepath.Join(s.cfg.Root, name)
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("<html>contest current entry</html>"), 0644); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{"/admin/contests/", "/admin/contests/moe.html", "/admin/contests/twelve.html", "/contests/example/"} {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("If-Modified-Since", "Wed, 01 Jan 2031 00:00:00 GMT")
		r.Header.Set("If-None-Match", "*")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != 200 || !strings.Contains(w.Body.String(), "contest current entry") || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
	}
}

func TestContestPublicStageNavigationPreservesVisibility(t *testing.T) {
	e := contest.Event{ID: "event", Status: "active", Current: "runoff", Rules: contest.Defaults("moe"), Stages: []contest.Stage{
		{ID: "parent", Kind: "moe", Round: 2, Status: "tie", Units: []contest.Unit{{ID: "match", Ballots: map[string]contest.Ballot{"private-actor": {Values: map[string]int{"entry": 1}}}}}},
		{ID: "runoff", Kind: "runoff", Parent: "parent", Status: "open"},
		{ID: "unopened", Kind: "medals", Status: "ready"},
	}}
	view := contestPublic(e, "")
	stages := view["stages"].([]map[string]any)
	if len(stages) != 2 || stages[0]["round"] != 2 || stages[1]["parent"] != "parent" {
		t.Fatal("missing public navigation metadata", stages)
	}
	raw, _ := json.Marshal(view)
	for _, secret := range []string{"private-actor", "ballots", "tally", "unopened"} {
		if strings.Contains(string(raw), secret) {
			t.Fatalf("navigation exposed %s", secret)
		}
	}
}

func TestContestSettingsStayEditableDuringNomination(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	now := time.Now().Unix()
	rules := contest.Rules{
		Module: "tier", Pools: 2, Minimum: 9, Mode: "score", Identity: "account",
		Count: 48, MaxSelect: 12, NominationLimit: 12, Visibility: "round_end",
	}
	body := map[string]any{
		"title": "提名配置测试", "club_id": 1, "country": "china", "type": "twelve",
		"rules": rules, "round_seconds": 60, "deadline": now + 300,
	}
	w := contestTestRequest(s, "POST", "events", body, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var created struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	e := created.Data
	config := map[string]any{
		"version": e.Version, "title": e.Title, "description": "", "rules": rules,
		"round_seconds": 60, "deadline": e.NominationDeadline,
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/review", config, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	e = created.Data
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/publish", map[string]any{"version": e.Version}, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	e = created.Data

	updatedRules := rules
	updatedRules.Minimum = 8
	updatedRules.NominationLimit = 10
	newDeadline := e.NominationDeadline + 300
	update := map[string]any{
		"version": e.Version, "title": "提名中调整", "description": "已调整",
		"rules": updatedRules, "round_seconds": 120, "deadline": newDeadline,
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/settings", update, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var updated struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &updated); err != nil {
		t.Fatal(err)
	}
	e = updated.Data
	stage := e.Active()
	if e.Title != "提名中调整" || e.Rules.Minimum != 8 || e.Rules.NominationLimit != 10 ||
		e.Rules.Reviewed || stage == nil || stage.Kind != "nomination" ||
		stage.Deadline != newDeadline || stage.Rules.Minimum != 8 {
		t.Fatalf("active nomination settings were not applied consistently: %+v", e)
	}

	pastReminderUpdate := map[string]any{
		"version": e.Version, "title": e.Title, "description": e.Description,
		"rules": updatedRules, "round_seconds": e.RoundSeconds, "deadline": now - 60,
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/settings", pastReminderUpdate, []*http.Cookie{cookie})
	if w.Code != 200 {
		t.Fatalf("past reminder change rejected: %d %s", w.Code, w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), &updated); err != nil {
		t.Fatal(err)
	}
	e = updated.Data
	if e.Active() == nil || e.Active().Deadline != now-60 || e.NominationDeadline != now-60 {
		t.Fatalf("past reminder was not stored as advisory time: %+v", e.Active())
	}

	for i := 0; i < 48; i++ {
		e.Entries = append(e.Entries, contest.Entry{
			ID: fmt.Sprintf("nomination-%02d", i), Title: fmt.Sprintf("候选 %02d", i), Status: "active",
		})
	}
	if err := e.Confirm(e.Active().Deadline, "", nil); err != nil {
		t.Fatal(err)
	}
	if err := s.contestSave(context.Background(), &e, e.Version); err != nil {
		t.Fatal(err)
	}
	lockedUpdate := map[string]any{
		"version": e.Version, "title": "海选后修改", "description": e.Description,
		"rules": updatedRules, "round_seconds": e.RoundSeconds, "deadline": e.NominationDeadline,
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/settings", lockedUpdate, []*http.Cookie{cookie})
	if w.Code != 409 || !strings.Contains(w.Body.String(), "进入海选后规则已锁定") {
		t.Fatalf("post-nomination settings accepted: %d %s", w.Code, w.Body.String())
	}
}

func TestContestUnifiedPoolBallotAtomicAndIdempotent(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	rules := contest.Rules{Identity: "account", Module: "tier", Pools: 2, Minimum: 1, MaxSelect: 2, Count: 48, Mode: "score", Visibility: "round_end"}
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Title: "海选", Type: "twelve", Status: "active", Current: "q", Rules: rules, Club: 1, Country: "china", Stages: []contest.Stage{{ID: "q", Status: "open", Kind: "qualify", Deadline: time.Now().Unix() + 600, Rules: rules, Units: []contest.Unit{
		{ID: "a", Entries: []string{"1", "2"}, Ballots: map[string]contest.Ballot{}},
		{ID: "b", Entries: []string{"3", "4"}, Ballots: map[string]contest.Ballot{}},
	}}}}
	ctx := context.Background()
	if err := s.contestSave(ctx, &e, 0); err != nil {
		t.Fatal(err)
	}
	send := func(version int, key string, v map[string]int, code int) {
		t.Helper()
		w := contestTestRequest(s, "PUT", "events/"+e.ID+"/ballot", map[string]any{"version": version, "key": key, "stage_id": "q", "values": v}, []*http.Cookie{cookie})
		if w.Code != code {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	k := contest.ID()
	send(1, k, map[string]int{"1": 1}, 409)
	send(1, k, map[string]int{"1": 1, "3": 2}, 409)
	v := map[string]int{"1": 1, "3": 1}
	send(1, k, v, 200)
	send(1, k, v, 200)
	changed := map[string]int{"2": 1, "4": 1}
	send(2, k, changed, 409)
	send(2, contest.ID(), changed, 200)
	send(1, k, v, 200)
	got, err := s.contestLoad(ctx, e.ID)
	if err != nil || got.Version != 3 {
		t.Fatal(err, got.Version)
	}
	for _, u := range got.Active().Units {
		if len(u.History) != 1 || len(u.Ballots) != 1 {
			t.Fatal("partial or repeated write")
		}
		for _, b := range u.Ballots {
			if b.Values[u.Entries[1]] != 1 || b.Version != 2 {
				t.Fatal(b)
			}
		}
		var raw string
		if err = s.db.QueryRow("SELECT payload FROM contest_units WHERE event_id=? AND id=?", e.ID, u.ID).Scan(&raw); err != nil || !strings.Contains(raw, `"version":2`) {
			t.Fatal("unit projection", err)
		}
	}
	var n int
	if err = s.db.QueryRow("SELECT COUNT(*) FROM contest_ballots WHERE event_id=? AND version=2", e.ID).Scan(&n); err != nil || n != 2 {
		t.Fatal(err, n)
	}
}

func TestContestManualSettlementIgnoresReminderTime(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	now := time.Now().Unix()
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Title: "手动截止", Type: "twelve", Status: "draft", Club: 1, Country: "china", Rules: contest.Defaults("twelve"), NominationDeadline: now + 600, RoundSeconds: 600}
	for i := 0; i < e.Rules.Count; i++ {
		e.Entries = append(e.Entries, contest.Entry{ID: fmt.Sprint(i), Status: "active"})
	}
	if err := e.Publish(now); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := s.contestSave(ctx, &e, 0); err != nil {
		t.Fatal(err)
	}
	path := "events/" + e.ID + "/"
	request := func(method, action string, body any, code int) {
		t.Helper()
		w := contestTestRequest(s, method, path+action, body, []*http.Cookie{cookie})
		if w.Code != code {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	for _, op := range []string{"pause", "resume", "deadline"} {
		request("POST", op, map[string]any{"version": e.Version, "deadline": now + 900}, 200)
		e.Version++
	}
	request("GET", "preview?early=1", nil, 200)
	b := map[string]any{"version": e.Version, "stage_id": e.Current}
	b["stage_id"] = "wrong"
	request("POST", "confirm", b, 409)
	b["stage_id"] = e.Current
	check, err := s.contestLoad(ctx, e.ID)
	if err != nil || check.Active().Deadline != now+900 {
		t.Fatal("preview mutated deadline", err)
	}
	request("POST", "confirm", b, 200)
	request("POST", "confirm", b, 409)
	got, err := s.contestLoad(ctx, e.ID)
	if err != nil || got.Active().Kind != "qualify" || got.Active().Status != "ready" || got.Stage(e.Current).Deadline != now+900 {
		t.Fatal("manual settlement", err)
	}
	if last := got.Operations[len(got.Operations)-1]; last.Action != "confirm" || !strings.Contains(last.Reason, "手动截止并结算") {
		t.Fatalf("manual settlement was not recorded: %+v", last)
	}
	round := got.Active()
	round.Status = "open"
	round.Deadline = now - 1
	if err := s.contestSave(ctx, &got, got.Version); err != nil {
		t.Fatal(err)
	}
	u := round.Units[0]
	ballot := map[string]any{"version": got.Version, "key": contest.ID(), "stage_id": round.ID, "unit_id": u.ID, "values": map[string]int{u.Entries[0]: 1}}
	if res := contestTestRequest(s, "PUT", "events/"+got.ID+"/ballot", ballot, []*http.Cookie{cookie}); res.Code != 200 {
		t.Fatalf("vote after reminder rejected: %s", res.Body.String())
	}
	got, err = s.contestLoad(ctx, got.ID)
	if err != nil || len(got.Active().Units[0].Ballots) != 1 {
		t.Fatalf("past-reminder ballot was not stored: %v", err)
	}
	pub := contestTestRequest(s, "GET", "events/"+got.ID, nil, []*http.Cookie{cookie})
	if pub.Code != 200 || !strings.Contains(pub.Body.String(), `"status":"open"`) {
		t.Fatalf("public stage status changed after reminder: %s", pub.Body.String())
	}
	change := map[string]any{"version": got.Version, "deadline": now + 900, "stage_id": "wrong"}
	request("POST", "deadline", change, 409)
	change["stage_id"] = got.Current
	request("POST", "deadline", change, 200)
	extended, err := s.contestLoad(ctx, got.ID)
	if err != nil || extended.Active().Deadline != now+900 || len(extended.Active().Units[0].Ballots) != 1 {
		t.Fatal("extension did not preserve votes", err)
	}
}

func contestPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	for x := 0; x < 4; x++ {
		for y := 0; y < 4; y++ {
			img.Set(x, y, color.RGBA{R: 40, G: 110, B: 80, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func contestUploadRequest(s *Server, eventID string, cookie *http.Cookie, filename string, raw []byte) *httptest.ResponseRecorder {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, _ := writer.CreateFormFile("file", filename)
	_, _ = part.Write(raw)
	_ = writer.Close()
	target := "http://test/api/contests/v1/uploads"
	if eventID != "" {
		target += "?event_id=" + eventID
	}
	r := httptest.NewRequest(http.MethodPost, target, &body)
	r.Header.Set("Origin", "http://test")
	r.Header.Set("Content-Type", writer.FormDataContentType())
	r.Header.Set("X-Contest-CSRF", strings.Repeat("a", 32))
	r.AddCookie(&http.Cookie{Name: "contest_csrf", Value: strings.Repeat("a", 32)})
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func TestContestTemplateSettingsAndEventScopedUploads(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	var hash string
	if err := s.db.QueryRow("SELECT password_hash FROM users WHERE id=1").Scan(&hash); err != nil {
		t.Fatal(err)
	}
	for i, clubID := range []int64{1, 2} {
		userID := int64(i + 2)
		username := fmt.Sprintf("school%d", i+1)
		if _, err := s.db.Exec("INSERT INTO users(id,username,role,status,email,password_hash) VALUES(?,?,'manager','active',?,?)", userID, username, username+"@example.invalid", hash); err != nil {
			t.Fatal(err)
		}
		if _, err := s.db.Exec("INSERT INTO club_memberships(id,user_id,club_id,country,role,status) VALUES(?,?,?,'china','manager','active')", i+1, userID, clubID); err != nil {
			t.Fatal(err)
		}
	}
	login := func(username string) *http.Cookie {
		t.Helper()
		res := multiRequest(s, "login_local", fmt.Sprintf(`{"username":%q,"password":"multi-device-password"}`, username), nil)
		return multiCookie(t, res)
	}
	club1, club2 := login("school1"), login("school2")
	clubsDoc := map[string]any{"data": []any{
		map[string]any{"id": 1, "name": "盐城工学院视觉小说同好会", "logo_url": "data/club_avatars/1.png?t=1"},
		map[string]any{"id": 2, "name": "海滨大学视觉小说同好会", "logo_url": ""},
	}}
	if err := s.files.WriteJSONAtomic(context.Background(), "clubs.json", clubsDoc); err != nil {
		t.Fatal(err)
	}
	now := time.Now().Unix()
	rules := contest.Defaults("twelve")
	rules.Count = 48
	createEvent := func(title string, club int64, cookie *http.Cookie) contest.Event {
		t.Helper()
		w := contestTestRequest(s, "POST", "events", map[string]any{
			"title": title, "club_id": club, "country": "china", "type": "twelve",
			"rules": rules, "round_seconds": 600, "deadline": now + 3600,
		}, []*http.Cookie{cookie})
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var out struct {
			Data contest.Event `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if out.Data.Template.Preset != "neutral" {
			t.Fatalf("new event did not start with neutral template: %+v", out.Data.Template)
		}
		return out.Data
	}
	e1 := createEvent("年度作品评选", 1, club1)
	e2 := createEvent("滨海作品评选", 2, club2)
	if e1.ClubLogo != "/data/club_avatars/1.png?t=1" {
		t.Fatalf("event did not capture host club logo: %q", e1.ClubLogo)
	}
	if e2.ClubLogo != "" {
		t.Fatalf("empty host club logo was invented: %q", e2.ClubLogo)
	}
	if view := contestPublic(e1, ""); view["club_logo"] != "/data/club_avatars/1.png?t=1" {
		t.Fatalf("public event did not expose host club logo: %#v", view["club_logo"])
	}
	if view := contestManageView(e1); view.ClubLogo != "/data/club_avatars/1.png?t=1" {
		t.Fatalf("managed event did not expose host club logo: %q", view.ClubLogo)
	}
	clubsDoc["data"] = []any{
		map[string]any{"id": 1, "name": "盐城工学院视觉小说同好会", "logo_url": "data/club_avatars/1.png?t=2"},
		map[string]any{"id": 2, "name": "海滨大学视觉小说同好会", "logo_url": ""},
	}
	if err := s.files.WriteJSONAtomic(context.Background(), "clubs.json", clubsDoc); err != nil {
		t.Fatal(err)
	}
	if refreshed, err := s.contestLoad(context.Background(), e1.ID); err != nil || refreshed.ClubLogo != "/data/club_avatars/1.png?t=2" {
		t.Fatalf("host club logo did not refresh on load: %+v %v", refreshed.ClubLogo, err)
	}
	if got := normalizeContestClubLogo("javascript:alert(1)"); got != "" {
		t.Fatalf("unsafe club logo was accepted: %q", got)
	}

	if res := contestUploadRequest(s, e1.ID, club2, "wrong-club.png", contestPNG(t)); res.Code != 403 {
		t.Fatalf("other club manager uploaded to event: %d %s", res.Code, res.Body.String())
	}
	if res := contestUploadRequest(s, e1.ID, nil, "guest.png", contestPNG(t)); res.Code != 403 {
		t.Fatalf("guest uploaded to event: %d %s", res.Code, res.Body.String())
	}
	upload := func(eventID string, cookie *http.Cookie, filename string, raw []byte) (int, string) {
		t.Helper()
		res := contestUploadRequest(s, eventID, cookie, filename, raw)
		var out struct {
			Data struct {
				URL string `json:"url"`
			} `json:"data"`
		}
		_ = json.Unmarshal(res.Body.Bytes(), &out)
		return res.Code, out.Data.URL
	}
	pngBytes := contestPNG(t)
	if code, _ := upload(e1.ID, club1, "not-a-webp.webp", []byte("RIFFxxxxWEBPnot-an-image")); code != 422 {
		t.Fatalf("corrupt WebP accepted: %d", code)
	}
	code, ownURL := upload(e1.ID, club1, "hero.png", pngBytes)
	if code != 200 || !strings.HasPrefix(ownURL, "/uploads/contests/"+e1.ID+"/") {
		t.Fatalf("own event upload failed: %d %q", code, ownURL)
	}
	code, otherURL := upload(e2.ID, club2, "other.png", pngBytes)
	if code != 200 || !strings.HasPrefix(otherURL, "/uploads/contests/"+e2.ID+"/") {
		t.Fatalf("second event upload failed: %d %q", code, otherURL)
	}
	served := httptest.NewRequest(http.MethodGet, "http://test"+ownURL, nil)
	servedRes := httptest.NewRecorder()
	s.ServeHTTP(servedRes, served)
	if servedRes.Code != 200 || !bytes.Equal(servedRes.Body.Bytes(), pngBytes) {
		t.Fatalf("uploaded template asset not served: %d %d", servedRes.Code, servedRes.Body.Len())
	}

	settings := map[string]any{
		"version": e1.Version, "title": e1.Title, "description": e1.Description,
		"rules": rules, "deadline": e1.NominationDeadline, "round_seconds": e1.RoundSeconds,
		"template": map[string]any{"preset": "custom", "export_title": "年度作品评选", "emblem": otherURL},
	}
	res := contestTestRequest(s, "POST", "events/"+e1.ID+"/settings", settings, []*http.Cookie{club1})
	if res.Code != 409 || !strings.Contains(res.Body.String(), "模板图片地址无效") {
		t.Fatalf("cross-event template path accepted: %d %s", res.Code, res.Body.String())
	}

	chineseTitle := strings.Repeat("活", 120)
	settings["template"] = map[string]any{
		"preset": "custom", "export_title": chineseTitle, "export_subtitle": "同好会作品评选",
		"export_footer": "年度作品评选 · 提名阶段", "accent": "#1f6f50",
		"emblem": ownURL, "chibi": ownURL, "hero_images": []string{ownURL},
		"stage_art": map[string]string{"nomination": ownURL},
	}
	res = contestTestRequest(s, "POST", "events/"+e1.ID+"/settings", settings, []*http.Cookie{club1})
	if res.Code != 200 {
		t.Fatalf("valid template settings rejected: %d %s", res.Code, res.Body.String())
	}
	var saved struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	e1 = saved.Data
	if e1.Template.Preset != "custom" || e1.Template.ExportTitle != chineseTitle || e1.Template.Emblem != ownURL ||
		e1.Template.Accent != "#1f6f50" || len(e1.Template.HeroImages) != 1 {
		t.Fatalf("custom template was not persisted: %+v", e1.Template)
	}

	withoutTemplate := map[string]any{
		"version": e1.Version, "title": "年度作品评选（更新）", "description": e1.Description,
		"rules": rules, "deadline": e1.NominationDeadline, "round_seconds": e1.RoundSeconds,
	}
	res = contestTestRequest(s, "POST", "events/"+e1.ID+"/settings", withoutTemplate, []*http.Cookie{club1})
	if res.Code != 200 || !strings.Contains(res.Body.String(), `"template":{"preset":"custom"`) {
		t.Fatalf("settings without template cleared existing configuration: %d %s", res.Code, res.Body.String())
	}
	if err := json.Unmarshal(res.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	e1 = saved.Data

	for _, pair := range []struct {
		event  contest.Event
		cookie *http.Cookie
	}{{e1, club1}, {e2, club2}} {
		pub := contestTestRequest(s, "POST", "events/"+pair.event.ID+"/publish", map[string]any{"version": pair.event.Version}, []*http.Cookie{pair.cookie})
		if pub.Code != 200 {
			t.Fatalf("publish failed: %d %s", pub.Code, pub.Body.String())
		}
		public := contestTestRequest(s, "GET", "events/"+pair.event.ID, nil, nil)
		if public.Code != 200 {
			t.Fatalf("public event read failed: %d %s", public.Code, public.Body.String())
		}
		var publicOut struct {
			Data struct {
				Template contest.Template `json:"template"`
			} `json:"data"`
		}
		if err := json.Unmarshal(public.Body.Bytes(), &publicOut); err != nil {
			t.Fatal(err)
		}
		tpl := publicOut.Data.Template
		if pair.event.ID == e1.ID {
			if tpl.Preset != "custom" || tpl.Emblem != ownURL || tpl.ExportTitle != chineseTitle {
				t.Fatalf("public event lost custom template: %+v", tpl)
			}
		} else if tpl.Preset != "neutral" || tpl.Emblem != "" || tpl.ExportTitle != "" {
			t.Fatalf("other club event inherited configured template: %+v", tpl)
		}
	}
}
