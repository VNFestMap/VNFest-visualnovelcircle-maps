# Contests v1

API 前缀为 `/api/contests/v1/`，开关为 `VNFEST_CONTESTS_ENABLED=true`。默认关闭时返回 404 / feature_disabled。返回结构：`{success,data,server_time}` 或 `{success:false,code,message,server_time}`。

所有写入要求同源、JSON、`X-Contest-CSRF`。先 GET bootstrap 取得 CSRF 令牌；对应 HttpOnly Cookie 由服务端设置，不能自行构造可信身份。管理操作另外校验现有 PHPSESSID 与同好会权限。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | bootstrap | CSRF、当前账号、同好会关系 |
| GET | events | 已发布活动；club_id/country/type 可选；manage=1 必须有对应管理权限 |
| POST | events | 创建，含 title/type/club_id/country/rules/deadline/round_seconds |
| GET | events/{id-or-slug} | 公共 DTO，不包含他人身份、选票、幂等键或未公开票数 |
| GET | events/{id}/manage | 仅管理者可读取完整活动状态 |
| POST | events/{id}/settings | 草稿设置，需 version |
| POST | events/{id}/publish | 发布并开放提名，需 version |
| POST | events/{id}/participation | 按规则初始化身份，参与码模式提交 code |
| GET | catalog/search | type=character/work、keyword；可选 provider=bangumi/vndb、page=1..100，固定每页 12 项 |
| GET | catalog/entries/{provider}/{id} | 只读条目详情；provider 为 bangumi_character、bangumi_subject、vndb_character、vndb_vn |
| POST | events/{id}/nominations | version、entry，必须是真实知识库来源，服务端详情核验 |
| POST | events/{id}/entries | 管理补充；entry.id 存在时编辑标题/关联作品；ids + merge 为合并/排除 |
| PUT | events/{id}/ballot | version/stage_id/unit_id/key/values；values 是 entry_id→1 或 1–10 |
| GET | events/{id}/preview | 截止后结算预览，返回排名和平票项，不推进 |
| POST | events/{id}/confirm | version；加赛仍平票时 decisions=unit_id→完整顺序，必须有 reason |
| POST | events/{id}/open | 开启 ready 轮次，设置实际截止时间 |
| POST | events/{id}/reorder | 仅 ready 阶段，完整 ids 顺序 + reason |
| POST | events/{id}/pause、resume | version + reason |
| POST | events/{id}/deadline | version + deadline + reason；仅未截止轮次 |
| POST | events/{id}/codes | count + deadline 生成；code=参与码 ID 撤销；version 必需 |
| GET | events/{id}/codes | 仅管理者；返回绑定/到期/撤销状态，无明文码或摘要 |
| GET | events/{id}/operations | 仅管理者；操作记录，不含参与码明文 |

公共 DTO 的 stage.units 包含分组或对阵、自己的选票和允许公开的结果。当前阶段到时显示 closed，不接收新提交；下一轮生成后先 ready，管理员确认开启后才 open。加赛自动开放，已结算轮次保持 settled。

公共阶段读取同时提供 `round`（轮次）与 `parent`（加赛所属原阶段），并保留待处理平票的原阶段供只读导航。增加导航信息不会公开未结算票数；票数仍由 visibility 在服务端控制。

参与页导航使用 `view=overview|nomination|qualify|voting|results`、`stage` 与 `unit` 查询参数。参数只选择显示内容，不授予写入权限；历史阶段只读，提交仍须使用服务端当前阶段并通过截止与身份校验。

同一投票单元同一参与身份仅一份有效选票。相同幂等键、相同内容重试不重复写；相同键不同内容返回冲突。截止前可以新键替换选票，历史保留。活动版本冲突返回 409/version_conflict，由客户端重新取得版本；不得跨轮自动重投。

匿名 Cookie 为 64 字符随机字符串加 HMAC-SHA256，HttpOnly、SameSite=Lax，HTTPS 站点设置 Secure。生产 SessionSecret 必须配置且至少 16 字符。匿名身份只能提供浏览器级防重，不提供实名跨设备唯一性。

搜索来源状态分别为 ok、empty、timeout、rate_limited、parse_error、upstream_error。按来源、类型、关键词与页码分别保存五分钟成功缓存；详情使用独立缓存。过期缓存不掩盖来源失败。返回 pagination[source]={page,has_more}，不传 provider 时保持两来源查询兼容。

搜索/详情保留 Entry 字段，并补充 aliases、works、developers、released。图片字段为 image（常规展示）、image_small、image_large（可选，均为经过白名单校验的同域图片代理路径）。VNDB 作品读取 titles.lang/titles.title，优先简体、其次繁体、最后来源主标题；角色不请求不支持的 thumbnail。

提名和管理补充按来源重新核验规范化 Entry，不信任客户端给出的名称或图片。新图片展示字段保存在现有 JSON 内，无新增 SQL 列。旧条目以 image 回退；首次查看大图时可按来源读取详情，不修改已冻结名单。
