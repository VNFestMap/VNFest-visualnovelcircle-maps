package httpapi

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sessionstore"
)

func TestBangumiBindingWithNumericUserID(t *testing.T) {
	const userID = 9007199254740993 // Verify IDs are decoded without a float64 round trip.
	var refreshes atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/oauth/access_token":
			if r.FormValue("grant_type") == "refresh_token" {
				if r.Method != http.MethodPost || r.FormValue("refresh_token") != "fixture-refresh" || r.FormValue("redirect_uri") != "http://test/api/bangumi_callback.php" {
					t.Error("unexpected Bangumi token refresh request")
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				refreshes.Add(1)
				fmt.Fprint(w, `{"access_token":"fixture-renewed","refresh_token":"fixture-rotated","expires_in":7200}`)
				return
			}
			if r.Method != http.MethodPost || r.FormValue("code") != "test-code" || r.FormValue("redirect_uri") != "http://test/api/bangumi_callback.php" {
				t.Error("unexpected Bangumi token exchange request")
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			fmt.Fprint(w, `{"access_token":"fixture-token","refresh_token":"fixture-refresh","expires_in":3600}`)
		case "/v0/me":
			if r.Header.Get("Authorization") != "Bearer fixture-token" {
				t.Error("missing Bangumi profile authorization")
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			fmt.Fprintf(w, `{"id":%d,"username":"fixture","nickname":"Bangumi Fixture"}`, int64(userID))
		case "/v0/users/fixture/collections":
			query := r.URL.Query()
			if r.Header.Get("Authorization") == "Bearer fixture-token" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if r.Header.Get("Authorization") != "Bearer fixture-renewed" || query.Get("subject_type") != "4" || query.Get("type") != "2" {
				t.Error("unexpected Bangumi collections request")
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			io.WriteString(w, `{"total":1,"data":[{"subject_id":37,"type":2,"subject":{"name":"Fixture Game"}}]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer provider.Close()
	s := multiDeviceFixture(t, "visitor")
	s.cfg.BangumiClientID = "fixture-app"
	s.cfg.BangumiClientSecret = "fixture-secret"
	s.cfg.BangumiRedirectURI = "http://test/api/bangumi_callback.php"
	s.cfg.BangumiOAuthURL = provider.URL
	s.cfg.BangumiAPIURL = provider.URL
	s.cfg.BangumiTokenKey = "fixture-encryption-key"
	session := &sessionstore.Session{ID: "bangumi-binding-fixture", UserID: int64Ptr(1), ExpiresAt: time.Now().Add(time.Hour), Valid: true}
	if err := s.sessions.Store.Save(context.Background(), session); err != nil {
		t.Fatal(err)
	}
	cookie := &http.Cookie{Name: "PHPSESSID", Value: session.ID}
	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "http://test"+path, nil)
		req.AddCookie(cookie)
		res := httptest.NewRecorder()
		s.ServeHTTP(res, req)
		return res
	}
	start := get("/api/auth.php?action=bangumi_auth&mode=bind")
	target, err := url.Parse(start.Header().Get("Location"))
	if err != nil || start.Code != http.StatusFound || target.Host != "bgm.tv" || target.Query().Get("state") == "" {
		t.Fatalf("unexpected Bangumi authorize response: %d %v", start.Code, err)
	}
	if target.Query().Has("scope") {
		t.Fatal("Bangumi's authorization endpoint must be called without scope")
	}
	callback := get("/api/bangumi_callback.php?code=test-code&state=" + url.QueryEscape(target.Query().Get("state")))
	back, err := url.Parse(callback.Header().Get("Location"))
	if err != nil || callback.Code != http.StatusFound || back.Query().Get("oauth") != "success" {
		t.Fatalf("Bangumi bind callback: %d %s", callback.Code, callback.Header().Get("Location"))
	}
	profile := get("/api/auth.php?action=me")
	if profile.Code != http.StatusOK || !strings.Contains(profile.Body.String(), `"bangumi_bound":true`) {
		t.Fatalf("user session did not report binding: %d", profile.Code)
	}
	status := get("/api/bangumi_account.php?action=status")
	if status.Code != http.StatusOK || !strings.Contains(status.Body.String(), fmt.Sprintf(`"user_id":%d`, int64(userID))) {
		t.Fatalf("Bangumi binding status: %d %s", status.Code, status.Body.String())
	}
	for i := 0; i < 2; i++ {
		collections := get("/api/bangumi_account.php?action=collections")
		if collections.Code != http.StatusOK || !strings.Contains(collections.Body.String(), `"bangumi_id":37`) {
			t.Fatalf("Bangumi collections: %d %s", collections.Code, collections.Body.String())
		}
	}
	if got := refreshes.Load(); got != 1 {
		t.Fatalf("Bangumi refresh requests = %d, want 1", got)
	}
	var cipher string
	if err := s.db.QueryRow("SELECT refresh_token_ciphertext FROM bangumi_bindings WHERE vnfmap_user_id=1").Scan(&cipher); err != nil {
		t.Fatal(err)
	}
	if token, err := openBangumiToken(s.cfg.BangumiTokenKey, cipher); err != nil || token != "fixture-rotated" {
		t.Fatal("the rotated refresh token was not saved")
	}
}
