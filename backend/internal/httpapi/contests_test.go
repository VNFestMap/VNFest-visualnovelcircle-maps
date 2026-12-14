package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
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
