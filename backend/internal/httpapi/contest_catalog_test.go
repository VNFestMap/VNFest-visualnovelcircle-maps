package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
)

func TestContestCatalogPaginationDetailsAndCanonicalImages(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	calls := 0
	var bgmOffset, vnPage string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v0/search/characters":
			bgmOffset = r.URL.Query().Get("offset")
			w.Write([]byte(`{"total":30,"data":[{"id":42,"name":"Original","name_cn":"角色","images":{"small":"http://lain.bgm.tv/pic/crt/s/a.jpg","medium":"http://lain.bgm.tv/pic/crt/m/a.jpg","large":"http://lain.bgm.tv/pic/crt/l/a.jpg"}}]}`))
		case "/v0/search/subjects":
			w.Write([]byte(`{"total":1,"data":[{"id":43,"type":4,"name":"Game","images":{"medium":"http://lain.bgm.tv/pic/cover/m/b.jpg"}}]}`))
		case "/v0/characters/42":
			w.Write([]byte(`{"id":42,"name":"Original","name_cn":"角色","images":{"small":"http://lain.bgm.tv/pic/crt/s/a.jpg","medium":"http://lain.bgm.tv/pic/crt/m/a.jpg","large":"http://lain.bgm.tv/pic/crt/l/a.jpg"}}`))
		case "/v0/characters/42/subjects":
			w.Write([]byte(`[{"id":43,"type":4,"name":"Game","name_cn":"关联游戏"}]`))
		case "/v0/subjects/43":
			w.Write([]byte(`{"id":43,"type":4,"name":"Game","images":{"medium":"http://lain.bgm.tv/pic/cover/m/b.jpg"}}`))
		case "/character", "/vn":
			var body map[string]any
			if json.NewDecoder(r.Body).Decode(&body) != nil {
				t.Error("invalid payload")
			}
			if page, ok := body["page"]; ok {
				encoded, _ := json.Marshal(page)
				vnPage = string(encoded)
			}
			if r.URL.Path == "/character" {
				if strings.Contains(stringValue(body["fields"]), "thumbnail") {
					t.Error("character query asked for unsupported thumbnail")
				}
				w.Write([]byte(`{"more":true,"results":[{"id":"c9","name":"VN Character","original":"原名","aliases":["别名"],"image":{"url":"https://t.vndb.org/ch/9.jpg"},"vns":[{"id":"v10","title":"Game","titles":[{"lang":"zh-Hans","title":"关联游戏"}],"spoiler":0},{"id":"v11","title":"Spoiler","spoiler":2}]}]}`))
			} else {
				w.Write([]byte(`{"more":true,"results":[{"id":"v10","title":"Game","alttitle":"原作名","titles":[{"lang":"zh-Hant","title":"繁體名稱"},{"lang":"zh-Hans","title":"简体名称"}],"developers":[{"name":"开发商"}],"released":"2020-01-01","image":{"thumbnail":"https://t.vndb.org/cv.t/10.jpg","url":"https://t.vndb.org/cv/10.jpg"}}]}`))
			}
		default:
			w.WriteHeader(404)
		}
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL
	s.cfg.VNDBAPIURL = upstream.URL
	for _, pair := range []struct{ provider, kind string }{{"bangumi", "character"}, {"bangumi", "work"}, {"vndb", "character"}, {"vndb", "work"}} {
		r := httptest.NewRequest("GET", "/catalog?provider="+pair.provider+"&type="+pair.kind+"&keyword=sample&page=2", nil)
		w := httptest.NewRecorder()
		s.contestCatalog(w, r)
		var response struct {
			Data struct {
				Items      []contestCatalogItem `json:"items"`
				Sources    map[string]string    `json:"sources"`
				Pagination map[string]struct {
					Page int  `json:"page"`
					More bool `json:"has_more"`
				} `json:"pagination"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if w.Code != 200 || len(response.Data.Items) != 1 || len(response.Data.Sources) != 1 || response.Data.Pagination[pair.provider].Page != 2 {
			t.Fatal(w.Body.String())
		}
		item := response.Data.Items[0]
		if item.ImageSmall == "" || item.ImageLarge == "" || !strings.Contains(item.Image, "https%3A") {
			t.Fatal("missing canonical image variants", item)
		}
		if pair.provider == "vndb" && pair.kind == "work" && (item.Title != "简体名称" || item.Original != "原作名" || len(item.Developers) != 1) {
			t.Fatal("lost work metadata", item)
		}
		if pair.provider == "vndb" && pair.kind == "character" && (len(item.Works) != 1 || item.Work != "关联游戏") {
			t.Fatal("lost safe relationship", item)
		}
	}
	if bgmOffset != "12" || vnPage != "2" {
		t.Fatal("incorrect upstream pagination", bgmOffset, vnPage)
	}
	for _, source := range []contest.Source{{Provider: "bangumi_character", ID: "42"}, {Provider: "bangumi_subject", ID: "43"}, {Provider: "vndb_character", ID: "c9"}, {Provider: "vndb_vn", ID: "v10"}} {
		x := contest.Entry{Title: "untrusted", Image: "https://evil.invalid/a.jpg", ImageSmall: "https://evil.invalid/b.jpg", ImageLarge: "https://evil.invalid/c.jpg", Sources: []contest.Source{source}}
		request := httptest.NewRequest("GET", "/", nil)
		if err := s.contestValidateSource(request, &x); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(x.Image+x.ImageSmall+x.ImageLarge, "evil") || x.Title == "untrusted" || x.ImageSmall == "" {
			t.Fatal("client fields trusted", x)
		}
		if source.Provider == "bangumi_character" && x.Work != "关联游戏" {
			t.Fatal("Bangumi relationship lost", x)
		}
		before := calls
		if _, err := s.contestCatalogEntry(request, source.Provider, source.ID); err != nil || calls != before {
			t.Fatal("detail cache missed", err)
		}
	}
	cookie := multiCookie(t, multiRequest(s, "login_local", `{"username":"reader","password":"multi-device-password"}`, nil))
	rules := contest.Defaults("moe")
	rules.Count = 4
	e := contest.Event{ID: contest.ID(), Slug: contest.ID(), Title: "图片持久化", Club: 1, Country: "china", Type: "moe", Status: "draft", Rules: rules, RoundSeconds: 60, NominationDeadline: time.Now().Unix() + 3600}
	if err := s.contestSave(context.Background(), &e, 0); err != nil {
		t.Fatal(err)
	}
	response := contestTestRequest(s, "POST", "events/"+e.ID+"/entries", map[string]any{"version": e.Version, "entry": map[string]any{"sources": []contest.Source{{Provider: "bangumi_character", ID: "42"}}, "image": "https://evil.invalid/a.jpg"}}, []*http.Cookie{cookie})
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	saved, err := s.contestLoad(context.Background(), e.ID)
	if err != nil || len(saved.Entries) != 1 || saved.Entries[0].ImageLarge == "" {
		t.Fatal("saved entry lost image", err)
	}
}

func TestContestCatalogCacheExpiryAndImageGuards(t *testing.T) {
	s := multiDeviceFixture(t, "super_admin")
	key := "search:bangumi:character:term:1"
	page := contestCatalogPage{Status: "empty", Items: []contestCatalogItem{}, Page: 1}
	s.contestCatalogCache(context.Background(), key, page)
	var got contestCatalogPage
	if !s.contestCatalogCached(context.Background(), key, &got) {
		t.Fatal("cache miss")
	}
	file := "cache/contests/" + contestHash("catalog-v3:"+s.bangumiAPIURL()+":"+s.cfg.VNDBAPIURL+":"+key) + ".json"
	if err := s.files.WriteJSONAtomic(context.Background(), file, map[string]any{"expires": time.Now().Unix() - 1, "data": page}); err != nil {
		t.Fatal(err)
	}
	if s.contestCatalogCached(context.Background(), key, &got) {
		t.Fatal("expired cache used")
	}
	for _, raw := range []string{"https://evil.invalid/a.jpg", "/api/image_proxy.php?url=https%3A%2F%2Fevil.invalid%2Fa.jpg", "https://lain.bgm.tv/img/no_icon_subject.png", "https://user@t.vndb.org/cv/a.jpg", "data:image/png,a", "https://t.vndb.org/not-an-image"} {
		if contestImage(raw) != "" {
			t.Fatal("unsafe/default image accepted", raw)
		}
	}
	if contestImage("http://lain.bgm.tv/pic/crt/m/a.jpg") == "" || contestImage("https://s.vndb.org/cv/1.jpg") == "" {
		t.Fatal("valid old image rejected")
	}
	row := map[string]any{"title": "Main", "titles": []any{map[string]any{"lang": "zh-Hant", "title": "繁體"}}}
	if contestVnTitle(row) != "繁體" {
		t.Fatal("traditional fallback")
	}
	delete(row, "titles")
	if contestVnTitle(row) != "Main" {
		t.Fatal("main fallback")
	}
}
