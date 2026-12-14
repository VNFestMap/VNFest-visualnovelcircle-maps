package httpapi

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sessionstore"
)

type auditOAuthTransport func(*http.Request) (*http.Response, error)

func (f auditOAuthTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func oauthAuditFixture(t *testing.T, role string) *Server {
	s := multiDeviceFixture(t, role)
	if _, err := s.db.Exec(`CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, target_type TEXT, target_id INTEGER, details TEXT, ip_address TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestOAuthCallbackAudit(t *testing.T) {
	previous := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previous })
	http.DefaultTransport = auditOAuthTransport(func(r *http.Request) (*http.Response, error) {
		body := `{"access_token":"private-provider-token"}`
		if strings.Contains(r.URL.Path, "users/@me") {
			body = `{"id":"provider-subject","username":"fixture"}`
		}
		return &http.Response{StatusCode: http.StatusOK, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	for _, scenario := range []string{"login", "bind", "pending", "cancel", "invalid_state"} {
		t.Run(scenario, func(t *testing.T) {
			s := oauthAuditFixture(t, "visitor")
			if scenario != "bind" && scenario != "pending" {
				if _, err := s.db.Exec("UPDATE users SET discord_id='provider-subject' WHERE id=1"); err != nil {
					t.Fatal(err)
				}
			}
			payload := map[string]any{"discord_state": "expected-state", "oauth_mode": "login", "oauth_started_at": time.Now().Unix()}
			session := &sessionstore.Session{ID: "oauth-callback-fixture", Payload: payload, ExpiresAt: time.Now().Add(time.Hour), Valid: true}
			if scenario == "bind" {
				payload["oauth_mode"] = "bind"
				session.UserID = int64Ptr(1)
			}
			if err := s.sessions.Store.Save(context.Background(), session); err != nil {
				t.Fatal(err)
			}
			query := "state=expected-state&code=private-authorization-code"
			if scenario == "cancel" {
				query += "&error=access_denied"
			}
			if scenario == "invalid_state" {
				query = "state=invalid&code=private-authorization-code"
			}
			req := httptest.NewRequest(http.MethodGet, "http://test/api/discord_callback.php?"+query, nil)
			req.AddCookie(&http.Cookie{Name: "PHPSESSID", Value: session.ID})
			res := httptest.NewRecorder()
			s.ServeHTTP(res, req)
			if res.Code != http.StatusFound {
				t.Fatalf("expected redirect, got %d: %s", res.Code, res.Body.String())
			}
			var count int
			if err := s.db.QueryRow("SELECT COUNT(*) FROM audit_logs").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if scenario == "pending" || scenario == "cancel" || scenario == "invalid_state" {
				if count != 0 {
					t.Fatalf("unfinished/failed callback recorded as success: %d", count)
				}
				return
			}
			if count != 1 {
				t.Fatalf("successful %s redirect must record exactly once, got %d", scenario, count)
			}
			var actor, target int64
			var action, details string
			if err := s.db.QueryRow("SELECT user_id,target_id,action,details FROM audit_logs").Scan(&actor, &target, &action, &details); err != nil {
				t.Fatal(err)
			}
			want := "user.login"
			if scenario == "bind" {
				want = "user.bind_discord"
			}
			if actor != 1 || target != 1 || action != want || !strings.Contains(details, `"provider":"discord"`) || !strings.Contains(details, `"actor_role":"visitor"`) {
				t.Fatalf("wrong audit identity/action: %d %d %s %s", actor, target, action, details)
			}
			for _, secret := range []string{"private-provider-token", "private-authorization-code", "provider-subject", "expected-state"} {
				if strings.Contains(details, secret) {
					t.Fatalf("audit leaked %s", secret)
				}
			}
		})
	}
}

func TestOAuthLinkExistingAuditActor(t *testing.T) {
	s := oauthAuditFixture(t, "member")
	pending := &sessionstore.Session{ID: "pending-link-audit", Valid: true, ExpiresAt: time.Now().Add(time.Hour), Payload: map[string]any{"oauth_pending": map[string]any{"provider": "qq", "subject": "private-subject", "email": "reader@example.com", "verified": true}}}
	if err := s.sessions.Store.Save(context.Background(), pending); err != nil {
		t.Fatal(err)
	}
	res := multiRequest(s, "oauth_link_existing", `{"email":"reader@example.com"}`, &http.Cookie{Name: "PHPSESSID", Value: pending.ID})
	if res.Code != http.StatusOK {
		t.Fatal(res.Body.String())
	}
	var actor, target int64
	if err := s.db.QueryRow("SELECT user_id,target_id FROM audit_logs WHERE action='user.oauth_link_existing'").Scan(&actor, &target); err != nil {
		t.Fatalf("missing authenticated link audit: %v", err)
	}
	if actor != 1 || target != 1 {
		t.Fatalf("linked account was not attributed: actor=%d target=%d", actor, target)
	}
}
