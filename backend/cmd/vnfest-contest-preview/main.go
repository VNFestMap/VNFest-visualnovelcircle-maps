// vnfest-contest-preview runs an isolated loopback-only development database.
// It never loads production dotenv files or connects to MySQL.
package main

import (
	"context"
	"flag"
	"fmt"
	"github.com/VNFestMap/galgame-community-map/backend/internal/config"
	"github.com/VNFestMap/galgame-community-map/backend/internal/httpapi"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/filestore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sessionstore"
	"github.com/VNFestMap/galgame-community-map/backend/internal/store/sqlstore"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func main() {
	rootFlag := flag.String("root", "..", "repository root")
	port := flag.Int("port", 18091, "loopback port")
	stateDir := flag.String("state-dir", "", "isolated runtime data directory")
	flag.Parse()
	root, err := filepath.Abs(*rootFlag)
	must(err)
	local := filepath.Join(root, ".local", "contest-preview")
	if *stateDir != "" {
		local, err = filepath.Abs(*stateDir)
		must(err)
	}
	must(os.MkdirAll(local, 0700))
	os.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	cfg := config.Config{Root: root, Environment: "development", SiteURL: fmt.Sprintf("http://127.0.0.1:%d", *port), DBDriver: "sqlite", DBPath: filepath.Join(local, "preview.sqlite"), DataDir: filepath.Join(local, "data"), UploadDir: filepath.Join(local, "uploads"), WikiUploadDir: filepath.Join(local, "wiki"), SessionSecret: "loopback-preview-only", SessionLifetime: 86400, BangumiAPIURL: "https://api.bgm.tv", VNDBAPIURL: "https://api.vndb.org/kana"}
	must(os.MkdirAll(cfg.DataDir, 0700))
	must(os.MkdirAll(cfg.UploadDir, 0700))
	db, err := sqlstore.Open(context.Background(), cfg)
	must(err)
	defer db.Close()
	for _, q := range []string{
		`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE,nickname TEXT,avatar_url TEXT,role TEXT NOT NULL,status TEXT NOT NULL,email TEXT,email_verified_at TEXT,password_hash TEXT,qq_openid TEXT,discord_id TEXT,is_audit INTEGER DEFAULT 0,profile_bio TEXT,membership_application_email_enabled INTEGER DEFAULT 1,display_membership_id INTEGER,language_preference TEXT,credentials_completed_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,last_login_at TEXT)`,
		`CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,action TEXT,target_type TEXT,target_id INTEGER,details TEXT,ip_address TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id INTEGER,ip_address TEXT,user_agent TEXT,expires_at DATETIME NOT NULL,is_valid INTEGER NOT NULL DEFAULT 1)`,
		`CREATE TABLE IF NOT EXISTS club_memberships(id INTEGER PRIMARY KEY,user_id INTEGER,club_id INTEGER,country TEXT,role TEXT,status TEXT)`,
	} {
		_, err = db.Exec(q)
		must(err)
	}

	if _, err := db.Exec("SELECT joined_at FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN joined_at TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT application_email_enabled FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN application_email_enabled INTEGER DEFAULT 1")
		must(err)
	}
	if _, err := db.Exec("SELECT qq_account FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN qq_account TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT contact_account FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN contact_account TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT apply_role FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN apply_role TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT is_student FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN is_student INTEGER DEFAULT 0")
		must(err)
	}
	if _, err := db.Exec("SELECT join_method FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN join_method TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT external_club_name FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN external_club_name TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT external_club_role FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN external_club_role TEXT")
		must(err)
	}
	if _, err := db.Exec("SELECT apply_reason FROM club_memberships LIMIT 0"); err != nil {
		_, err = db.Exec("ALTER TABLE club_memberships ADD COLUMN apply_reason TEXT")
		must(err)
	}
	must(sqlstore.Apply(context.Background(), db, nil))
	hash, err := bcrypt.GenerateFromPassword([]byte("preview-local-2026"), bcrypt.MinCost)
	must(err)
	_, err = db.Exec("INSERT OR IGNORE INTO users(id,username,nickname,role,status,email,email_verified_at,password_hash) VALUES(1,'contest-preview','本地预览','super_admin','active','preview@example.invalid','2026-11-07',?)", string(hash))
	must(err)
	if _, err := os.Stat(filepath.Join(cfg.DataDir, "clubs.json")); os.IsNotExist(err) {
		must(os.WriteFile(filepath.Join(cfg.DataDir, "clubs.json"), []byte(`{"data":[{"id":1,"name":"盐城工学院视觉小说同好会","country":"china","visible_by_default":true},{"id":2,"name":"海滨大学视觉小说同好会","country":"china","visible_by_default":true}]}`), 0600))
	} else {
		must(err)
	}
	must(os.WriteFile(filepath.Join(cfg.DataDir, "clubs_japan.json"), []byte(`{"data":[]}`), 0600))
	for i := 1; i <= 2; i++ {
		_, err = db.Exec("INSERT OR IGNORE INTO users(id,username,nickname,role,status,email,email_verified_at,password_hash) VALUES(?,?,?,'manager','active',?,'2026-11-07',?)", i+1, fmt.Sprintf("school%d", i), "活动负责人", fmt.Sprintf("school%d@example.invalid", i), string(hash))
		must(err)
		_, err = db.Exec("INSERT OR IGNORE INTO club_memberships(id,user_id,club_id,country,role,status) VALUES(?,?,?,'china','manager','active')", i, i+1, i)
		must(err)
	}
	server, err := httpapi.New(cfg, db, filestore.New(cfg.DataDir, cfg.UploadDir), &sessionstore.Manager{Store: sessionstore.New(db), CookieName: "PHPSESSID", Lifetime: 24 * time.Hour})
	must(err)
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	fmt.Println("Loopback-only preview:", cfg.SiteURL+"/admin/contests/index.html?club_id=1&country=china")
	fmt.Println("Synthetic local account: contest-preview / preview-local-2026")
	must((&http.Server{Addr: addr, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/preview" {
			http.ServeFile(w, r, filepath.Join(root, ".local/dual-studio/login.html"))
			return
		}
		if r.URL.Path == "/admin/contests/index.html" && r.URL.Query().Has("theme") {
			http.Redirect(w, r, "/admin/contests/studio.html?"+r.URL.RawQuery, http.StatusFound)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/contests/") && len(strings.Split(strings.Trim(r.URL.Path, "/"), "/")) <= 2 {
			http.ServeFile(w, r, filepath.Join(root, "contest-app/dist/contests.html"))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/contest-assets/") && filepath.Base(r.URL.Path) == strings.TrimPrefix(r.URL.Path, "/contest-assets/") {
			asset := filepath.Join(root, "contest-app/dist/contest-assets", filepath.Base(r.URL.Path))
			if info, err := os.Stat(asset); err == nil && info.Mode().IsRegular() {
				http.ServeFile(w, r, asset)
				return
			}
		}
		server.ServeHTTP(w, r)
	}), ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}
func must(err error) {
	if err != nil {
		panic(err)
	}
}
