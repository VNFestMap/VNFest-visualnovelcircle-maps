package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/VNFestMap/galgame-community-map/backend/internal/config"
	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/filestore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sessionstore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sqlstore"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// The MySQL fixture refuses arbitrary hosts/databases and never reads dotenv.
func scaleServer(t *testing.T, driver string) *Server {
	t.Helper()
	if driver == "sqlite" {
		s := multiDeviceFixture(t, "super_admin")
		_, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,action TEXT,target_type TEXT,target_id INTEGER,details TEXT,ip_address TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)`)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	if os.Getenv("CONTEST_SCALE_MYSQL") != "1" {
		t.Skip("explicit isolated MySQL fixture not enabled")
	}
	root := t.TempDir()
	cfg := config.Config{Root: root, DataDir: root, UploadDir: root, SiteURL: "http://test", DBDriver: "mysql", DBHost: "127.0.0.1", DBPort: 13326, DBName: "vnfest_capacity", DBUser: "root", DBPassword: "contest-capacity-local-only", SessionSecret: "isolated-scale-test-secret", SessionLifetime: 3600}
	db, err := sqlstore.Open(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	// Only the existing contest migration is required for anonymous domain tests.
	tx, err := db.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = sqlstore.ContestMigration(db).Apply(context.Background(), tx); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS audit_logs(id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NULL,action VARCHAR(80),target_type VARCHAR(80),target_id BIGINT NULL,details LONGTEXT,ip_address VARCHAR(80),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`)
	if err != nil {
		t.Fatal(err)
	}
	s, err := New(cfg, db, filestore.New(root, root), &sessionstore.Manager{Store: sessionstore.New(db), CookieName: "PHPSESSID", Lifetime: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	return s
}
func scaleEvent(t *testing.T, s *Server, n int) contest.Event {
	t.Helper()
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Title: "规模测试隔离数据", Type: "moe", Club: 1, Country: "china", Status: "active", Rules: contest.Defaults("moe"), RoundSeconds: 86400, Entries: []contest.Entry{}, Stages: []contest.Stage{}}
	e.Rules.Count = 48
	ids := []string{}
	for i := 0; i < n; i++ {
		id := contest.ID()
		ids = append(ids, id)
		e.Entries = append(e.Entries, contest.Entry{ID: id, Title: fmt.Sprintf("角色 %04d", i), Status: "active", Sources: []contest.Source{}})
	}
	st := contest.Stage{ID: contest.ID(), Kind: "qualify", Name: "海选", Status: "open", Deadline: time.Now().Unix() + 7200, Rules: e.Rules, Units: []contest.Unit{{ID: contest.ID(), Name: "海选", Entries: ids, Take: 48, Ballots: map[string]contest.Ballot{}}}}
	e.Current = st.ID
	e.Stages = append(e.Stages, st)
	if err := s.contestSave(context.Background(), &e, 0); err != nil {
		t.Fatal(err)
	}
	return e
}
func scaleCookie(s *Server) *http.Cookie {
	return &http.Cookie{Name: "contest_browser", Value: s.contestSign(contest.ID() + contest.ID())}
}
func TestContestSameNetworkParticipants(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := scaleServer(t, "sqlite")
	e := scaleEvent(t, s, 150)
	counts := map[int]int{}
	for i := 0; i < 200; i++ {
		w := contestTestRequest(s, "POST", "events/"+e.ID+"/participation", map[string]any{}, []*http.Cookie{scaleCookie(s)})
		counts[w.Code]++
	}
	if counts[200] != 200 {
		t.Fatalf("200 distinct browsers behind the same network: %v", counts)
	}
}

func TestContestSameNetworkCatalogBrowsers(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := scaleServer(t, "sqlite")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"data":[],"total":0}`)
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL
	for i := 0; i < 200; i++ {
		w := contestTestRequest(s, "GET", "catalog/search?type=character&provider=bangumi&keyword=scale", nil, []*http.Cookie{scaleCookie(s)})
		if w.Code != 200 {
			t.Fatalf("same network browser %d: %d %s", i, w.Code, w.Body.String())
		}
	}
	w := contestTestRequest(s, "GET", "bootstrap", nil, nil)
	found := false
	for _, c := range w.Result().Cookies() {
		if c.Name == "contest_browser" {
			found = true
			if !c.HttpOnly || c.Path != "/api/contests/" || len(c.Value) != 129 {
				t.Fatal("invalid visitor cookie")
			}
		}
	}
	if !found {
		t.Fatal("bootstrap did not initialize browser identity")
	}
}
func TestContestLargeStorageCompatibility(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	for _, driver := range []string{"sqlite", "mysql"} {
		t.Run(driver, func(t *testing.T) {
			s := scaleServer(t, driver)
			for _, n := range []int{150, 300, 1000} {
				e := scaleEvent(t, s, n)
				loaded, err := s.contestLoad(context.Background(), e.ID)
				if err != nil || len(loaded.Entries) != n {
					t.Fatal(n, err)
				}
				w := contestTestRequest(s, "GET", "events/"+e.ID, nil, nil)
				if w.Code != 200 {
					t.Fatal(w.Body.String())
				}
				var result struct {
					Data contest.Event `json:"data"`
				}
				if err = json.Unmarshal(w.Body.Bytes(), &result); err != nil || len(result.Data.Entries) != n {
					t.Fatal(n, err)
				}
				t.Logf("%s: %d entries, response=%d bytes", driver, n, w.Body.Len())
			}
		})
	}
}

func TestContest128EntrantBrowserCanVoteEveryMatch(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := scaleServer(t, "sqlite")
	e := scaleEvent(t, s, 150)
	st := &e.Stages[0]
	st.Kind = "moe"
	st.Units = nil
	e.Rules.Count = 128
	for i := 0; i < 64; i++ {
		st.Units = append(st.Units, contest.Unit{ID: contest.ID(), Entries: []string{e.Entries[2*i].ID, e.Entries[2*i+1].ID}, Take: 1, Ballots: map[string]contest.Ballot{}})
	}
	if err := s.contestSave(context.Background(), &e, e.Version); err != nil {
		t.Fatal(err)
	}
	cookie := scaleCookie(s)
	version := e.Version
	for _, u := range st.Units {
		body := map[string]any{"version": version, "stage_id": st.ID, "unit_id": u.ID, "key": contest.ID(), "values": map[string]int{u.Entries[0]: 1}}
		for attempt := 0; attempt < 2; attempt++ {
			w := contestTestRequest(s, "PUT", "events/"+e.ID+"/ballot", body, []*http.Cookie{cookie})
			if w.Code != 200 {
				t.Fatalf("64 matches and retries: %d %s", w.Code, w.Body.String())
			}
			var out struct {
				Data struct {
					Version int `json:"version"`
				} `json:"data"`
			}
			_ = json.Unmarshal(w.Body.Bytes(), &out)
			version = out.Data.Version
		}
	}
	loaded, err := s.contestLoad(context.Background(), e.ID)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Version != e.Version+64 {
		t.Fatal("retry created extra versions")
	}
	for _, u := range loaded.Active().Units {
		if len(u.Ballots) != 1 || len(u.History) != 0 {
			t.Fatal("duplicate or missing ballot")
		}
	}
}

func TestContest150SourceNominationsOverHTTP(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	for _, kind := range []string{"moe", "twelve"} {
		t.Run(kind, func(t *testing.T) {
			s := scaleServer(t, "sqlite")
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				parts := strings.Split(r.URL.Path, "/")
				id := parts[len(parts)-1]
				w.Header().Set("Content-Type", "application/json")
				fmt.Fprintf(w, `{"id":%s,"name":"候选 %s","type":4,"images":{}}`, id, id)
			}))
			defer upstream.Close()
			s.cfg.BangumiAPIURL = upstream.URL
			e := scaleEvent(t, s, 150)
			e.Type = kind
			e.Entries = nil
			e.Stages[0].Kind = "nomination"
			e.Stages[0].Units = nil
			if err := s.contestSave(context.Background(), &e, e.Version); err != nil {
				t.Fatal(err)
			}
			provider := "bangumi_character"
			if kind == "twelve" {
				provider = "bangumi_subject"
			}
			cookies := make([]*http.Cookie, 30)
			for i := range cookies {
				cookies[i] = scaleCookie(s)
			}
			for i := 0; i < 150; i++ {
				body := map[string]any{"version": e.Version, "entry": contest.Entry{Sources: []contest.Source{{Provider: provider, ID: fmt.Sprint(i + 1)}}}}
				w := contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", body, []*http.Cookie{cookies[i/5]})
				if w.Code != 200 {
					t.Fatal(w.Body.String())
				}
				var out struct {
					Data contest.Event `json:"data"`
				}
				_ = json.Unmarshal(w.Body.Bytes(), &out)
				e.Version = out.Data.Version
			}
			loaded, err := s.contestLoad(context.Background(), e.ID)
			if err != nil || len(loaded.Entries) != 150 {
				t.Fatal(err, len(loaded.Entries))
			}
			body := map[string]any{"version": e.Version, "entry": contest.Entry{Sources: []contest.Source{{Provider: provider, ID: "151"}}}}
			w := contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", body, []*http.Cookie{cookies[0]})
			if w.Code != 409 {
				t.Fatal("per-identity nomination limit", w.Code)
			}
			body["entry"] = contest.Entry{Sources: []contest.Source{{Provider: provider, ID: "1"}}}
			w = contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", body, []*http.Cookie{scaleCookie(s)})
			if kind == "moe" && w.Code != 409 {
				t.Fatal("duplicate source accepted for moe", w.Code)
			}
			if kind == "twelve" {
				if w.Code != 200 {
					t.Fatalf("shared nomination rejected: %d %s", w.Code, w.Body.String())
				}
				if strings.Contains(w.Body.String(), `"nominator"`) || strings.Contains(w.Body.String(), `"nominators"`) || strings.Contains(w.Body.String(), `"nomination_count"`) {
					t.Fatalf("public nomination response leaked nominators: %s", w.Body.String())
				}
			}
			t.Logf("%s: 150 source-verified nominations, 30 identities, cap and duplicate guards passed", kind)
		})
	}
}

func TestContestTwelveSharedNominationHTTP(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := scaleServer(t, "sqlite")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(r.URL.Path, "/")
		id := parts[len(parts)-1]
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"id":%s,"name":"共享作品 %s","type":4,"images":{}}`, id, id)
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL

	now := time.Now().Unix()
	rules := contest.Defaults("twelve")
	rules.Identity = "anonymous"
	rules.NominationLimit = 5
	stage := contest.Stage{ID: contest.ID(), Kind: "nomination", Name: "提名", Status: "open", Deadline: now + 3600, Rules: rules}
	e := contest.Event{
		ID: contest.ID(), Slug: contest.ID(), Title: "共享提名测试", Type: "twelve",
		Club: 1, Country: "china", Status: "active", Rules: rules, RoundSeconds: 3600,
		NominationDeadline: stage.Deadline, Current: stage.ID, Stages: []contest.Stage{stage},
	}
	if err := s.contestSave(context.Background(), &e, 0); err != nil {
		t.Fatal(err)
	}

	cookieA, cookieB, cookieC := scaleCookie(s), scaleCookie(s), scaleCookie(s)
	first := map[string]any{
		"version": e.Version,
		"entry": contest.Entry{
			Title: "共享作品", Sources: []contest.Source{{Provider: "bangumi_subject", ID: "42"}},
		},
	}
	w := contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", first, []*http.Cookie{cookieA})
	if w.Code != 200 {
		t.Fatalf("first nomination failed: %d %s", w.Code, w.Body.String())
	}
	var firstOut struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &firstOut); err != nil {
		t.Fatal(err)
	}
	e.Version = firstOut.Data.Version
	entryID := firstOut.Data.Entries[0].ID

	second := map[string]any{
		"version": e.Version,
		"entry": contest.Entry{
			Title: "共享作品", Sources: []contest.Source{{Provider: "bangumi_subject", ID: "42"}},
		},
	}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", second, []*http.Cookie{cookieB})
	if w.Code != 200 {
		t.Fatalf("second user could not join shared nomination: %d %s", w.Code, w.Body.String())
	}
	var secondOut struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &secondOut); err != nil {
		t.Fatal(err)
	}
	e.Version = secondOut.Data.Version
	if len(secondOut.Data.Entries) != 1 || secondOut.Data.Entries[0].ID != entryID {
		t.Fatalf("shared nomination created a duplicate pool entry: %+v", secondOut.Data.Entries)
	}
	if strings.Contains(w.Body.String(), `"nominator"`) || strings.Contains(w.Body.String(), `"nominators"`) || strings.Contains(w.Body.String(), `"nomination_count"`) {
		t.Fatalf("public response leaked nominator statistics: %s", w.Body.String())
	}

	public := contestTestRequest(s, "GET", "events/"+e.ID, nil, []*http.Cookie{cookieB})
	if public.Code != 200 {
		t.Fatal(public.Body.String())
	}
	var publicOut struct {
		Data struct {
			Entries       []contest.Entry `json:"entries"`
			MyNominations []string        `json:"my_nominations"`
		} `json:"data"`
	}
	if err := json.Unmarshal(public.Body.Bytes(), &publicOut); err != nil {
		t.Fatal(err)
	}
	if len(publicOut.Data.Entries) != 1 || len(publicOut.Data.MyNominations) != 1 || publicOut.Data.MyNominations[0] != entryID {
		t.Fatalf("personal nomination state did not include shared pool entry: %s", public.Body.String())
	}

	direct := map[string]any{"version": e.Version, "entry": contest.Entry{ID: entryID}}
	w = contestTestRequest(s, "POST", "events/"+e.ID+"/nominations", direct, []*http.Cookie{cookieC})
	if w.Code != 200 {
		t.Fatalf("direct pool nomination failed: %d %s", w.Code, w.Body.String())
	}
	var directOut struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &directOut); err != nil {
		t.Fatal(err)
	}
	e.Version = directOut.Data.Version

	managerCookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	manage := contestTestRequest(s, "GET", "events/"+e.ID+"/manage", nil, []*http.Cookie{managerCookie})
	if manage.Code != 200 {
		t.Fatal(manage.Body.String())
	}
	var manageOut struct {
		Data contest.Event `json:"data"`
	}
	if err := json.Unmarshal(manage.Body.Bytes(), &manageOut); err != nil {
		t.Fatal(err)
	}
	if len(manageOut.Data.Entries) != 1 || manageOut.Data.Entries[0].NominationCount != 3 {
		t.Fatalf("management nomination count mismatch: %s", manage.Body.String())
	}
	if strings.Contains(manage.Body.String(), `"nominator"`) || strings.Contains(manage.Body.String(), `"nominators"`) {
		t.Fatalf("management response exposed actor identities instead of counts: %s", manage.Body.String())
	}

	for i, cookie := range []*http.Cookie{cookieA, cookieB, cookieC} {
		withdraw := map[string]any{"version": e.Version, "entry": contest.Entry{ID: entryID}}
		w = contestTestRequest(s, "POST", "events/"+e.ID+"/withdraw", withdraw, []*http.Cookie{cookie})
		if w.Code != 200 {
			t.Fatalf("withdraw %d failed: %d %s", i, w.Code, w.Body.String())
		}
		var out struct {
			Data contest.Event `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		e.Version = out.Data.Version
		if i < 2 && len(out.Data.Entries) != 1 {
			t.Fatalf("entry disappeared while other nominators remained: %s", w.Body.String())
		}
		if i == 2 && len(out.Data.Entries) != 0 {
			t.Fatalf("entry remained after last nominator withdrew: %s", w.Body.String())
		}
	}
}

// Opt-in performance audit of the UNCHANGED aggregate writer. Failing the
// throughput target is recorded as a finding, never repaired by bypassing checks.
func TestContestExistingWriterPressure(t *testing.T) {
	if os.Getenv("CONTEST_SCALE_PRESSURE") != "1" {
		t.Skip("opt-in ten-minute pressure audit")
	}
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	driver := os.Getenv("CONTEST_SCALE_DRIVER")
	if driver == "" {
		driver = "mysql"
	}
	s := scaleServer(t, driver)
	e := scaleEvent(t, s, 1000)
	duration := 600 * time.Second
	if raw := os.Getenv("CONTEST_SCALE_SECONDS"); raw != "" {
		var n int
		fmt.Sscan(raw, &n)
		if n > 0 && n <= 600 {
			duration = time.Duration(n) * time.Second
		}
	}
	actors := make([]*http.Cookie, 200)
	for i := range actors {
		actors[i] = scaleCookie(s)
		raw := actors[i].Value[:64]
		actor := "browser:" + contestHash(raw)
		if _, err := s.db.Exec("INSERT INTO contest_participants(event_id,actor,kind,created_at) VALUES(?,?,?,?)", e.ID, actor, "anonymous", time.Now().Unix()); err != nil {
			t.Fatal(err)
		}
	}
	server := httptest.NewServer(s)
	defer server.Close()
	client := &http.Client{Timeout: 8 * time.Second, Transport: &http.Transport{MaxIdleConns: 220, MaxIdleConnsPerHost: 220, MaxConnsPerHost: 220}}
	defer client.CloseIdleConnections()
	var mu sync.Mutex
	latencies := []float64{}
	codes := map[int]int{}
	success, offered, skipped, retries := 0, 0, 0, 0
	responseBytes := int64(0)
	type sample struct {
		Seconds   float64 `json:"seconds"`
		Heap      uint64  `json:"heap_bytes"`
		Snapshots int64   `json:"snapshot_bytes"`
		WaitCount int64   `json:"db_wait_count"`
		WaitMS    int64   `json:"db_wait_ms"`
	}
	samples := []sample{}
	request := func(cookie *http.Cookie, body any) (int, []byte) {
		var reader io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			reader = bytes.NewReader(b)
		}
		method := "GET"
		if body != nil {
			method = "PUT"
		}
		req, _ := http.NewRequest(method, server.URL+"/api/contests/v1/events/"+e.ID, reader)
		if body != nil {
			req.URL.Path += "/ballot"
		}
		req.Host = "test"
		req.Header.Set("Origin", "http://test")
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Contest-CSRF", strings.Repeat("a", 32))
		req.AddCookie(&http.Cookie{Name: "contest_csrf", Value: strings.Repeat("a", 32)})
		req.AddCookie(cookie)
		r, err := client.Do(req)
		if err != nil {
			return 0, nil
		}
		defer r.Body.Close()
		b, _ := io.ReadAll(r.Body)
		return r.StatusCode, b
	}
	var wg sync.WaitGroup
	sem := make(chan struct{}, 200)
	start := time.Now()
	qps := 20
	if os.Getenv("CONTEST_SCALE_QPS") == "40" {
		qps = 40
	}
	stopSamples := make(chan struct{})
	samplesDone := make(chan struct{})
	var sizeLimit atomic.Bool
	go func() {
		defer close(samplesDone)
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stopSamples:
				return
			case <-ticker.C:
				var m runtime.MemStats
				runtime.ReadMemStats(&m)
				var size int64
				ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
				_ = s.db.QueryRowContext(ctx, "SELECT COALESCE(SUM(LENGTH(payload)),0) FROM contest_snapshots WHERE event_id=?", e.ID).Scan(&size)
				cancel()
				stats := s.db.Stats()
				samples = append(samples, sample{time.Since(start).Seconds(), m.HeapAlloc, size, stats.WaitCount, stats.WaitDuration.Milliseconds()})
				if size > 1<<30 {
					sizeLimit.Store(true)
					return
				}
			}
		}
	}()
	required := int(duration.Seconds()) * qps
	for seq := 0; seq < required; seq++ {
		if sizeLimit.Load() {
			break
		}
		if delay := time.Until(start.Add(time.Duration(seq+1) * time.Second / time.Duration(qps))); delay > 0 {
			time.Sleep(delay)
		}
		offered++
		index := (offered - 1) % 200
		select {
		case sem <- struct{}{}:
		default:
			skipped++
			continue
		}
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			defer func() { <-sem }()
			began := time.Now()
			key := contest.ID()
			ok := false
			for attempt := 0; attempt < 2; attempt++ {
				status, raw := request(actors[index], nil)
				mu.Lock()
				responseBytes += int64(len(raw))
				codes[status]++
				mu.Unlock()
				if status != 200 {
					break
				}
				var view struct {
					Data contest.Event `json:"data"`
				}
				if json.Unmarshal(raw, &view) != nil {
					break
				}
				body := map[string]any{"version": view.Data.Version, "stage_id": e.Current, "unit_id": e.Stages[0].Units[0].ID, "key": key, "values": map[string]int{e.Entries[index%len(e.Entries)].ID: 1}}
				status, raw = request(actors[index], body)
				mu.Lock()
				responseBytes += int64(len(raw))
				codes[status]++
				mu.Unlock()
				if status == 200 {
					ok = true
					break
				}
				if status != 409 {
					break
				}
				mu.Lock()
				retries++
				mu.Unlock()
			}
			mu.Lock()
			latencies = append(latencies, float64(time.Since(began).Microseconds())/1000)
			if ok {
				success++
			}
			mu.Unlock()
		}(index)
	}
	wg.Wait()
	close(stopSamples)
	<-samplesDone
	sort.Float64s(latencies)
	percentile := func(p float64) float64 {
		if len(latencies) == 0 {
			return 0
		}
		return latencies[int(float64(len(latencies)-1)*p)]
	}
	loaded, err := s.contestLoad(context.Background(), e.ID)
	if err != nil {
		t.Fatal(err)
	}
	unit := loaded.Active().Units[0]
	var snapshots int
	_ = s.db.QueryRow("SELECT COUNT(*) FROM contest_snapshots WHERE event_id=?", e.ID).Scan(&snapshots)
	history := len(unit.History) + len(unit.Ballots)
	passed := offered >= int(duration.Seconds())*qps && success*1000 >= offered*999 && percentile(.95) <= 1000 && percentile(.99) <= 2000 && history == success
	result := map[string]any{"target_passed": passed, "qps": qps, "requested_seconds": duration.Seconds(), "driver": driver, "participants": 200, "candidate_count": 1000, "formal_count": 48, "offered_writes": offered, "successful_writes": success, "skipped": skipped, "retries": retries, "http_statuses": codes, "p95_ms": percentile(.95), "p99_ms": percentile(.99), "response_bytes": responseBytes, "elapsed_seconds": time.Since(start).Seconds(), "snapshot_count": snapshots, "ballot_history_count": history, "effective_ballots": len(unit.Ballots), "write_audit_matches": history == success, "samples": samples, "note": "Existing writer audit. Actors prepared as returning participants; new enrollment is tested separately."}
	if dest := os.Getenv("CONTEST_SCALE_OUTPUT"); dest != "" {
		_ = os.MkdirAll(filepath.Dir(dest), 0700)
		raw, _ := json.MarshalIndent(result, "", "  ")
		if err := os.WriteFile(dest, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	t.Logf("offered=%d success=%d p95=%.1fms p99=%.1fms history=%d snapshots=%d", offered, success, percentile(.95), percentile(.99), history, snapshots)
	if !passed {
		t.Error("existing implementation does not meet the requested pressure target; see recorded metrics")
	}
}
