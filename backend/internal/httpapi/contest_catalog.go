package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/VNFestMap/galgame-community-map/backend/internal/contest"
)

const contestCatalogPageSize = 12

var contestCatalogSearchWait = 1800 * time.Millisecond

const contestCatalogProviderBudget = 13 * time.Second

var (
	contestSpoiler = regexp.MustCompile(`(?is)\[spoiler\].*?(?:\[/spoiler\]|$)`)
	contestMarkup  = regexp.MustCompile(`(?i)\[/?(?:url|b|i|u|s|quote|raw)(?:=[^\]\r\n]*)?\]`)
)

type contestCatalogWork struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}
type contestCatalogField struct {
	Label string `json:"label"`
	Value string `json:"value"`
}
type contestCatalogItem struct {
	contest.Entry
	Summary       string                `json:"summary,omitempty"`
	Aliases       []string              `json:"aliases,omitempty"`
	Works         []contestCatalogWork  `json:"works,omitempty"`
	Developers    []string              `json:"developers,omitempty"`
	Released      string                `json:"released,omitempty"`
	Fields        []contestCatalogField `json:"fields,omitempty"`
	RelatedStatus string                `json:"related_status,omitempty"`
}
type contestCatalogPage struct {
	Items   []contestCatalogItem `json:"items"`
	Status  string               `json:"status"`
	Page    int                  `json:"page"`
	HasMore bool                 `json:"has_more"`
}

func (s *Server) contestCatalogCached(ctx context.Context, key string, out any) bool {
	if s.files == nil {
		return false
	}
	var record struct {
		Expires int64           `json:"expires"`
		Data    json.RawMessage `json:"data"`
	}
	return s.files.ReadJSON(ctx, "cache/contests/"+contestHash("catalog-v6:"+s.bangumiAPIURL()+":"+s.cfg.VNDBAPIURL+":"+key)+".json", &record) == nil && record.Expires > time.Now().Unix() && json.Unmarshal(record.Data, out) == nil
}
func (s *Server) contestCatalogCache(ctx context.Context, key string, data any) {
	if s.files != nil {
		_ = s.files.WriteJSONAtomic(ctx, "cache/contests/"+contestHash("catalog-v6:"+s.bangumiAPIURL()+":"+s.cfg.VNDBAPIURL+":"+key)+".json", map[string]any{"expires": time.Now().Add(5 * time.Minute).Unix(), "data": data})
	}
}

func contestSourceID(provider, id string) (string, bool) {
	prefix := ""
	switch provider {
	case "bangumi_character", "bangumi_subject":
	case "vndb_character":
		prefix = "c"
	case "vndb_vn":
		prefix = "v"
	default:
		return "", false
	}
	raw := id
	if prefix != "" {
		if !strings.HasPrefix(id, prefix) {
			return "", false
		}
		raw = strings.TrimPrefix(id, prefix)
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		return "", false
	}
	return prefix + strconv.FormatInt(n, 10), true
}
func contestSourceLink(provider, id string) string {
	switch provider {
	case "bangumi_character":
		return "https://bgm.tv/character/" + id
	case "bangumi_subject":
		return "https://bgm.tv/subject/" + id
	default:
		return "https://vndb.org/" + id
	}
}
func contestImages(item *contestCatalogItem, small, medium, large string) {
	firstValid := func(values ...string) string {
		for _, value := range values {
			if image := contestImage(value); image != "" {
				return image
			}
		}
		return ""
	}
	item.ImageSmall = firstValid(small, medium, large)
	item.Image = firstValid(medium, large, small)
	item.ImageLarge = firstValid(large, medium, small)
}
func contestVnTitle(row map[string]any) string {
	for _, language := range []string{"zh-Hans", "zh-Hant", "zh", "ja"} {
		for _, value := range anySlice(row["titles"]) {
			if title, ok := value.(map[string]any); ok && stringValue(title["lang"]) == language && strings.TrimSpace(stringValue(title["title"])) != "" {
				return stringValue(title["title"])
			}
		}
	}
	return stringValue(row["title"])
}
func contestUniqueStrings(values []string, limit int) []string {
	result := []string{}
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" && !seen[value] {
			seen[value] = true
			result = append(result, value)
			if len(result) >= limit {
				break
			}
		}
	}
	return result
}
func contestCatalogAddField(item *contestCatalogItem, label, value string) {
	if value = strings.TrimSpace(value); value != "" {
		item.Fields = append(item.Fields, contestCatalogField{Label: label, Value: value})
	}
}
func contestPlainText(raw string) string {
	cleaned := contestSpoiler.ReplaceAllString(raw, "")
	cleaned = contestMarkup.ReplaceAllString(cleaned, "")
	return strings.TrimSpace(cleaned)
}
func contestScalarText(value any) string {
	switch item := value.(type) {
	case string:
		return strings.TrimSpace(item)
	case float64:
		return strconv.FormatFloat(item, 'f', -1, 64)
	case float32:
		return strconv.FormatFloat(float64(item), 'f', -1, 32)
	case int:
		return strconv.Itoa(item)
	case int64:
		return strconv.FormatInt(item, 10)
	}
	return ""
}
func contestFloatValue(value any) float64 {
	switch item := value.(type) {
	case float64:
		return item
	case float32:
		return float64(item)
	case int:
		return float64(item)
	case int64:
		return float64(item)
	case string:
		parsed, _ := strconv.ParseFloat(strings.TrimSpace(item), 64)
		return parsed
	}
	return 0
}
func contestBangumiInfoboxValue(value any) string {
	if text, ok := value.(string); ok {
		return strings.TrimSpace(text)
	}
	parts := []string{}
	for _, entry := range anySlice(value) {
		row, ok := entry.(map[string]any)
		if !ok {
			continue
		}
		if text := firstNonEmpty(stringValue(row["v"]), stringValue(row["value"])); text != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " / ")
}
func contestBangumiInfoboxFields(row map[string]any) map[string]string {
	fields := map[string]string{}
	for _, entry := range anySlice(row["infobox"]) {
		field, ok := entry.(map[string]any)
		if !ok {
			continue
		}
		key := strings.TrimSpace(stringValue(field["key"]))
		if key == "" {
			continue
		}
		if _, exists := fields[key]; !exists {
			if value := contestBangumiInfoboxValue(field["value"]); value != "" {
				fields[key] = value
			}
		}
	}
	return fields
}
func contestBangumiGender(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "male", "男":
		return "男"
	case "female", "女":
		return "女"
	case "other", "其他":
		return "其他"
	}
	return strings.TrimSpace(value)
}
func contestBangumiBirthday(row map[string]any) string {
	year, month, day := int64Value(row["birth_year"]), int64Value(row["birth_mon"]), int64Value(row["birth_day"])
	if month < 1 || month > 12 || day < 1 || day > 31 {
		return ""
	}
	if year > 0 {
		return fmt.Sprintf("%d年%d月%d日", year, month, day)
	}
	return fmt.Sprintf("%d月%d日", month, day)
}
func contestBloodType(value string) string {
	normalized := strings.ToUpper(strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(value), "型")))
	switch normalized {
	case "A", "B", "AB", "O":
		return normalized + "型"
	}
	return strings.TrimSpace(value)
}

var contestVndbGenderNames = map[string]string{
	"m": "男",
	"f": "女",
	"b": "双性",
	"n": "无性别",
	"o": "其他",
	"a": "不明确",
}

func contestVndbGender(row map[string]any) string {
	for _, key := range []string{"gender", "sex"} {
		for _, code := range stringSlice(row[key], 2) {
			if label := contestVndbGenderNames[strings.ToLower(strings.TrimSpace(code))]; label != "" {
				return label
			}
		}
	}
	return ""
}
func contestVndbBirthday(row map[string]any) string {
	values := anySlice(row["birthday"])
	if len(values) >= 2 {
		month, day := int64Value(values[0]), int64Value(values[1])
		if month >= 1 && month <= 12 && day >= 1 && day <= 31 {
			return fmt.Sprintf("%d月%d日", month, day)
		}
	}
	return contestScalarText(row["birthday"])
}
func contestDisplayCodes(codes []string, labels map[string]string) string {
	names := make([]string, 0, len(codes))
	for _, code := range codes {
		name := strings.TrimSpace(labels[code])
		if name == "" {
			name = strings.TrimSpace(code)
		}
		if name != "" {
			names = append(names, name)
		}
	}
	return strings.Join(contestUniqueStrings(names, 32), " / ")
}

var contestVndbPlatformNames = map[string]string{
	"win": "Windows", "mac": "macOS", "lin": "Linux", "and": "Android", "ios": "iOS",
	"web": "网页", "swi": "Nintendo Switch", "ps4": "PS4", "ps5": "PS5", "psv": "PS Vita",
	"psp": "PSP", "drc": "Dreamcast", "ps2": "PS2", "ps3": "PS3",
}
var contestVndbLanguageNames = map[string]string{
	"ja": "日语", "en": "英语", "zh": "中文", "zh-Hans": "简体中文", "zh-Hant": "繁体中文",
	"ko": "韩语", "fr": "法语", "de": "德语", "es": "西班牙语", "ru": "俄语",
}

func contestBangumiItem(kind string, row map[string]any) (contestCatalogItem, bool) {
	if kind == "work" && int64Value(row["type"]) != 4 {
		return contestCatalogItem{}, false
	}
	provider := "bangumi_character"
	if kind == "work" {
		provider = "bangumi_subject"
	}
	id, valid := contestSourceID(provider, strconv.FormatInt(int64Value(row["id"]), 10))
	if !valid {
		return contestCatalogItem{}, false
	}
	infobox := contestBangumiInfoboxFields(row)
	title := firstNonEmpty(stringValue(row["name_cn"]), stringValue(row["name"]))
	if kind == "character" {
		title = firstNonEmpty(stringValue(row["name_cn"]), infobox["简体中文名"], stringValue(row["name"]))
	}
	item := contestCatalogItem{
		Entry: contest.Entry{
			Title: title, Original: stringValue(row["name"]),
			Sources: []contest.Source{{Provider: provider, ID: id, URL: contestSourceLink(provider, id)}},
		},
		Summary:  contestPlainText(stringValue(row["summary"])),
		Released: stringValue(row["date"]),
	}
	images, _ := row["images"].(map[string]any)
	contestImages(&item, firstNonEmpty(stringValue(images["small"]), stringValue(images["grid"])), firstNonEmpty(stringValue(images["medium"]), stringValue(images["common"])), stringValue(images["large"]))
	aliases := stringSlice(row["aliases"], 8)
	for _, value := range anySlice(row["infobox"]) {
		if field, ok := value.(map[string]any); ok && stringValue(field["key"]) == "别名" {
			if alias, ok := field["value"].(string); ok {
				aliases = append(aliases, alias)
			}
			for _, value := range anySlice(field["value"]) {
				if alias, ok := value.(map[string]any); ok {
					aliases = append(aliases, stringValue(alias["v"]))
				}
			}
		}
	}
	item.Aliases = contestUniqueStrings(aliases, 8)
	if kind == "work" {
		contestCatalogAddField(&item, "发行日期", item.Released)
		for _, key := range []string{"平台", "游戏类型", "开发", "发行", "剧本", "原画", "音乐"} {
			contestCatalogAddField(&item, key, infobox[key])
		}
		if rating, ok := row["rating"].(map[string]any); ok {
			if score := contestFloatValue(rating["score"]); score > 0 {
				contestCatalogAddField(&item, "Bangumi 评分", fmt.Sprintf("%.1f / 10", score))
			}
		}
	} else {
		gender := firstNonEmpty(infobox["性别"], contestBangumiGender(stringValue(row["gender"])))
		birthday := firstNonEmpty(infobox["生日"], contestBangumiBirthday(row))
		blood := firstNonEmpty(infobox["血型"], contestBloodType(contestScalarText(row["blood_type"])))
		contestCatalogAddField(&item, "性别", gender)
		contestCatalogAddField(&item, "生日", birthday)
		contestCatalogAddField(&item, "血型", blood)
		contestCatalogAddField(&item, "身高", infobox["身高"])
		contestCatalogAddField(&item, "体重", infobox["体重"])
	}
	return item, strings.TrimSpace(item.Title) != ""
}
func contestVndbItem(kind string, row map[string]any) (contestCatalogItem, bool) {
	provider := "vndb_character"
	if kind == "work" {
		provider = "vndb_vn"
	}
	id, valid := contestSourceID(provider, stringValue(row["id"]))
	if !valid {
		return contestCatalogItem{}, false
	}
	item := contestCatalogItem{
		Entry:    contest.Entry{Sources: []contest.Source{{Provider: provider, ID: id, URL: contestSourceLink(provider, id)}}},
		Aliases:  contestUniqueStrings(stringSlice(row["aliases"], 8), 8),
		Summary:  contestPlainText(stringValue(row["description"])),
		Released: stringValue(row["released"]),
	}
	if kind == "work" {
		item.Title = contestVnTitle(row)
		item.Original = firstNonEmpty(stringValue(row["alttitle"]), stringValue(row["title"]))
		for _, value := range anySlice(row["developers"]) {
			if developer, ok := value.(map[string]any); ok {
				item.Developers = append(item.Developers, stringValue(developer["name"]))
			}
		}
		item.Developers = contestUniqueStrings(item.Developers, 3)
		contestCatalogAddField(&item, "首次发行", item.Released)
		contestCatalogAddField(&item, "平台", contestDisplayCodes(stringSlice(row["platforms"], 32), contestVndbPlatformNames))
		contestCatalogAddField(&item, "可用语言", contestDisplayCodes(stringSlice(row["languages"], 32), contestVndbLanguageNames))
		contestCatalogAddField(&item, "开发", strings.Join(item.Developers, " / "))
		if minutes := int64Value(row["length_minutes"]); minutes > 0 {
			contestCatalogAddField(&item, "平均游玩时长", fmt.Sprintf("%d 分钟", minutes))
		}
		if rating := contestFloatValue(row["rating"]); rating > 0 {
			contestCatalogAddField(&item, "VNDB 评分", fmt.Sprintf("%.1f / 10", rating/10))
		}
	} else {
		item.Original = strings.TrimSpace(stringValue(row["original"]))
		item.Title = firstNonEmpty(item.Original, stringValue(row["name"]))
		if name := stringValue(row["name"]); name != item.Title {
			item.Aliases = contestUniqueStrings(append([]string{name}, item.Aliases...), 9)
		}
		seen := map[string]bool{}
		for _, value := range anySlice(row["vns"]) {
			if work, ok := value.(map[string]any); ok && int64Value(work["spoiler"]) == 0 {
				workID, valid := contestSourceID("vndb_vn", stringValue(work["id"]))
				if valid && !seen[workID] {
					seen[workID] = true
					item.Works = append(item.Works, contestCatalogWork{ID: workID, Title: contestVnTitle(work), URL: contestSourceLink("vndb_vn", workID)})
					if len(item.Works) >= 5 {
						break
					}
				}
			}
		}
		contestCatalogAddField(&item, "性别", contestVndbGender(row))
		contestCatalogAddField(&item, "生日", contestVndbBirthday(row))
		if age := int64Value(row["age"]); age > 0 {
			contestCatalogAddField(&item, "年龄", fmt.Sprintf("%d 岁", age))
		}
		if height := int64Value(row["height"]); height > 0 {
			contestCatalogAddField(&item, "身高", fmt.Sprintf("%d cm", height))
		}
		if weight := int64Value(row["weight"]); weight > 0 {
			contestCatalogAddField(&item, "体重", fmt.Sprintf("%d kg", weight))
		}
		contestCatalogAddField(&item, "血型", contestBloodType(contestScalarText(row["blood_type"])))
	}
	if len(item.Works) > 0 {
		item.Work = item.Works[0].Title
	}
	image, _ := row["image"].(map[string]any)
	contestImages(&item, stringValue(image["thumbnail"]), stringValue(image["url"]), stringValue(image["url"]))
	return item, strings.TrimSpace(item.Title) != ""
}
func contestVndbCatalogFields(kind string) string {
	if kind == "work" {
		return "title,alttitle,titles.lang,titles.title,aliases,image.url,image.thumbnail,developers.name,released,description,platforms,languages,length_minutes,rating"
	}
	// Character images explicitly do not support thumbnail fields in Kana.
	return "name,original,aliases,description,gender,sex,birthday,age,height,weight,blood_type,image.url,vns.id,vns.title,vns.titles.lang,vns.titles.title,vns.spoiler"
}
func (s *Server) contestCatalogProvider(r *http.Request, provider, kind, keyword string, page int) contestCatalogPage {
	key := fmt.Sprintf("search:%s:%s:%s:%d", provider, kind, strings.ToLower(keyword), page)
	result := contestCatalogPage{Items: []contestCatalogItem{}, Page: page, Status: "upstream_error"}
	if s.contestCatalogCached(r.Context(), key, &result) {
		return result
	}
	var rows []any
	if provider == "bangumi" {
		path := "/v0/search/characters"
		payload := map[string]any{"keyword": keyword}
		if kind == "work" {
			path = "/v0/search/subjects"
			payload["filter"] = map[string]any{"type": []int{4}}
		}
		status, raw, err := s.bangumiRequest(r, http.MethodPost, fmt.Sprintf("%s%s?limit=%d&offset=%d", s.bangumiAPIURL(), path, contestCatalogPageSize, (page-1)*contestCatalogPageSize), "", payload)
		if err != nil || status != 200 {
			result.Status = contestSourceFailure(status, err)
			return result
		}
		var doc map[string]any
		if json.Unmarshal(raw, &doc) != nil {
			result.Status = "parse_error"
			return result
		}
		var ok bool
		rows, ok = doc["data"].([]any)
		if !ok {
			result.Status = "parse_error"
			return result
		}
		if total, ok := doc["total"]; ok {
			result.HasMore = int64(page*contestCatalogPageSize) < int64Value(total)
		} else {
			result.HasMore = len(rows) == contestCatalogPageSize
		}
		for _, value := range rows {
			if row, ok := value.(map[string]any); ok {
				if item, valid := contestBangumiItem(kind, row); valid {
					result.Items = append(result.Items, item)
				}
			}
		}
	} else {
		endpoint := "character"
		if kind == "work" {
			endpoint = "vn"
		}
		response := s.vndbRequest(r.Context(), endpoint, map[string]any{"filters": []any{"search", "=", keyword}, "fields": contestVndbCatalogFields(kind), "results": contestCatalogPageSize, "page": page, "sort": "searchrank"})
		if response.Err != nil || response.Status != 200 || response.Data == nil {
			result.Status = contestSourceFailure(response.Status, response.Err)
			return result
		}
		var ok bool
		rows, ok = response.Data["results"].([]any)
		if !ok {
			result.Status = "parse_error"
			return result
		}
		result.HasMore, _ = response.Data["more"].(bool)
		for _, value := range rows {
			if row, ok := value.(map[string]any); ok {
				if item, valid := contestVndbItem(kind, row); valid {
					result.Items = append(result.Items, item)
				}
			}
		}
	}
	result.Status = "ok"
	if len(result.Items) == 0 {
		result.Status = "empty"
		if len(rows) > 0 {
			result.Status = "parse_error"
		}
	}
	if result.Status == "ok" || result.Status == "empty" {
		s.contestCatalogCache(r.Context(), key, result)
	}
	return result
}
func (s *Server) contestCatalog(w http.ResponseWriter, r *http.Request) {
	keyword := strings.TrimSpace(r.URL.Query().Get("keyword"))
	kind := r.URL.Query().Get("type")
	provider := r.URL.Query().Get("provider")
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		var err error
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 || page > 100 {
			contestError(w, 400, "invalid_page", fmt.Errorf("页码无效"))
			return
		}
	}
	if keyword == "" || len(keyword) > 120 || (kind != "character" && kind != "work") || (provider != "" && provider != "bangumi" && provider != "vndb") {
		contestError(w, 400, "invalid_search", fmt.Errorf("请输入关键词并选择有效来源"))
		return
	}
	sources := []string{"bangumi", "vndb"}
	if provider != "" {
		sources = []string{provider}
	}
	type providerResult struct {
		source string
		page   contestCatalogPage
	}
	results := make(chan providerResult, len(sources))
	base := r.Clone(context.WithoutCancel(r.Context()))
	for _, source := range sources {
		go func(source string) {
			ctx, cancel := context.WithTimeout(base.Context(), contestCatalogProviderBudget)
			defer cancel()
			results <- providerResult{
				source: source,
				page:   s.contestCatalogProvider(base.Clone(ctx), source, kind, keyword, page),
			}
		}(source)
	}
	received := make(map[string]contestCatalogPage, len(sources))
	timer := time.NewTimer(contestCatalogSearchWait)
	defer timer.Stop()
collect:
	for len(received) < len(sources) {
		select {
		case result := <-results:
			received[result.source] = result.page
		case <-timer.C:
			break collect
		case <-r.Context().Done():
			break collect
		}
	}
	items := []contestCatalogItem{}
	states := map[string]string{}
	pagination := map[string]any{}
	for _, source := range sources {
		result, ok := received[source]
		if !ok {
			result = contestCatalogPage{Items: []contestCatalogItem{}, Status: "timeout", Page: page}
		}
		items = append(items, result.Items...)
		states[source] = result.Status
		pagination[source] = map[string]any{"page": result.Page, "has_more": result.HasMore}
	}
	contestOK(w, map[string]any{"items": items, "sources": states, "pagination": pagination})
}
func (s *Server) contestCatalogEntry(r *http.Request, provider, rawID string) (contestCatalogItem, error) {
	id, valid := contestSourceID(provider, rawID)
	if !valid {
		return contestCatalogItem{}, fmt.Errorf("来源条目无效")
	}
	key := "detail:v5:" + provider + ":" + id
	var item contestCatalogItem
	if s.contestCatalogCached(r.Context(), key, &item) {
		return item, nil
	}
	kind := "character"
	if provider == "bangumi_subject" || provider == "vndb_vn" {
		kind = "work"
	}
	if strings.HasPrefix(provider, "bangumi_") {
		path := "/v0/characters/"
		if kind == "work" {
			path = "/v0/subjects/"
		}
		status, raw, err := s.bangumiRequest(r, http.MethodGet, s.bangumiAPIURL()+path+id, "", nil)
		var row map[string]any
		if err != nil || status != 200 || json.Unmarshal(raw, &row) != nil {
			return item, fmt.Errorf("暂时无法核验 Bangumi 条目")
		}
		if kind == "work" && int64Value(row["type"]) != 4 {
			return item, fmt.Errorf("请选择游戏作品")
		}
		item, valid = contestBangumiItem(kind, row)
		if !valid || item.Sources[0].ID != id {
			return item, fmt.Errorf("来源条目不存在")
		}
		if kind == "character" {
			status, raw, err = s.bangumiRequest(r, http.MethodGet, s.bangumiAPIURL()+path+id+"/subjects", "", nil)
			var related []map[string]any
			if err == nil && status == 200 && json.Unmarshal(raw, &related) == nil {
				seen := map[string]bool{}
				for _, work := range related {
					workID, ok := contestSourceID("bangumi_subject", strconv.FormatInt(int64Value(work["id"]), 10))
					if ok && int64Value(work["type"]) == 4 && !seen[workID] {
						seen[workID] = true
						item.Works = append(item.Works, contestCatalogWork{ID: workID, Title: firstNonEmpty(stringValue(work["name_cn"]), stringValue(work["name"])), URL: contestSourceLink("bangumi_subject", workID)})
						if len(item.Works) >= 5 {
							break
						}
					}
				}
				if len(item.Works) > 0 {
					item.Work = item.Works[0].Title
				}
			} else {
				item.RelatedStatus = "unavailable"
			}
		}
	} else {
		fields := contestVndbCatalogFields(kind)
		endpoint := "character"
		if kind == "work" {
			endpoint = "vn"
		}
		response := s.vndbRequest(r.Context(), endpoint, map[string]any{"filters": []any{"id", "=", id}, "fields": fields, "results": 1})
		if response.Err != nil || response.Status != 200 || response.Data == nil {
			return item, fmt.Errorf("暂时无法核验 VNDB 条目")
		}
		rows := anySlice(response.Data["results"])
		if len(rows) != 1 {
			return item, fmt.Errorf("来源条目不存在")
		}
		row, ok := rows[0].(map[string]any)
		if !ok {
			return item, fmt.Errorf("来源响应无效")
		}
		item, valid = contestVndbItem(kind, row)
		if !valid || item.Sources[0].ID != id {
			return item, fmt.Errorf("来源条目不存在")
		}
	}
	// Incomplete relationship information can be retried without caching failure.
	if item.RelatedStatus == "" {
		s.contestCatalogCache(r.Context(), key, item)
	}
	return item, nil
}
func (s *Server) contestCatalogDetail(w http.ResponseWriter, r *http.Request, parts []string) {
	if len(parts) != 4 {
		contestError(w, 404, "not_found", fmt.Errorf("条目不存在"))
		return
	}
	if _, ok := contestSourceID(parts[2], parts[3]); !ok {
		contestError(w, 400, "invalid_source", fmt.Errorf("来源条目无效"))
		return
	}
	item, err := s.contestCatalogEntry(r, parts[2], parts[3])
	if err != nil {
		contestError(w, 502, "source_unavailable", err)
		return
	}
	contestOK(w, item)
}

// Canonicalize every image path, including already-proxied old records.
func contestImage(raw string) string {
	if strings.HasPrefix(raw, "/api/image_proxy.php?") {
		parsed, err := url.Parse(raw)
		if err != nil {
			return ""
		}
		raw = parsed.Query().Get("url")
	}
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.User != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return ""
	}
	host := strings.ToLower(parsed.Hostname())
	if host != "lain.bgm.tv" && host != "t.vndb.org" && host != "s.vndb.org" {
		return ""
	}
	parsed.Scheme = "https"
	if _, valid := allowedImageURL(parsed.String()); !valid {
		return ""
	}
	return "/api/image_proxy.php?url=" + url.QueryEscape(parsed.String())
}
