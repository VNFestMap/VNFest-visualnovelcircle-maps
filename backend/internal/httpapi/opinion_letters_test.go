package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/config"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/filestore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sessionstore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sqlstore"
)

type opinionTestSessions struct{}

func (opinionTestSessions) Load(_ context.Context, id string) (*sessionstore.Session, error) {
	uid := int64(1)
	if id == "admin" {
		uid = 2
	}
	if id == "inactive" {
		uid = 3
	}
	if id == "" {
		return nil, nil
	}
	return &sessionstore.Session{ID: id, UserID: &uid, Valid: true, ExpiresAt: time.Now().Add(time.Hour)}, nil
}
func (opinionTestSessions) Save(context.Context, *sessionstore.Session) error { return nil }
func (opinionTestSessions) Invalidate(context.Context, string) error          { return nil }

func newOpinionServer(t *testing.T) *Server {
	t.Helper()
	root := t.TempDir()
	cfg := config.Config{Root: root, SiteURL: "http://test", DBDriver: "sqlite", DBPath: filepath.Join(root, "opinion.db"), DataDir: root, UploadDir: root}
	db, err := sqlstore.Open(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s := &Server{cfg: cfg, db: db, files: filestore.New(root, root)}
	if _, err = db.Exec(`CREATE TABLE audit_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,action TEXT,target_type TEXT,target_id INTEGER,details TEXT,ip_address TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,nickname TEXT,role TEXT,status TEXT); INSERT INTO users VALUES(1,'member','测试成员','visitor','active'),(2,'admin','测试管理员','super_admin','active'),(3,'disabled','停用用户','visitor','disabled')`); err != nil {
		t.Fatal(err)
	}
	tx, err := s.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if err = sqlstore.OpinionLetterMigration().Apply(context.Background(), tx); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	s.sessions = &sessionstore.Manager{Store: opinionTestSessions{}, CookieName: "PHPSESSID"}
	s.mux = http.NewServeMux()
	s.mux.HandleFunc("/api/opinion_letters.php", s.opinionLetters)
	return s
}
func opinionRequest(s *Server, method, action, cookie, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "http://test/api/opinion_letters.php?action="+action, strings.NewReader(body))
	r.Header.Set("Origin", "http://test")
	r.Header.Set("Content-Type", "application/json")
	if cookie != "" {
		r.AddCookie(&http.Cookie{Name: "PHPSESSID", Value: cookie})
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}
func opinionBody(mode, request string) string {
	raw, _ := json.Marshal(opinionInput{RequestID: request, Category: "other", Title: "测试意见", Content: "这是合成测试来信，包含中文与表情😀。", IdentityMode: mode})
	return string(raw)
}

func TestOpinionPrivacyAuthorizationAndAdministration(t *testing.T) {
	s := newOpinionServer(t)
	body := opinionBody("anonymous", strings.Repeat("a", 32))
	for _, action := range []string{"list", "detail&id=guess", "export", "session"} {
		if w := opinionRequest(s, "GET", action, "", ""); w.Code != 401 {
			t.Fatalf("guest %s: %d", action, w.Code)
		}
	}
	if w := opinionRequest(s, "POST", "submit", "", opinionBody("signed", strings.Repeat("c", 32))); w.Code != 401 {
		t.Fatal(w.Code)
	}
	if w := opinionRequest(s, "POST", "submit", "inactive", opinionBody("signed", strings.Repeat("c", 32))); w.Code != 401 {
		t.Fatal(w.Code)
	}
	for _, action := range []string{"list", "detail&id=guess", "export"} {
		if w := opinionRequest(s, "GET", action, "member", ""); w.Code != 403 {
			t.Fatal(w.Code)
		}
	}
	w := opinionRequest(s, "POST", "submit", "", body)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var receipt map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &receipt)
	var uid sql.NullInt64
	var name sql.NullString
	if err := s.db.QueryRow("SELECT user_id,account_name FROM opinion_letters").Scan(&uid, &name); err != nil || uid.Valid || name.Valid {
		t.Fatalf("anonymous identity leaked: %v %v %v", uid, name, err)
	}
	var count int
	s.db.QueryRow("SELECT COUNT(*) FROM audit_logs").Scan(&count)
	if count != 0 {
		t.Fatal("submission audited")
	}
	retry := opinionRequest(s, "POST", "submit", "", body)
	if retry.Body.String() != w.Body.String() {
		t.Fatal("retry receipt differs")
	}
	signed := opinionRequest(s, "POST", "submit", "member", opinionBody("signed", strings.Repeat("b", 32)))
	if signed.Code != 200 {
		t.Fatal(signed.Body.String())
	}
	if err := s.db.QueryRow("SELECT user_id,account_name FROM opinion_letters WHERE identity_mode='signed'").Scan(&uid, &name); err != nil || uid.Int64 != 1 || name.String != "测试成员" {
		t.Fatal("signed identity missing", err)
	}
	update := fmt.Sprintf(`{"id":%q,"status":"following","internal_note":"<script>private-note</script>"}`, receipt["id"])
	if w = opinionRequest(s, "POST", "update", "member", update); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w = opinionRequest(s, "POST", "update", "admin", update); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	w = opinionRequest(s, "GET", "list&status=following&identity_mode=anonymous&q=%E6%B5%8B%E8%AF%95", "admin", "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"total":1`) {
		t.Fatal(w.Body.String())
	}
	if w = opinionRequest(s, "GET", "detail&id="+receipt["id"].(string), "admin", ""); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	s.db.Exec("UPDATE opinion_letters SET title='=1+1',contact='@danger' WHERE identity_mode='anonymous'")
	w = opinionRequest(s, "GET", "export&identity_mode=anonymous", "admin", "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), "'=1+1") || !strings.Contains(w.Body.String(), "'@danger") {
		t.Fatal(w.Body.String())
	}
	rows, err := s.db.Query("SELECT user_id,details FROM audit_logs")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var actor int
		var details string
		rows.Scan(&actor, &details)
		if actor != 2 || strings.Contains(details, "private-note") || strings.Contains(details, "合成") {
			t.Fatal("audit leaked private fields")
		}
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("missing no-store")
	}
}

func TestOpinionValidationFailureConcurrencyAndRate(t *testing.T) {
	s := newOpinionServer(t)
	in := opinionInput{RequestID: strings.Repeat("c", 32), Category: "other", Title: strings.Repeat("😀", 120), Content: strings.Repeat("😀", 10000), IdentityMode: "anonymous"}
	if !opinionValidate(&in) {
		t.Fatal("valid unicode boundaries rejected")
	}
	in.Content += "😀"
	if opinionValidate(&in) {
		t.Fatal("overlong content accepted")
	}
	in.Content = " \t\n"
	if opinionValidate(&in) {
		t.Fatal("blank content accepted")
	}
	in.Content = "内容中有无效控制字符\x00"
	if opinionValidate(&in) {
		t.Fatal("control accepted")
	}
	body := opinionBody("anonymous", strings.Repeat("d", 32))
	r := httptest.NewRequest("POST", "http://test/api/opinion_letters.php?action=submit", strings.NewReader(body))
	r.AddCookie(&http.Cookie{Name: "PHPSESSID", Value: "member"})
	r.Header.Set("Origin", "https://evil.test")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("cross-site accepted")
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if response := opinionRequest(s, "POST", "submit", "member", body); response.Code != 200 {
				t.Error(response.Body.String())
			}
		}()
	}
	wg.Wait()
	var count int
	s.db.QueryRow("SELECT COUNT(*) FROM opinion_letters").Scan(&count)
	if count != 1 {
		t.Fatalf("concurrent retries produced %d rows", count)
	}
	conflict := strings.Replace(body, "测试意见", "不同标题", 1)
	if w = opinionRequest(s, "POST", "submit", "member", conflict); w.Code != 409 {
		t.Fatal(w.Code)
	}
	for i := 0; i < 4; i++ {
		if w = opinionRequest(s, "POST", "submit", "member", opinionBody("anonymous", fmt.Sprintf("%032x", i))); w.Code != 200 {
			t.Fatal(w.Body.String())
		}
	}
	if w = opinionRequest(s, "POST", "submit", "member", opinionBody("anonymous", strings.Repeat("e", 32))); w.Code != 429 {
		t.Fatal(w.Code)
	}
	failure := newOpinionServer(t)
	failure.db.Exec("DROP TABLE opinion_letters")
	if w = opinionRequest(failure, "POST", "submit", "member", body); w.Code != 503 || strings.Contains(w.Body.String(), "no such table") {
		t.Fatal(w.Body.String())
	}
}

func TestOpinionCSVSafeAndFilters(t *testing.T) {
	for _, text := range []string{"=1", " +2", "\t@x", "\n-1", "\rformula", "\uFEFF=3"} {
		if !strings.HasPrefix(opinionCSVSafe(text), "'") {
			t.Fatalf("unsafe CSV %q", text)
		}
	}
	for _, text := range []string{"正常正文", "plain"} {
		if opinionCSVSafe(text) != text {
			t.Fatal(text)
		}
	}
	r := httptest.NewRequest("GET", "http://test/?category=invalid", nil)
	if _, _, ok := opinionFilter(r); ok {
		t.Fatal("invalid filter accepted")
	}
}
