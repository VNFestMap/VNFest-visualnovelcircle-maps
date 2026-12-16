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
			w.Write([]byte(`{"total":30,"data":[{"id":42,"name":"Original","name_cn":"角色","summary":"[b]角色简介[/b]","gender":"female","birth_mon":2,"birth_day":3,"blood_type":"O","infobox":[{"key":"简体中文名","value":"角色"},{"key":"性别","value":"女"},{"key":"生日","value":"2月3日"},{"key":"血型","value":"O型"},{"key":"身高","value":"159cm"},{"key":"体重","value":"47kg"}],"images":{"small":"http://lain.bgm.tv/pic/crt/s/a.jpg","medium":"http://lain.bgm.tv/pic/crt/m/a.jpg","large":"http://lain.bgm.tv/pic/crt/l/a.jpg"}}]}`))
		case "/v0/search/subjects":
			w.Write([]byte(`{"total":1,"data":[{"id":43,"type":4,"name":"Game","summary":"作品简介","date":"2020-01-01","images":{"medium":"http://lain.bgm.tv/pic/cover/m/b.jpg"},"infobox":[{"key":"平台","value":"PC"},{"key":"开发","value":[{"v":"开发商A"},{"v":"开发商B"}]}],"rating":{"score":7.8}}]}`))
		case "/v0/characters/42":
			w.Write([]byte(`{"id":42,"name":"Original","summary":"[b]角色简介[/b]","gender":"female","birth_mon":2,"birth_day":3,"blood_type":"O","infobox":[{"key":"简体中文名","value":"角色"},{"key":"性别","value":"女"},{"key":"生日","value":"2月3日"},{"key":"血型","value":"O型"},{"key":"身高","value":"159cm"},{"key":"体重","value":"47kg"}],"images":{"small":"http://lain.bgm.tv/pic/crt/s/a.jpg","medium":"http://lain.bgm.tv/pic/crt/m/a.jpg","large":"http://lain.bgm.tv/pic/crt/l/a.jpg"}}`))
		case "/v0/characters/42/subjects":
			w.Write([]byte(`[{"id":43,"type":4,"name":"Game","name_cn":"关联游戏"}]`))
		case "/v0/subjects/43":
			w.Write([]byte(`{"id":43,"type":4,"name":"Game","summary":"作品简介","date":"2020-01-01","images":{"medium":"http://lain.bgm.tv/pic/cover/m/b.jpg"},"infobox":[{"key":"平台","value":"PC"},{"key":"开发","value":[{"v":"开发商A"},{"v":"开发商B"}]}],"rating":{"score":7.8}}`))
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
				w.Write([]byte(`{"more":true,"results":[{"id":"c9","name":"VN Character","original":"原名","aliases":["别名"],"description":"[b]角色简介[/b][spoiler]隐藏[/spoiler]","gender":["f","f"],"birthday":[5,1],"age":17,"height":154,"weight":42,"blood_type":"o","image":{"url":"https://t.vndb.org/ch/9.jpg"},"vns":[{"id":"v10","title":"Game","titles":[{"lang":"zh-Hans","title":"关联游戏"}],"spoiler":0},{"id":"v11","title":"Spoiler","spoiler":2}]}]}`))
			} else {
				w.Write([]byte(`{"more":true,"results":[{"id":"v10","title":"Game","description":"[b]作品简介[/b][spoiler]hidden[/spoiler]","alttitle":"原作名","titles":[{"lang":"zh-Hant","title":"繁體名稱"},{"lang":"zh-Hans","title":"简体名称"}],"developers":[{"name":"开发商"}],"released":"2020-01-01","platforms":["win","web"],"languages":["en","ja","zh-Hans"],"length_minutes":905,"rating":75,"image":{"thumbnail":"https://t.vndb.org/cv.t/10.jpg","url":"https://t.vndb.org/cv/10.jpg"}}]}`))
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
		if pair.provider == "bangumi" && pair.kind == "work" && (len(item.Fields) != 4 || item.Fields[0].Label != "发行日期" || item.Fields[3].Value != "7.8 / 10") {
			t.Fatalf("lost bangumi detail fields: %+v", item.Fields)
		}
		if pair.provider == "bangumi" && pair.kind == "character" && (item.Title != "角色" || item.Summary != "角色简介" || len(item.Fields) != 5 || item.Fields[2].Value != "O型") {
			t.Fatalf("lost bangumi character fields: %+v %q", item, item.Summary)
		}
		if pair.provider == "vndb" && pair.kind == "work" && (len(item.Fields) != 6 || item.Fields[1].Value != "Windows / 网页" || item.Fields[2].Value != "英语 / 日语 / 简体中文" || item.Fields[4].Value != "905 分钟" || item.Fields[5].Value != "7.5 / 10") {
			t.Fatalf("lost VNDB detail fields: %+v", item.Fields)
		}
		if pair.provider == "vndb" && pair.kind == "character" && (item.Summary != "角色简介" || len(item.Fields) != 6 || item.Fields[0].Value != "女" || item.Fields[1].Value != "5月1日" || item.Fields[5].Value != "O型") {
			t.Fatalf("lost VNDB character fields: %+v %q", item, item.Summary)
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
		if source.Provider == "bangumi_character" && x.Title != "角色" {
			t.Fatalf("Bangumi infobox Chinese name lost: %+v", x)
		}
		before := calls
		detail, err := s.contestCatalogEntry(request, source.Provider, source.ID)
		if (source.Provider == "vndb_vn" || source.Provider == "bangumi_subject") && detail.Summary != "作品简介" {
			t.Fatalf("unexpected work summary for %s: %q", source.Provider, detail.Summary)
		}
		if source.Provider == "bangumi_character" && (detail.Summary != "角色简介" || len(detail.Fields) != 5) {
			t.Fatalf("lost Bangumi character detail: %+v %q", detail, detail.Summary)
		}
		if source.Provider == "vndb_character" && (detail.Summary != "角色简介" || len(detail.Fields) != 6 || detail.Fields[2].Value != "17 岁" || detail.Fields[3].Value != "154 cm" || detail.Fields[5].Value != "O型") {
			t.Fatalf("lost VNDB character detail: %+v %q", detail, detail.Summary)
		}
		if err != nil || calls != before {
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
	file := "cache/contests/" + contestHash("catalog-v6:"+s.bangumiAPIURL()+":"+s.cfg.VNDBAPIURL+":"+key) + ".json"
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

func TestContestCatalogQueriesProvidersConcurrently(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(300 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v0/search/subjects":
			w.Write([]byte(`{"total":1,"data":[{"id":43,"name":"Bangumi 作品","type":4,"images":{"medium":"https://lain.bgm.tv/pic/cover/m/a.jpg"}}]}`))
		case "/vn":
			w.Write([]byte(`{"results":[{"id":"v10","title":"VNDB 作品","image":{"url":"https://t.vndb.org/cv/10.jpg"}}]}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL
	s.cfg.VNDBAPIURL = upstream.URL
	previousWait := contestCatalogSearchWait
	contestCatalogSearchWait = 2 * time.Second
	defer func() { contestCatalogSearchWait = previousWait }()

	started := time.Now()
	res := contestTestRequest(s, "GET", "catalog/search?type=work&keyword=parallel", nil, nil)
	elapsed := time.Since(started)
	if res.Code != 200 {
		t.Fatal(res.Body.String())
	}
	if elapsed >= 540*time.Millisecond {
		t.Fatalf("providers were not queried concurrently: %s", elapsed)
	}
	var doc struct {
		Data struct {
			Items   []contestCatalogItem `json:"items"`
			Sources map[string]string    `json:"sources"`
		} `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Data.Items) != 2 || doc.Data.Sources["bangumi"] != "ok" || doc.Data.Sources["vndb"] != "ok" {
		t.Fatalf("unexpected combined response: %s", res.Body.String())
	}
	if doc.Data.Items[0].Sources[0].Provider != "bangumi_subject" || doc.Data.Items[1].Sources[0].Provider != "vndb_vn" {
		t.Fatalf("provider order changed: %+v", doc.Data.Items)
	}
}

func TestContestCatalogReturnsAvailableProviderBeforeSlowSource(t *testing.T) {
	t.Setenv("VNFEST_CONTESTS_ENABLED", "true")
	s := multiDeviceFixture(t, "super_admin")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v0/search/subjects":
			time.Sleep(600 * time.Millisecond)
			w.Write([]byte(`{"total":1,"data":[{"id":43,"name":"Slow","type":4}]}`))
		case "/vn":
			w.Write([]byte(`{"results":[{"id":"v10","title":"Fast VNDB","image":{"url":"https://t.vndb.org/cv/10.jpg"}}]}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer upstream.Close()
	s.cfg.BangumiAPIURL = upstream.URL
	s.cfg.VNDBAPIURL = upstream.URL
	previousWait := contestCatalogSearchWait
	contestCatalogSearchWait = 70 * time.Millisecond
	defer func() { contestCatalogSearchWait = previousWait }()

	started := time.Now()
	res := contestTestRequest(s, "GET", "catalog/search?type=work&keyword=soft-deadline", nil, nil)
	elapsed := time.Since(started)
	if res.Code != 200 {
		t.Fatal(res.Body.String())
	}
	if elapsed >= 350*time.Millisecond {
		t.Fatalf("slow provider held the response: %s", elapsed)
	}
	var doc struct {
		Data struct {
			Items   []contestCatalogItem `json:"items"`
			Sources map[string]string    `json:"sources"`
		} `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Data.Sources["bangumi"] != "timeout" || doc.Data.Sources["vndb"] != "ok" || len(doc.Data.Items) != 1 || doc.Data.Items[0].Title != "Fast VNDB" {
		t.Fatalf("partial response mismatch: %s", res.Body.String())
	}
	// Allow the bounded background provider call to finish and populate its cache.
	time.Sleep(650 * time.Millisecond)
}
