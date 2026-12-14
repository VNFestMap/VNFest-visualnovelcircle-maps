package httpapi

// request_helpers.go - generic request parsing helpers.
//
// 2026-11-06 赛事活动(vote/moe/twelve)域整体下线时，原散落在 vote_common.go /
// vote_projects.go / vote_stages_api.go / vote_votes_api.go 中的这几个通用解析
// 助手仍被 galonly 域复用，故原样迁入本文件（函数名保持历史原样，未改名）。

import (
	"net/http"
	"strconv"
	"strings"
)

// voteProjectID 从任意输入里解析出第一个正整数 ID（兼容数字与数字字符串）。
func voteProjectID(values ...any) int64 {
	for _, value := range values {
		if id := integerValue(value); id > 0 {
			return id
		}
		if text := strings.TrimSpace(stringValue(value)); text != "" {
			if id, err := strconv.ParseInt(text, 10, 64); err == nil && id > 0 {
				return id
			}
		}
	}
	return 0
}

// voteReadJSON 读取 JSON 请求体；空体或解析失败时返回空 map，由调用方按缺字段处理。
func voteReadJSON(r *http.Request) map[string]any {
	input := map[string]any{}
	if decodeJSON(r, &input, 4<<20) != nil || input == nil {
		return map[string]any{}
	}
	return input
}

// voteInt64Array 把 JSON 数组解析为正整数 ID 列表，非正整数项跳过。
func voteInt64Array(value any) []int64 {
	values, ok := value.([]any)
	if !ok {
		return nil
	}
	result := make([]int64, 0, len(values))
	for _, item := range values {
		if value := voteProjectID(item); value > 0 {
			result = append(result, value)
		}
	}
	return result
}

// maxVoteInt64 返回 value 与 minimum 中的较大值（下限保护）。
func maxVoteInt64(value, minimum int64) int64 {
	if value < minimum {
		return minimum
	}
	return value
}

// jsonStringOrEmpty 把任意 JSON 值序列化为字符串，nil 视为空对象 "{}"。
func jsonStringOrEmpty(value any) string {
	if value == nil {
		return "{}"
	}
	return jsonString(value)
}

// nullableInt64 把非正整数归一为 JSON null（ID 字段为空时输出 null 而非 0）。
func nullableInt64(value int64) any {
	if value <= 0 {
		return nil
	}
	return value
}
