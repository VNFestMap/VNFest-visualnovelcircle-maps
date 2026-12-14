package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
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

const submissionTestAPI = "/api/submit.php"

func clubSubmissionFixture(t *testing.T) *Server {
	t.Helper()
	root := t.TempDir()
	ctx := context.Background()
	cfg := config.Config{Root: root, SiteURL: "http://test", DBDriver: "sqlite", DBPath: filepath.Join(root, "test.db"), DataDir: root, UploadDir: root, SessionLifetime: 3600}
	db, err := sqlstore.Open(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, statement := range []string{
		`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, nickname TEXT, avatar_url TEXT, role TEXT NOT NULL, status TEXT NOT NULL, email TEXT, email_verified_at TEXT, password_hash TEXT, qq_openid TEXT, discord_id TEXT, is_audit INTEGER DEFAULT 0, profile_bio TEXT, membership_application_email_enabled INTEGER DEFAULT 1, display_membership_id INTEGER, language_preference TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER, ip_address TEXT, user_agent TEXT, expires_at TEXT NOT NULL, is_valid INTEGER NOT NULL DEFAULT 1)`,
		`CREATE TABLE club_memberships (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, club_id INTEGER NOT NULL, country TEXT NOT NULL DEFAULT 'china', role TEXT NOT NULL, status TEXT NOT NULL, join_method TEXT, joined_at TEXT, left_at TEXT, qq_account TEXT, contact_account TEXT, apply_role TEXT, is_student INTEGER, external_club_name TEXT, external_club_role TEXT, apply_reason TEXT)`,
		`CREATE TABLE audit_logs (id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, target_type TEXT, target_id INTEGER, details TEXT, ip_address TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
		`INSERT INTO users(id,username,role,status) VALUES (1,'admin','super_admin','active'),(2,'applicant','visitor','active'),(3,'manager','manager','active')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := sqlstore.Apply(ctx, db, nil); err != nil {
		t.Fatal(err)
	}
	sessions := sessionstore.New(db)
	for cookie, id := range map[string]int64{"admin": 1, "applicant": 2, "manager": 3} {
		userID := id
		if err := sessions.Save(ctx, &sessionstore.Session{ID: cookie, UserID: &userID, Payload: map[string]any{"user_id": id}, ExpiresAt: time.Now().Add(time.Hour), Valid: true}); err != nil {
			t.Fatal(err)
		}
	}
	server, err := New(cfg, db, filestore.New(root, root), &sessionstore.Manager{Store: sessions, CookieName: "PHPSESSID"})
	if err != nil {
		t.Fatal(err)
	}
	return server
}

func submissionRequest(s *Server, session, method, route string, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "http://test"+route, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://test")
	if session != "" {
		req.AddCookie(&http.Cookie{Name: "PHPSESSID", Value: session})
	}
	resp := httptest.NewRecorder()
	s.ServeHTTP(resp, req)
	return resp
}

func requireSubmissionStatus(t *testing.T, resp *httptest.ResponseRecorder, status int) {
	t.Helper()
	if resp.Code != status {
		t.Fatalf("status %d, want %d: %s", resp.Code, status, resp.Body)
	}
}

func submissionQueue(t *testing.T, s *Server) []map[string]any {
	t.Helper()
	resp := submissionRequest(s, "admin", http.MethodGet, submissionTestAPI+"?action=read", "")
	requireSubmissionStatus(t, resp, http.StatusOK)
	var list []map[string]any
	if err := json.Unmarshal(resp.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	return list
}

func submissionReview(t *testing.T, s *Server, session, operation string, row map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	revision := firstNonEmpty(stringValue(row["submission_ref"]), stringValue(row["timestamp"]), stringValue(row["submitted_at"]))
	raw, err := json.Marshal(map[string]any{"id": row["id"], "operation": operation, "revision": revision})
	if err != nil {
		t.Fatal(err)
	}
	return submissionRequest(s, session, http.MethodPut, submissionTestAPI+"?action=save", string(raw))
}

func TestClubSubmissionReviewPreservesNewApplications(t *testing.T) {
	s := clubSubmissionFixture(t)
	payload := `{"name":"测试同好会","school":"测试高校","type":"school","country":"china","province":"上海","info":"123456","applicant_role":"manager"}`
	requireSubmissionStatus(t, submissionRequest(s, "", http.MethodPost, submissionTestAPI, payload), http.StatusUnauthorized)
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, `{"name":"不完整"}`), http.StatusBadRequest)
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload), http.StatusOK)
	stale := submissionQueue(t, s)
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload), http.StatusOK)
	legacy, _ := json.Marshal(stale)
	requireSubmissionStatus(t, submissionRequest(s, "admin", http.MethodPut, submissionTestAPI+"?action=save", string(legacy)), http.StatusBadRequest)
	requireSubmissionStatus(t, submissionReview(t, s, "admin", "reject", stale[0]), http.StatusOK)
	requireSubmissionStatus(t, submissionReview(t, s, "admin", "approve", stale[0]), http.StatusConflict)
	requireSubmissionStatus(t, submissionReview(t, s, "manager", "approve", stale[0]), http.StatusForbidden)
	after := submissionQueue(t, s)
	if len(after) != 2 || after[0]["status"] != "rejected" || after[1]["status"] != "pending" || integerValue(after[1]["user_id"]) != 2 {
		t.Fatalf("new application or review result lost: %v", after)
	}
	for _, row := range after {
		requireSubmissionStatus(t, submissionReview(t, s, "admin", "delete", row), http.StatusOK)
	}
	if rows := submissionQueue(t, s); len(rows) != 0 {
		t.Fatalf("last deletion did not persist: %v", rows)
	}
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload), http.StatusOK)
	requireSubmissionStatus(t, submissionReview(t, s, "admin", "delete", stale[0]), http.StatusConflict)

	// A review and new submissions can also arrive at the same time.
	row := submissionQueue(t, s)[0]
	var group sync.WaitGroup
	responses := make(chan *httptest.ResponseRecorder, 9)
	group.Add(1)
	go func() {
		defer group.Done()
		responses <- submissionReview(t, s, "admin", "reject", row)
	}()
	for i := 0; i < 8; i++ {
		group.Add(1)
		go func() {
			defer group.Done()
			responses <- submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload)
		}()
	}
	group.Wait()
	close(responses)
	for resp := range responses {
		requireSubmissionStatus(t, resp, http.StatusOK)
	}
	rows := submissionQueue(t, s)
	if len(rows) != 9 || rows[0]["status"] != "rejected" {
		t.Fatalf("parallel review changed the wrong entries: %v", rows)
	}
	seen := map[int64]bool{}
	for _, row := range rows {
		id := integerValue(row["id"])
		if seen[id] {
			t.Fatalf("duplicate application ID %d", id)
		}
		seen[id] = true
	}
}

func TestClubSubmissionApprovalPreservesDataAndCanRetry(t *testing.T) {
	s := clubSubmissionFixture(t)
	payload := `{"name":"海外测试同好会","type":"region","country":"overseas","info":"123456","created_at":"2003-02-01","applicant_role":"representative","submitter":"fixture-contact"}`
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload), http.StatusOK)
	row := submissionQueue(t, s)[0]
	requireSubmissionStatus(t, submissionReview(t, s, "admin", "approve", row), http.StatusOK)
	result := submissionQueue(t, s)[0]
	clubID, membershipID := integerValue(result["club_id"]), integerValue(result["membership_id"])
	if result["status"] != "approved" || clubID <= 0 || membershipID <= 0 {
		t.Fatalf("approval or automatic membership failed: %v", result)
	}
	var membershipCountry, membershipRole string
	if err := s.db.QueryRow("SELECT country,role FROM club_memberships WHERE id=? AND club_id=? AND user_id=2 AND status='active'", membershipID, clubID).Scan(&membershipCountry, &membershipRole); err != nil || membershipCountry != "overseas" || membershipRole != "representative" {
		t.Fatalf("membership country=%q role=%q err=%v", membershipCountry, membershipRole, err)
	}
	// Restore the persisted in-progress state that would remain if the final write failed.
	result["status"] = "pending"
	if err := s.files.WriteJSONAtomic(context.Background(), clubSubmissionsFile, []any{result}); err != nil {
		t.Fatal(err)
	}
	requireSubmissionStatus(t, submissionReview(t, s, "admin", "approve", row), http.StatusOK)
	retry := submissionQueue(t, s)[0]
	if integerValue(retry["club_id"]) != clubID || integerValue(retry["membership_id"]) != membershipID {
		t.Fatalf("retry created another club or membership: %v", retry)
	}
	clubRes := submissionRequest(s, "", http.MethodGet, "/api/clubs.php", "")
	requireSubmissionStatus(t, clubRes, http.StatusOK)
	var catalog struct{ Data []map[string]any }
	if err := json.Unmarshal(clubRes.Body.Bytes(), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Data) != 1 || catalog.Data[0]["created_at"] != "2003-02-01" || catalog.Data[0]["country"] != "overseas" || catalog.Data[0]["province"] != "海外" || catalog.Data[0]["approval_ref"] != nil {
		t.Fatalf("public club data incorrect: %v", catalog.Data)
	}
	var count int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM club_memberships").Scan(&count); err != nil || count != 1 {
		t.Fatalf("membership count=%d err=%v", count, err)
	}
}

func TestClubSubmissionKeepsUnreadableQueue(t *testing.T) {
	s := clubSubmissionFixture(t)
	path := filepath.Join(s.files.DataRoot, clubSubmissionsFile)
	const damaged = `[{"id":1},`
	if err := os.WriteFile(path, []byte(damaged), 0600); err != nil {
		t.Fatal(err)
	}
	payload := `{"name":"测试同好会","type":"region","country":"japan","prefecture":"東京都","info":"123456","applicant_role":"member"}`
	requireSubmissionStatus(t, submissionRequest(s, "applicant", http.MethodPost, submissionTestAPI, payload), http.StatusInternalServerError)
	requireSubmissionStatus(t, submissionRequest(s, "admin", http.MethodGet, submissionTestAPI+"?action=read", ""), http.StatusInternalServerError)
	if content, err := os.ReadFile(path); err != nil || string(content) != damaged {
		t.Fatalf("unreadable queue overwritten: %q, %v", content, err)
	}
}
