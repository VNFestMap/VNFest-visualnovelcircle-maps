package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/VNFestMap/galgame-community-map/backend/internal/config"
)

func TestReleaseEntryHTMLIgnoresStaleCacheValidators(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"column/index.html", "admin/club_manager.html"} {
		p := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("<html>current release</html>"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	s := &Server{cfg: config.Config{Root: root}}
	for _, url := range []string{"/column/?tab=activity", "/column/index.html?tab=activity", "/admin/club_manager.html"} {
		r := httptest.NewRequest(http.MethodGet, url, nil)
		r.Header.Set("If-Modified-Since", "Wed, 01 Jan 2031 00:00:00 GMT")
		r.Header.Set("If-None-Match", "*")
		w := httptest.NewRecorder()
		s.static(w, r)
		if strings.Contains(url, "/column/index.html") {
			if w.Code != http.StatusMovedPermanently || !strings.Contains(w.Header().Get("Location"), "./?tab=activity") {
				t.Fatalf("canonical redirect: %d %s", w.Code, w.Header().Get("Location"))
			}
			continue
		}
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "current release") {
			t.Fatalf("%s: stale entry retained: status=%d body=%s", url, w.Code, w.Body.String())
		}
		if !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatalf("%s: missing no-store", url)
		}
	}
}
