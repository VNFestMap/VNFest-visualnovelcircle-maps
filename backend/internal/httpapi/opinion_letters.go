package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

var opinionCategories = map[string]string{"communication": "交流与联络", "cooperation": "活动与合作", "rules": "规则与公开", "future": "未来发展", "other": "其他事项"}
var opinionStatuses = map[string]string{"pending": "待整理", "following": "跟进中", "resolved": "已处理", "deferred": "暂缓处理"}

type opinionInput struct {
	RequestID    string `json:"request_id"`
	Category     string `json:"category"`
	Title        string `json:"title"`
	Content      string `json:"content"`
	IdentityMode string `json:"identity_mode"`
	ClubName     string `json:"club_name"`
	Contact      string `json:"contact"`
}
type opinionRecord struct {
	ID           string  `json:"id"`
	SubmittedAt  string  `json:"submitted_at"`
	Category     string  `json:"category"`
	Title        string  `json:"title"`
	Content      string  `json:"content"`
	IdentityMode string  `json:"identity_mode"`
	UserID       *int64  `json:"user_id"`
	AccountName  *string `json:"account_name"`
	ClubName     string  `json:"club_name"`
	Contact      string  `json:"contact"`
	Status       string  `json:"status"`
	InternalNote string  `json:"internal_note"`
	UpdatedAt    string  `json:"updated_at"`
}

type opinionBucket struct {
	At    time.Time
	Count int
}
type opinionRetry struct {
	At     time.Time
	Digest [32]byte
	ID     string
}
type opinionMemory struct {
	sync.Mutex
	buckets map[string]opinionBucket
	retries map[string]opinionRetry
}

var opinionState = opinionMemory{buckets: map[string]opinionBucket{}, retries: map[string]opinionRetry{}}

func opinionRandomID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func opinionValidate(in *opinionInput) bool {
	in.Category = strings.TrimSpace(in.Category)
	in.Title = strings.TrimSpace(in.Title)
	in.Content = strings.TrimSpace(in.Content)
	in.ClubName = strings.TrimSpace(in.ClubName)
	in.Contact = strings.TrimSpace(in.Contact)
	if opinionCategories[in.Category] == "" || (in.IdentityMode != "anonymous" && in.IdentityMode != "signed") {
		return false
	}
	if len(in.RequestID) != 32 {
		return false
	}
	if _, err := hex.DecodeString(in.RequestID); err != nil {
		return false
	}
	for _, field := range []struct {
		text string
		max  int
	}{{in.Title, 120}, {in.Content, 10000}, {in.ClubName, 120}, {in.Contact, 120}} {
		if !feedbackTextValid(field.text, field.max) {
			return false
		}
	}
	return runeLength(in.Title) >= 2 && runeLength(in.Content) >= 10
}

func (s *Server) opinionLetters(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Referrer-Policy", "no-referrer")
	fail := func(code int, msg string) { writeJSONStatus(w, code, map[string]any{"success": false, "message": msg}) }
	uid, role := s.optionalSessionUser(r)
	if s.db == nil {
		fail(503, "意见信箱暂不可用，请稍后重试")
		return
	}
	// optionalSessionUser's compatibility behavior may return an ID for an
	// inactive account. This private channel requires an active account.
	if uid != nil {
		var active int
		if err := s.db.QueryRowContext(r.Context(), "SELECT 1 FROM users WHERE id=? AND status='active'", *uid).Scan(&active); err != nil {
			uid, role = nil, ""
		}
	}
	action := r.URL.Query().Get("action")
	if action == "session" && r.Method == http.MethodGet {
		if uid == nil {
			fail(401, "未登录")
			return
		}
		var name string
		if err := s.db.QueryRowContext(r.Context(), "SELECT COALESCE(NULLIF(nickname,''),username) FROM users WHERE id=?", *uid).Scan(&name); err != nil {
			fail(503, "账号信息暂不可用")
			return
		}
		writeJSON(w, map[string]any{"success": true, "name": name, "admin": role == "super_admin"})
		return
	}
	if action == "submit" {
		if r.Method != http.MethodPost {
			fail(405, "请求方法不允许")
			return
		}
		if !sameOrigin(r) {
			fail(403, "拒绝跨站写入请求")
			return
		}
		var in opinionInput
		if err := decodeJSON(r, &in, 64<<10); err != nil || !opinionValidate(&in) {
			fail(400, "请检查分类、署名方式和字数：标题 2–120 字，正文 10–10000 字，选填项最多 120 字")
			return
		}
		if in.IdentityMode == "signed" && uid == nil {
			fail(401, "账号署名需要先登录")
			return
		}
		var submitter int64
		if uid != nil {
			submitter = *uid
		}
		s.opinionSubmit(w, r, submitter, in)
		return
	}
	if uid == nil {
		fail(401, "请先登录")
		return
	}
	if role != "super_admin" {
		fail(403, "需要超级管理员权限")
		return
	}
	if action == "update" {
		if r.Method != http.MethodPost {
			fail(405, "请求方法不允许")
			return
		}
		if !sameOrigin(r) {
			fail(403, "拒绝跨站写入请求")
			return
		}
		var in struct {
			ID     string `json:"id"`
			Status string `json:"status"`
			Note   string `json:"internal_note"`
		}
		if err := decodeJSON(r, &in, 64<<10); err != nil || opinionStatuses[in.Status] == "" || !feedbackTextValid(in.Note, 10000) {
			fail(400, "状态或备注无效")
			return
		}
		result, err := s.db.ExecContext(r.Context(), "UPDATE opinion_letters SET status=?,internal_note=?,updated_at=? WHERE id=?", in.Status, in.Note, time.Now().UTC().Format(time.RFC3339Nano), in.ID)
		if err != nil {
			fail(503, "保存失败，请稍后重试")
			return
		}
		n, _ := result.RowsAffected()
		if n == 0 {
			fail(404, "未找到信件")
			return
		}
		s.opinionAudit(r, *uid, "update", in.ID)
		writeJSON(w, map[string]any{"success": true})
		return
	}
	if r.Method != http.MethodGet || (action != "list" && action != "detail" && action != "export") {
		fail(400, "未知操作")
		return
	}
	where, args, ok := opinionFilter(r)
	if !ok {
		fail(400, "筛选条件无效")
		return
	}
	if action == "detail" {
		where += " AND id=?"
		args = append(args, r.URL.Query().Get("id"))
	}
	query := `SELECT id,submitted_at,category,title,content,identity_mode,user_id,account_name,club_name,contact,status,internal_note,updated_at FROM opinion_letters WHERE ` + where + ` ORDER BY submitted_at DESC,id DESC`
	var total int
	page := boundedQueryInt(r, "page", 1, 1, 1000000)
	if action == "list" {
		if err := s.db.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM opinion_letters WHERE "+where, args...).Scan(&total); err != nil {
			fail(503, "读取失败，请稍后重试")
			return
		}
		query += " LIMIT 50 OFFSET ?"
		args = append(args, (page-1)*50)
	}
	rows, err := s.db.QueryContext(r.Context(), query, args...)
	if err != nil {
		fail(503, "读取失败，请稍后重试")
		return
	}
	records := []opinionRecord{}
	for rows.Next() {
		var v opinionRecord
		if err = rows.Scan(&v.ID, &v.SubmittedAt, &v.Category, &v.Title, &v.Content, &v.IdentityMode, &v.UserID, &v.AccountName, &v.ClubName, &v.Contact, &v.Status, &v.InternalNote, &v.UpdatedAt); err != nil {
			break
		}
		records = append(records, v)
	}
	scanErr := rows.Err()
	rows.Close()
	if err != nil || scanErr != nil {
		fail(503, "读取失败，请稍后重试")
		return
	}
	if action == "detail" && len(records) == 0 {
		fail(404, "未找到信件")
		return
	}
	if action == "export" {
		s.opinionAudit(r, *uid, "export", "")
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="vnfestcn-opinion-letters.csv"`)
		_, _ = w.Write([]byte("\xef\xbb\xbf"))
		cw := csv.NewWriter(w)
		_ = cw.Write([]string{"编号", "提交时间", "分类", "标题", "正文", "署名方式", "账号ID", "账号名称", "同好会", "联系方式", "状态", "内部备注", "更新时间"})
		for _, v := range records {
			id, name := "", ""
			if v.UserID != nil {
				id = fmt.Sprint(*v.UserID)
			}
			if v.AccountName != nil {
				name = *v.AccountName
			}
			cells := []string{v.ID, v.SubmittedAt, opinionCategories[v.Category], v.Title, v.Content, v.IdentityMode, id, name, v.ClubName, v.Contact, opinionStatuses[v.Status], v.InternalNote, v.UpdatedAt}
			for i := range cells {
				cells[i] = opinionCSVSafe(cells[i])
			}
			_ = cw.Write(cells)
		}
		cw.Flush()
		return
	}
	for _, v := range records {
		s.opinionAudit(r, *uid, "read", v.ID)
	}
	writeJSON(w, map[string]any{"success": true, "data": records, "total": total, "page": page})
}

func (s *Server) opinionSubmit(w http.ResponseWriter, r *http.Request, uid int64, in opinionInput) {
	fail := func(code int, msg string) { writeJSONStatus(w, code, map[string]any{"success": false, "message": msg}) }
	encoded, _ := json.Marshal(in)
	digest := sha256.Sum256(encoded)
	// Serialize duplicate attempts through commit; retries cannot race inserts.
	opinionState.Lock()
	defer opinionState.Unlock()
	now := time.Now()
	for k, v := range opinionState.buckets {
		if now.Sub(v.At) >= 10*time.Minute {
			delete(opinionState.buckets, k)
		}
	}
	for k, v := range opinionState.retries {
		if now.Sub(v.At) >= 24*time.Hour {
			delete(opinionState.retries, k)
		}
	}
	actorKey := fmt.Sprintf("u:%d", uid)
	if uid == 0 {
		actorKey = "ip:" + clientIP(r)
	}
	key := fmt.Sprintf("%p:%s:%s", s, actorKey, in.RequestID)
	if previous, ok := opinionState.retries[key]; ok {
		if previous.Digest != digest {
			fail(409, "此回执请求已使用，请重新发起投递")
			return
		}
		writeJSON(w, map[string]any{"success": true, "id": previous.ID})
		return
	}
	if len(opinionState.retries) >= 10000 {
		fail(503, "意见信箱繁忙，请稍后重试")
		return
	}
	keys := []string{fmt.Sprintf("ip:%p:%s", s, clientIP(r))}
	if uid != 0 {
		keys = append([]string{fmt.Sprintf("u:%p:%d", s, uid)}, keys...)
	}
	if len(opinionState.buckets)+2 > 10000 {
		fail(429, "提交过于频繁，请稍后重试")
		return
	}
	for i, k := range keys {
		b := opinionState.buckets[k]
		limit := 5
		if uid != 0 && i == 1 {
			limit = 30
		}
		if b.Count >= limit {
			w.Header().Set("Retry-After", "600")
			fail(429, "提交过于频繁，请 10 分钟后重试")
			return
		}
	}
	for _, k := range keys {
		b := opinionState.buckets[k]
		if b.At.IsZero() {
			b.At = now
		}
		b.Count++
		opinionState.buckets[k] = b
	}
	id, err := opinionRandomID()
	if err != nil {
		fail(503, "暂时无法投递，请稍后重试")
		return
	}
	var userID any
	var accountName any
	if in.IdentityMode == "signed" {
		var name string
		if err = s.db.QueryRowContext(r.Context(), "SELECT COALESCE(NULLIF(nickname,''),username) FROM users WHERE id=? AND status='active'", uid).Scan(&name); err != nil {
			fail(401, "登录已失效，请重新登录")
			return
		}
		userID = uid
		accountName = name
	}
	stamp := now.UTC().Format(time.RFC3339Nano)
	_, err = s.db.ExecContext(r.Context(), `INSERT INTO opinion_letters (id,submitted_at,category,title,content,identity_mode,user_id,account_name,club_name,contact,status,internal_note,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'pending','',?)`, id, stamp, in.Category, in.Title, in.Content, in.IdentityMode, userID, accountName, in.ClubName, in.Contact, stamp)
	if err != nil {
		fail(503, "投递未完成，请保留内容并重试")
		return
	}
	opinionState.retries[key] = opinionRetry{At: now, Digest: digest, ID: id}
	writeJSON(w, map[string]any{"success": true, "id": id})
}

func opinionFilter(r *http.Request) (string, []any, bool) {
	where := "1=1"
	args := []any{}
	for _, field := range []string{"category", "status", "identity_mode"} {
		value := r.URL.Query().Get(field)
		if value == "" {
			continue
		}
		if field == "category" && opinionCategories[value] == "" || field == "status" && opinionStatuses[value] == "" || field == "identity_mode" && value != "anonymous" && value != "signed" {
			return "", nil, false
		}
		where += " AND " + field + "=?"
		args = append(args, value)
	}
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" {
		if !feedbackTextValid(q, 120) {
			return "", nil, false
		}
		q = strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(q)
		where += " AND (title LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!')"
		args = append(args, "%"+q+"%", "%"+q+"%")
	}
	return where, args, true
}

func opinionCSVSafe(s string) string {
	trimmed := strings.TrimLeft(s, " \t\r\n\uFEFF")
	if strings.ContainsAny(s[:len(s)-len(trimmed)], "\t\r\n") || strings.HasPrefix(trimmed, "=") || strings.HasPrefix(trimmed, "+") || strings.HasPrefix(trimmed, "-") || strings.HasPrefix(trimmed, "@") {
		return "'" + s
	}
	return s
}

func (s *Server) opinionAudit(r *http.Request, uid int64, action, id string) {
	// Only the administrator, operation and receipt identifier enter this log.
	details, _ := json.Marshal(map[string]string{"letter_id": id})
	_, _ = s.db.ExecContext(r.Context(), `INSERT INTO audit_logs (user_id,action,target_type,details) VALUES (?,?,?,?)`, uid, "opinion_letter."+action, "opinion_letter", string(details))
}
