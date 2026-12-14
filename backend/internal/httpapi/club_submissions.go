package httpapi

import (
	"errors"
	"net/http"
	"os"
	"time"
)

const clubSubmissionsFile = "submissions.json"

func (s *Server) submit(w http.ResponseWriter, r *http.Request) {
	s.submissionHeaders(w, "GET, POST, PUT, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method == http.MethodPost || r.Method == http.MethodPut {
		s.jsonMu.Lock()
		defer s.jsonMu.Unlock()
	}
	action := r.URL.Query().Get("action")
	switch {
	case r.Method == http.MethodGet && action == "read":
		if !s.requireAdmin(w, r) {
			return
		}
		rows, err := s.readClubSubmissions(r)
		if err != nil {
			clubSubmissionError(w, http.StatusInternalServerError, "无法读取同好会申请")
			return
		}
		writeJSON(w, rows)
	case r.Method == http.MethodPut && action == "save":
		s.reviewClubSubmission(w, r)
	case r.Method == http.MethodPost && action == "":
		s.addClubSubmission(w, r)
	default:
		clubSubmissionError(w, http.StatusMethodNotAllowed, "不支持的请求方法")
	}
}

func (s *Server) readClubSubmissions(r *http.Request) ([]map[string]any, error) {
	rows := []map[string]any{}
	if s.files == nil {
		return nil, errors.New("file store unavailable")
	}
	if err := s.files.ReadJSON(r.Context(), clubSubmissionsFile, &rows); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if rows == nil {
		rows = []map[string]any{}
	}
	return rows, nil
}

func (s *Server) addClubSubmission(w http.ResponseWriter, r *http.Request) {
	userID, _ := s.optionalSessionUser(r)
	if userID == nil {
		clubSubmissionError(w, http.StatusUnauthorized, "请先登录")
		return
	}
	var input map[string]any
	if decodeJSON(r, &input, 128<<10) != nil || len(input) == 0 {
		clubSubmissionError(w, http.StatusBadRequest, "无效的数据")
		return
	}
	row := map[string]any{}
	for _, field := range []string{"name", "school", "country", "province", "prefecture", "info", "type", "created_at", "remark", "submitter"} {
		row[field] = stringValue(input[field])
	}
	row["type"] = firstNonEmpty(stringValue(row["type"]), "school")
	if message := validateClubSubmission(row); message != "" {
		clubSubmissionError(w, http.StatusBadRequest, message)
		return
	}
	role := stringValue(firstValue(input, "applicant_role", "role"))
	switch role {
	case "external", "other", "member", "manager", "representative":
		row["applicant_role"] = normalizeApplicantRole(role)
	default:
		clubSubmissionError(w, http.StatusBadRequest, "请选择有效的申请人身份")
		return
	}
	switch row["country"] {
	case "china":
		row["prefecture"] = ""
	case "japan":
		row["province"] = ""
	case "overseas":
		row["province"], row["prefecture"] = "海外", ""
	}
	if row["type"] != "school" {
		row["school"] = ""
	}
	rows, err := s.readClubSubmissions(r)
	if err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "无法读取同好会申请，请稍后重试")
		return
	}
	ref, err := randomToken(16)
	if err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "无法生成申请编号，请稍后重试")
		return
	}
	now := time.Now()
	row["id"] = maxClubID(rows) + 1
	row["submission_ref"] = ref
	row["status"] = "pending"
	row["submitted_at"] = now.Format("2006-01-02 15:04:05")
	row["timestamp"] = now.UTC().Format(time.RFC3339Nano)
	row["user_id"] = *userID
	row["submitter_username"], row["submitter_nickname"] = s.submissionUserNames(r, *userID)
	if err := s.writeSubmissionArray(r, clubSubmissionsFile, append(rows, row)); err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "保存申请失败，请稍后重试")
		return
	}
	writeJSON(w, map[string]any{"success": true, "message": "提交成功", "id": row["id"]})
}

func validateClubSubmission(row map[string]any) string {
	if stringValue(row["name"]) == "" {
		return "请填写同好会名称"
	}
	switch row["type"] {
	case "school":
		if stringValue(row["school"]) == "" {
			return "请填写学校名称"
		}
	case "region", "vnfest":
	default:
		return "请选择有效的同好会类型"
	}
	switch row["country"] {
	case "china":
		if len(normalizeClubProvinces(row)) == 0 {
			return "请选择省份"
		}
	case "japan":
		if stringValue(row["prefecture"]) == "" {
			return "请选择都道府县"
		}
	case "overseas":
	default:
		return "请选择有效的所属国家或地区"
	}
	if stringValue(row["info"]) == "" {
		return "请填写群号或联系方式"
	}
	return ""
}

func (s *Server) reviewClubSubmission(w http.ResponseWriter, r *http.Request) {
	reviewerID, ok := s.adminUserID(r)
	if !ok {
		s.adminDenied(w, r)
		return
	}
	var input struct {
		ID        int64   `json:"id"`
		Operation string  `json:"operation"`
		Revision  *string `json:"revision"`
	}
	if decodeJSON(r, &input, 8<<10) != nil || input.ID <= 0 || input.Revision == nil {
		clubSubmissionError(w, http.StatusBadRequest, "请刷新审核页面后按单条申请操作")
		return
	}
	switch input.Operation {
	case "approve":
		_, role := s.optionalSessionUser(r)
		if reviewerID != 0 && role != "super_admin" {
			clubSubmissionError(w, http.StatusForbidden, "仅超级管理员可以通过同好会申请")
			return
		}
	case "reject", "delete":
	default:
		clubSubmissionError(w, http.StatusBadRequest, "无效的审核操作")
		return
	}
	rows, err := s.readClubSubmissions(r)
	if err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "无法读取同好会申请")
		return
	}
	index := -1
	for i, row := range rows {
		if integerValue(row["id"]) == input.ID {
			index = i
			break
		}
	}
	if index < 0 {
		clubSubmissionError(w, http.StatusNotFound, "申请已不存在，请刷新审核列表")
		return
	}
	row := rows[index]
	revision := firstNonEmpty(stringValue(row["submission_ref"]), stringValue(row["timestamp"]), stringValue(row["submitted_at"]))
	if revision != *input.Revision {
		clubSubmissionError(w, http.StatusConflict, "申请已变更，请刷新审核列表")
		return
	}
	status := firstNonEmpty(stringValue(row["status"]), "pending")
	if input.Operation != "delete" && status != "pending" {
		clubSubmissionError(w, http.StatusConflict, "申请已处理，请刷新审核列表")
		return
	}
	if status == "pending" && stringValue(row["approval_ref"]) != "" && input.Operation != "approve" {
		clubSubmissionError(w, http.StatusConflict, "已有通过操作，请重新点击通过以完成建档")
		return
	}

	result := map[string]any{"success": true, "id": input.ID}
	now := time.Now().UTC().Format(time.RFC3339)
	switch input.Operation {
	case "approve":
		if !s.approveClubSubmission(w, r, rows, row, result) {
			return
		}
		row["status"], row["approved_at"], row["reviewed_by"] = "approved", now, reviewerID
	case "reject":
		row["status"], row["rejected_at"], row["reviewed_by"] = "rejected", now, reviewerID
	case "delete":
		rows = append(rows[:index], rows[index+1:]...)
	}
	if err := s.writeSubmissionArray(r, clubSubmissionsFile, rows); err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "保存审核结果失败，请重试")
		return
	}
	if input.Operation != "delete" {
		result["submission"] = row
	}
	writeJSON(w, result)
}

func (s *Server) approveClubSubmission(w http.ResponseWriter, r *http.Request, rows []map[string]any, row, result map[string]any) bool {
	country := normalizeCountry(stringValue(row["country"]))
	fileName := "clubs.json"
	if country == "japan" {
		fileName = "clubs_japan.json"
	}
	input := map[string]any{
		"name": row["name"], "school": firstNonEmpty(stringValue(row["school"]), stringValue(row["name"])),
		"info": row["info"], "type": row["type"], "created_at": row["created_at"], "remark": row["remark"],
		"country": country, "province": row["province"], "prefecture": row["prefecture"],
	}
	if country == "overseas" {
		input["province"] = "海外"
	}
	if message := validateClubCreation(input, country); message != "" {
		clubSubmissionError(w, http.StatusUnprocessableEntity, message)
		return false
	}
	ref := stringValue(row["approval_ref"])
	if ref == "" {
		var err error
		ref, err = randomToken(16)
		if err != nil {
			clubSubmissionError(w, http.StatusInternalServerError, "无法开始建档，请重试")
			return false
		}
		row["approval_ref"] = ref
		if err := s.writeSubmissionArray(r, clubSubmissionsFile, rows); err != nil {
			clubSubmissionError(w, http.StatusInternalServerError, "无法保存审核进度，请重试")
			return false
		}
	}
	item, err := s.createClub(r, input, fileName, country, ref)
	if err != nil {
		clubSubmissionError(w, http.StatusInternalServerError, "保存同好会失败，请重试")
		return false
	}
	clubID := integerValue(item["id"])
	row["club_id"] = clubID
	if userID := integerValue(row["user_id"]); userID > 0 && stringValue(row["applicant_role"]) != "" {
		membership, status := s.grantSubmissionMembership(r.Context(), userID, clubID, country, normalizeApplicantRole(stringValue(row["applicant_role"])), stringValue(row["submitter"]))
		if status == http.StatusOK {
			row["membership_id"] = membership["membership_id"]
		} else {
			result["warning"] = "自动绑定身份失败：" + stringValue(membership["message"])
		}
	}
	return true
}

func clubSubmissionError(w http.ResponseWriter, status int, message string) {
	writeJSONStatus(w, status, map[string]any{"success": false, "message": message})
}
