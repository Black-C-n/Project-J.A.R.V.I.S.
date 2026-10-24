# J.A.R.V.I.S. Memory v0.1

## 范围与架构检查

本版提供独立的本地长期记忆、操作意图与证据存储，不执行网易云操作，不启动定时任务，不推断音乐偏好，不自动生成音乐人格。SQLite 不持久化现有 Bridge 消息队列、会话或 NIM 凭据。

项目为 TypeScript 5.9 / ESM，npm + package-lock；运行时约定 Node 22.x。部署前实查服务器为 **22.23.3**。依赖 MCP SDK 1.30.0、ext-apps 1.7.5、Zod 4.6.5、NeteaseCloudMusicApi 4.32.0、node-nim 10.10.13；测试使用 node:test、tsx。新增模块无 npm 依赖，使用 Node 内置 `node:sqlite`，要求 Node **22.16+**（backup API），建议保持已验证的 22.23.3。

`src/server.ts` 提供 HTTP 路由、进程级队列与 Together worker，`src/mcp.ts` 每请求组装 MCP server，`src/profiles.ts` 提供 `/mcp` 和 `/mcp/music`。各领域独立注册工具，未修改 gateway。记忆工具在两个既有端点注册，数据库按配置懒加载，进程复用一个连接；未配置或未初始化时仅记忆工具返回错误，不使原音乐工具失效。

账号 API 位于 `netease/client.ts`，公开工具位于 `accountTools.ts`；TogetherWorker、RealtimeTransport、PlaybackStateStore 分别负责一起听编排、NIM 实时接入与播放状态。Bridge Queue 保留 FIFO、状态合并、必需回复背压以及原 ACK 语义。原有队列、播放缓存、回复幂等状态主要是内存数据。

歌单写入已有 `playlistAdd.ts` 和 `playlistTransport.ts`：写前完整成员读取、单次外部写入、最多三次读回核验、进程级待核验保护，返回 writeOutcome / verificationAttempts / alreadyExists 等。本版没有改变它的入参、结果或鉴权逻辑，也没有把原音乐工具隐式包裹为记忆写入。上层需要明确使用记忆操作流程，旧工具直接调用仍只有旧有保护。

原配置使用环境变量，日志输出 stdout/stderr，生产由 systemd 接管；仓库无既有业务数据库。`Dockerfile` 是 Node 22 构建模板，`ops/vps-listener` 是 Listener 配置，非生产完整部署自动化。生产音乐 bridge 与 private OAuth gateway 分开管理。

## 文件清单

新增：

- `src/memory/schema.ts`：完整静态 DDL、索引和 schema version。
- `src/memory/validation.ts`：严格输入、UTC 规范化、诊断脱敏与大小限制。
- `src/memory/store.ts`：SQLite、事务、去重、状态机、上下文和健康检查。
- `src/memory/registerTools.ts`：七个 MCP 工具及安全错误映射。
- `src/memory/admin.ts`：Online Backup API、容量限制、仅新目标恢复。
- `src/memory/history.ts`：固定历史档案的原子、幂等导入。
- `src/memory/cli.ts`：隔离默认路径的管理员 CLI。
- `test/memory.test.ts`：隔离临时数据库、真实 MCP 协议和多进程测试。
- `ops/memory-smoke.mjs`：只读发布检查，比较旧工具完整定义、健康与生产空库。
- 本文及 `JARVIS_MEMORY_SCHEMA.sql`；部署实际结果另记 `JARVIS_MEMORY_DEPLOYMENT.md`。

修改：`src/mcp.ts` 注册记忆工具；`package.json` 增加 memory 命令；`.env.example` 增加可选路径与备份配额；`.gitignore` 排除数据库/WAL/备份/测试目录；`test/publicMcpCompatibility.test.ts` 验证两个旧端点均包含新增工具。`package-lock.json` 无需修改。已有网易云修复属于此前工作，保留原样。

## Schema、约束与事务

完整可执行 DDL 见 [JARVIS_MEMORY_SCHEMA.sql](JARVIS_MEMORY_SCHEMA.sql)，源码权威版本为 `src/memory/schema.ts`。五张核心表均为 STRICT，另有一张本地请求审计辅助表。

| 表 | 身份与关键约束 | 索引用途 |
|---|---|---|
| tracks | track_key=`platform:external_track_id`；平台+ID 唯一；artists_json 有效 JSON | 导入时间倒序；唯一键去重 |
| listening_sessions | session_id 唯一；track_key 外键；状态枚举；计数非负；已知起止顺序 | 近期观察、歌曲历史 |
| music_decisions | decision_id、operation_id、idempotency_key 分别唯一；可选歌曲/任务外键；revision 乐观锁 | 近期操作、未决状态、歌曲/任务关联 |
| task_runs | 稳定 SHA-256 身份；schedule_key+规范化计划 UTC 唯一；revision | 近期任务、状态/计划时间 |
| personality_snapshots | version 唯一；最多一条 ACTIVE | 部分唯一索引保证单一当前摘要 |
| memory_requests | 工具前缀+request_id 唯一；规范化输入哈希、脱敏结果快照与写入时间 | 更新去重、审计时间 |

所有 SQL 业务值均绑定参数。唯一动态 SQL 内容为代码内固定 DDL、固定 PRAGMA，无入参插值。开启 `foreign_keys=ON`、`trusted_schema=OFF`、`journal_mode=WAL`、`synchronous=FULL`、`busy_timeout=1000`。FULL 优先保证断电后已确认本地提交的持久性；仍依赖操作系统、文件系统与底层磁盘正确实现同步。

多步骤写入使用 `BEGIN IMMEDIATE`，实体变更和请求审计在同一事务提交。失败整体回滚；禁止把 Promise / 外部 API 等待放进事务。并发写入由 SQLite 锁和唯一键仲裁，revision 防止不同请求覆盖较新的状态。数据库忙、只读、不可写、满或损坏会明确报错，不伪装已存储。

`PRAGMA user_version=1`。初始化和迁移可重复；未来版本拒绝打开，避免旧程序破坏新库。新版本迁移需追加静态迁移步骤，先备份并在测试恢复库验证，不能直接改已发布的 v1 定义。

所有精确时间规范化为 `YYYY-MM-DDTHH:mm:ss.sssZ`。输入必须有时区，拒绝无时区时间。未知时刻为 NULL。观察时间与导入/建档时间分开，不用导入时间补历史发现时间。

## MCP 契约

所有工具正常执行结果使用：

```json
{"ok":true,"status":"SUCCESS","data":{"record":{},"duplicate":false},"error":null}
```

SUCCESS 仅表示本地工具完成，**不代表远端音乐操作成功**；远端状态读取 `record.operation_state`、`remote_ack_status`、`remote_verification_status`。工具同时返回 JSON text 与 structuredContent。可执行错误示例：

```json
{"ok":false,"status":"ERROR","data":null,"error":{"code":"DATABASE_NOT_INITIALIZED"}}
```

此时 MCP `isError=true`。框架在调用回调之前拒绝类型/必填字段错误时，使用 MCP SDK 标准验证错误；不会进入数据库。程序化调用 store 同样严格校验。错误不包含原始异常、数据库路径、Cookie 或密钥。

| 工具 | 参数（? 可省略） | data |
|---|---|---|
| jarvis_memory_health | `{}` | schema_version、foreign_keys、journal_mode、synchronous、database_bytes、wal_bytes、capacity_warning |
| jarvis_memory_get_context | limit? 默认5 最大50；offset? 默认0 最大100000；track_key?；operation_id? | tracks、sessions、decisions、tasks、recovery_required、personality、pagination、notice |
| jarvis_memory_upsert_track | request_id、platform、external_track_id、title、artists[]、source；first_seen_at_utc? | record、duplicate |
| jarvis_memory_record_session | request_id、session_id、track_key、playback_source；started_at_utc?、ended_at_utc?、playback_status?、playback_observed_at_utc?、history_status?、observed_play_count?、history_verified_at_utc?、level_credit_status?、evidence? | record、duplicate |
| jarvis_memory_update_task | request_id、schedule_key、scheduled_for_utc、status；expected_revision?、started_at_utc?、completed_at_utc?、tool_calls?、diagnostics? | record、duplicate、existing? |
| jarvis_memory_prepare_action | operation_id、idempotency_key、action_type；task_run_id?、track_key?、target_ref?、reason?、diagnostics? | record、duplicate、dispatch_permitted=false |
| jarvis_memory_finalize_action | request_id、operation_id、expected_revision、operation_state、remote_ack_status、remote_verification_status；diagnostics? | record、duplicate、dispatch_permitted |

ID 最多160字符；标题/原因等文本最多500字符。platform 仅小写平台名；外部歌曲 ID 使用字符串，避免大整数精度问题。所有 JSON 诊断字段使用对象，大小最多16KiB、深度8、节点2000；超限拒绝，不截断关键事实。artists 最多30项。SQL 返回的 `_json` 字段为编码后的 JSON 字符串。

get_context 的 limit/offset 分别作用于每个集合，默认最多各5条；next_offset 是下一页建议值，不承诺下一页有数据。personality 无有效记录时为 null。`recovery_required` 专门返回 DISPATCHED/UNKNOWN，防止被近期正常操作淹没。所有记录是历史证据，不自动刷新网易云状态。

会话状态：playback_status=`PLAYING|PAUSED|ENDED|OBSERVED|UNKNOWN`；history_status=`PRESENT|ABSENT|UNKNOWN`；level_credit_status=`COUNTED|NOT_COUNTED|UNKNOWN`。观测到 playCount 不等于等级有效听歌数。session 记录是不可覆盖的单次观察，新的核验用新的 session_id 与 request_id。

action_type=`PLAYLIST_ADD|LIKE|PLAY|EXPLORE|EVALUATE|TEST|OTHER`。LIKE、PLAY、TEST 不会生成偏好。reason 可以为 null；没有生成音乐评价的默认值。

最小歌曲输入：

```json
{"request_id":"catalog-19576058-v1","platform":"netease","external_track_id":"19576058","title":"There She Goes","artists":["The La’s"],"source":"explicit catalog import","first_seen_at_utc":null}
```

听歌观察输入：

```json
{"request_id":"history-observation-1","session_id":"history-observation-1","track_key":"netease:19576058","playback_source":"official client","history_status":"PRESENT","observed_play_count":1,"level_credit_status":"UNKNOWN","evidence":{"source":"explicit read-only observation"}}
```

任务初始化输入：

```json
{"request_id":"plan-1","schedule_key":"manual-experiment","scheduled_for_utc":"2026-10-21T14:40:00Z","status":"PLANNED"}
```

## 幂等、操作状态机与恢复

prepare_action 同一 idempotency_key 总是返回已有意图（即使其他参数不同也不创建第二条），上层必须检查返回的 operation_id/目标。operation_id 在库中也唯一。其他写工具使用稳定 request_id：相同规范化入参返回原始结果快照；同一 request_id 不同入参返回 IDEMPOTENCY_CONFLICT。重复响应中的 record 是当时结果，不一定是最新状态；查最新状态使用 get_context。

操作合法迁移：

```text
PREPARED -> DISPATCHED | SKIPPED | UNKNOWN
DISPATCHED -> CONFIRMED | FAILED | UNKNOWN
UNKNOWN -> UNKNOWN | CONFIRMED | FAILED
CONFIRMED / FAILED / SKIPPED -> terminal
```

上层流程：

1. 生成稳定 operation_id / idempotency_key，prepare_action。
2. 需要写远端之前，用新 request_id 和返回的 revision 调用 finalize_action，状态 DISPATCHED，ack/verification 都是 UNKNOWN。
3. 仅**首次返回 dispatch_permitted=true**的调用方可执行一次另行授权的原音乐工具。重复响应或读取到 DISPATCHED 均不是发送许可。
4. 保存响应证据；超时、断连或无法确定为 UNKNOWN。禁止因缺成功响应而重试网易云写入。
5. 用已有只读接口重新读取真实状态，再以当前 revision 写入核验结果。

DISPATCHED 的数据库提交与外部请求没有共享事务。即使在发送前崩溃，也可能留下“未发送但不确定”；宁可需要人工核验，也不把它自动改回 PREPARED。进程启动不会批量改动其他实例正在处理的操作。get_context 始终把未终结 DISPATCHED 列为需恢复；可显式标为 UNKNOWN，再读回核验。

CONFIRMED 必须有 PRESENT 和非空诊断；只有 ACKNOWLEDGED 不足以确认。FAILED 必须有明确 REJECTED，不能与 PRESENT 矛盾。ABSENT 只是某时刻没有观察到，并不能单独证明超时请求永远不会生效。UNKNOWN 不能回到 DISPATCHED。终态不被覆盖；更正通过新档案记录并引用旧 operation_id。非幂等操作（例如播放）可能永远无法从当前远端状态证明某次历史调用完成，此时保持 UNKNOWN。

歌单此前已有可用 `SKIPPED + NOT_SENT + PRESENT`，诊断保留 `alreadyExists=true`；本次新增需要写前缺失与写后存在的证据。仅恢复时发现存在，不足以证明是本次新增，应保留 alreadyExists=null / attribution=UNKNOWN。历史例外仅使用用户明确确认的证据。原 writeOutcome、writeCode、verificationAttempts、reason 和 alreadyExists 应放入 diagnostics，历次更新被辅助审计表保留。

本机制不是跨系统 exactly-once；同一个语义操作若人为换用全新幂等键，系统无法自动判断是重试还是新的授权操作。原网易云工具也没有被强制纳入记忆事务。

任务状态：PLANNED -> RUNNING/UNKNOWN/FAILED；RUNNING -> SUCCEEDED/FAILED/UNKNOWN；UNKNOWN -> SUCCEEDED/FAILED；SUCCEEDED/FAILED 为终态。首次必须 PLANNED。RUNNING 要求明确实际启动时间，完成要提供完成时间。重复计划触发返回原运行，不增加 attempt_count；开始时才计一次。本版没有自动重试调度器，UNKNOWN 的任务不得凭时间推移自动重新执行。

## 初始化、迁移、备份和恢复

管理员命令默认只操作当前目录 `.memory-test/memory.sqlite`，**不会自动读取 JARVIS_MEMORY_DB 作为 CLI 目标**。测试/CLI 不加载生产 .env。

```sh
npm run memory -- init
npm run memory -- migrate
npm run memory -- check
npm run memory -- import-history
npm run memory -- import-history
npm run memory -- backup
npm run memory -- restore --from .memory-test/backups/实际备份名.sqlite --test-target .memory-test/restored.sqlite
npm run memory -- check --db .memory-test/restored.sqlite
```

恢复必须指定 `--from` 和 `--test-target`。目标父目录必须已经存在，目标文件及其 WAL/SHM 必须都不存在；独占创建防并发覆盖。禁止覆盖任何现存数据库，包括运行中的生产库。恢复成功包含 integrity_check 和 foreign_key_check；恢复库重新打开使用与生产相同的 store。

部署编译后的管理入口不依赖 tsx：

```sh
node dist/src/memory/cli.js init --db /var/lib/cove-memory/memory.sqlite
node dist/src/memory/cli.js migrate --db /var/lib/cove-memory/memory.sqlite
node dist/src/memory/cli.js check --db /var/lib/cove-memory/memory.sqlite
node dist/src/memory/cli.js backup --db /var/lib/cove-memory/memory.sqlite --backup-dir /var/backups/cove-memory
```

先创建并授权目标父目录给 bridge 运行用户；建议目录0700、文件0600、systemd UMask=0077。生产设置 `JARVIS_MEMORY_DB` 为绝对路径，数据不放在发布目录；备份路径同理。CLI 返回管理员可用的备份路径，MCP 不暴露路径。

备份使用 Node 的 SQLite 官方 Online Backup API，以64页分批获得一致快照；不直接复制运行中 WAL 库的主文件。完成后先打开校验，再发布备份文件。目录锁避免同时突破配额；异常退出留下锁时，管理员确认没有备份进程后才手动移除 `.backup.lock` 和未完成 `.partial`。默认最多7份、合计512MiB；`JARVIS_MEMORY_BACKUP_COUNT` / `JARVIS_MEMORY_BACKUP_BYTES` 可调整。超限明确拒绝新备份，**不会自动删除最旧备份或历史事实**；管理员先归档至另外的受保护存储并核验，再显式清理。

恢复演练和正式替换是两回事：正式灾难恢复必须另行安排维护窗口、停止使用原库的进程、备份现状，再由管理员切换配置指向已校验的新库。此 CLI 故意没有覆盖生产库的能力。

## 历史档案导入说明

`import-history` 仅导入用户确认的2026-10-20快照，固定身份让重跑安全，全部动作在一个本地事务内完成。测试证明重复导入只得到5首歌曲、1条任务、1条操作、1条听歌观察，personality_snapshots 仍为空。部署时不执行生产导入。

| 歌曲 | 艺人 | 网易云 ID |
|---|---|---|
| There She Goes | The La’s | 19576058 |
| Alison | Slowdive | 4281481 |
| Souvlaki Space Station | Slowdive | 4281495 |
| When The Sun Hits | Slowdive | 4281498 |
| Cherry-coloured Funk | Cocteau Twins | 17124788 |

歌单 `J.A.R.V.I.S. Lab` / `18506968453` 保存于任务与操作证据，并明确 live_reverification_required=true。快照日期只有日粒度，作为日期与时区元数据保存，不捏造午夜观察时间。所有 first_seen_at_utc=null。

实验03.3：历史创建13:49:01Z，计划14:40:00Z，实际启动14:40:52.596Z，完成14:52:09.299Z。历史创建时间在 diagnostics.historical_created_at_utc；task 的 started/completed 保存真实历史时刻；created_at_utc/updated_at_utc 与 tracks.imported_at_utc 表示本次建档，审计也保留导入时间。

17124788 的写入证据保存 ACKNOWLEDGED、200、verificationAttempts=1、CONFIRMED_PRESENT、alreadyExists=false，以及独立核验4->5。导入过程通过 UNKNOWN->CONFIRMED 写入历史证据，从不获得远端发送许可。

19576058 保存近期与全部历史 PRESENT、observed_play_count=1、播放来源 Cove Together 与 iPad 官方客户端。精确播放/观察/核验时间、时长未知，保持 NULL 或证据中的 UNKNOWN；level_credit_status=UNKNOWN。没有生成喜好、评价或人格。

## 容量、隐私、资源与限制

- 诊断对 Cookie/Token/Authorization/密码/密钥/NetEase 会话键与常见绝对路径脱敏或拒绝；不接受原始 HTTP 请求/响应对象。自由文本无法可靠识别没有标签的任意随机秘密，调用方必须只传业务证据，不能把凭据当标题/原因/ID。数据库不加密，依赖文件权限与管理员访问控制。
- 核心历史和请求审计不做 TTL 删除。默认最大65536页（4KiB页约256MiB），80%时 health 警告，达到上限写入明确失败。上限以实际 page_size 为准，管理员扩容前先评估与备份。首次导入很小，长期尺寸取决于证据大小；每条最多16KiB，审计会额外保存结果快照。
- 页缓存目标约2MiB；WAL每256页自动 checkpoint，闲置 journal 建议上限8MiB。journal_size_limit **不保证活跃 WAL 硬上限**，长读事务会延迟回收；监控 health.wal_bytes、磁盘空间和错误码。本模块不持有长读事务。
- 无额外进程、数据库服务或公网端口。同步 SQLite 操作在现有 Node 事件循环运行；小规模记忆适合2核/2GB，争用最坏等待约1秒会短暂影响其他请求。高频写或大规模分析应在后续评估独立 worker，而不是现在引入后台服务。
- 备份在管理员进程中流式分批，不把全库加载内存；恢复测试应留出主库、WAL、备份与恢复库空间。
- 记忆模块不输出业务内容日志，错误只返回代码。现有 Cove stdout/stderr 未改变。建议按现有 journald 配置设置保留期14天和总量100MiB，调整系统级配置前评估其他服务；关键业务证据在数据库，日志轮转不得替代历史存档。本次不擅自修改整机 journald 设置。
- node:sqlite 在 Node 22.23.3 会发 ExperimentalWarning；版本固定与回归测试很重要。未来运行时升级要重新验证备份、STRICT/JSON、锁等待和 SDK 兼容性。
- 未实现自动审美、人格生成、任务调度、自动音乐操作、账号统计推断、跨机同步、Bridge 队列持久化、请求审计归档工具或数据库加密。

## 验证与部署

测试仅用临时 SQLite、Mock 网易云和本机 MCP 连接，不读取生产会话，不调用真实网易云写入。覆盖初始化/重复迁移、基本读写、重复歌曲/请求/计划、跨进程并发、非法数据/外键、回滚、超时与崩溃模拟、UNKNOWN 恢复、备份恢复、历史导入、缺失/只读/不可写数据库、MCP 七工具、旧双端点与一起听回归。最终测试统计和部署结果见 `JARVIS_MEMORY_DEPLOYMENT.md`。

部署必须先核对生产代码与本地基线，保留生产 loopback 监听补丁、全部网易云代码和 gateway。只发布记忆模块、mcp 注册与管理说明；备份旧文件和 unit 配置，使用独立空库，暂存目录运行完整测试后才替换并重启 bridge。健康验证限于工具发现、记忆健康、空上下文和已有只读状态，不进行真实音乐操作。生产历史库不导入样例。

参考：[Node SQLite 文档](https://nodejs.org/api/sqlite.html)、[SQLite PRAGMA](https://www.sqlite.org/pragma.html)、[SQLite Online Backup API](https://www.sqlite.org/backup.html)。本实现还以已安装 Node 22 类型定义及实际 Node 22.23.3 测试验证 API 可用性。
