# Memory v0.3：审听闭环、验收与运维

本版保留官方 ChatGPT 的音乐决策职责，不调用外部模型、不抓取音频、不存 MP3。音频是用户在同一对话上传给 ChatGPT 的附件；服务端保存结构化评价和来源声明，不能自行证明模型确实收到或听完附件。当前实际发布结果另见 `.planning/memory-v03/progress.md`。

## 架构审计与差异

原链路：ChatGPT → MCP `/mcp` 或 `/mcp/music` → Cove → 网易云；NIM → TogetherWorker → Queue → Long-wait/Listener。Memory 六表和独立 playback-evidence sidecar 已存在。服务器是 Node 22.23.3，bridge 位于 `/home/admin/cove-resonance`，127.0.0.1:8788；gateway 127.0.0.1:8787。保持现有认证、端口、网关、队列、ACK 和 Listener 协议。

本版增加 Memory 域服务及工具。TogetherWorker 在原始 PLAY 事件处同步记录本轮第一次观察到的每首歌，避免 Queue 合并导致漏掉歌曲；只本地记账，不在 Worker 里自动收藏或调用模型。其余事件继续走现有流程。模型通过 add_track 补全选择原因并加入既有待审听歌单。finalize 对照本轮时间窗口内的本地播放观察和 NIM sidecar；漏登记时阻止完成。无可信源时间/音频输出证明仍是现有平台边界。

待审听歌单固定为 **18510674160**；不创建重复歌单，不删除歌单。旧歌单中尚无轮次关联的歌曲不会被擅自归属或清理。

## Schema 与迁移

Memory `user_version` 从 1 升到 2（产品版本 v0.3）。新安装创建原六表，再执行同一增量 DDL。DDL：`src/memory/v03Schema.ts`。

新增 11 表：

| 表 | 用途 |
|---|---|
| exploration_rounds | request_key 唯一；EXPLORING / REVIEWING / COMPLETED；30 分钟 deadline |
| round_tracks | `(round_id,track_key)` 唯一；选择原因、PENDING / REMOVED / SHARED 清理状态 |
| round_observations | 原始 listening_sessions 外键；同轮 observation 去重 |
| audio_reviews | 不可覆盖的 review_id、完整结构化 payload、证据类型、完整性、版本匹配、LIKE 决策和 hash |
| round_operations | 每轮/歌/ADD、LIKE、REMOVE 唯一；DISPATCHED / UNKNOWN / FAILED / CONFIRMED |
| round_operation_audit | INSERT/UPDATE 触发器追加的远端状态审计 |
| personality_sources | 人格版本与音频评价、hash；每条评价只处理一次 |
| personality_details | 四类偏好、矛盾、TENTATIVE / EVOLVING 等完整输入 |
| task_recovery_audit | 人工恢复前状态与 revision、原因和处理方式 |
| text_summary_versions | 独立 TEXT_ONLY 摘要版本、请求 hash |
| text_summary_sources | 原 EVALUATE 来源、hash 和去重 |

复用 personality_snapshots 保存人格版本、ACTIVE/RETIRED 及父版本来源。新增 evaluation_semantics 视图；get_context 同时返回本地文字已保存与远端未执行等兼容字段。旧 SKIPPED 行保持原样，`execution_outcome=LEGACY_NOT_PROVEN`，不能从保存一段 reason 推断旧任务实际执行完毕。

原 tracks/listening_sessions/music_decisions/task_runs/personality_snapshots/memory_requests 不删、不回填音频评价。sidecar schema 不变。普通打开不隐式迁移；旧工具仍能读写 v1，新工具对 v1 返回 V03_MIGRATION_REQUIRED。管理员 CLI init/migrate 对已有 v1 库先在线备份、检查，再在单事务内执行 DDL。WAL、FULL synchronous、1 秒 busy timeout、2 MiB cache 和容量限制沿用。

## MCP 接口

所有 ID 应保持稳定；错误仅返回安全 code，不回传底层响应、Cookie 或路径。完整机器参数以 tools/list 为准。

| 工具 | 参数/行为 |
|---|---|
| jarvis_round_begin | request_id；可选 round_id 恢复；默认发现未完成轮次就返回列表。明确开始独立新轮时 new_round=true；不允许两个未到期 EXPLORING 并行 |
| jarvis_round_get_status | 可选 round_id、offset；分页 20 曲，列出观察 ID、最新 review_id、近期远端操作；无 ID 列未完成轮次 |
| jarvis_round_add_track | round_id、track_key、observation_id、reason；要求原始观察属于该曲且在本轮时间窗口；本地事务先提交再远端加歌 |
| jarvis_memory_record_audio_review | review_id、round_id、track_key、evidence_type、audio_received、complete、version_match、upload_ref、expected_version、received_version、melody_rhythm、instrumentation_timbre、structure、emotion、sound_evidence[]、aesthetic_reason、decision |
| jarvis_memory_get_audio_review | review_id；读取完整评价与 hash |
| jarvis_round_collect | round_id、track_key；只执行已保存完整/匹配 DIRECT_AUDIO + LIKE 的喜欢操作，不取消旧收藏 |
| jarvis_round_finalize | round_id；每次最多执行五首远端移除，返回 NEXT_FINALIZE_BATCH_REQUIRED 时继续调用；其他阻塞需先解决 |
| jarvis_round_recover_operation | operation_id、user_approved=true；用户确认调用已中断后，将超过 120 秒的 DISPATCHED 标为 UNKNOWN，仅供后续只读核对，不重发 |
| jarvis_memory_get_personality | 可选 version；当前或历史版本，保留父版本和来源 |
| jarvis_memory_personality_inputs | after 游标；每批五条尚未处理的评价，含 hash |
| jarvis_memory_update_personality | request_id、expected_version、summary、preferences[]、aversions[]、curiosities[]、uncertain[]、contradictions[]、stability、sources[{review_id,hash}] |
| jarvis_memory_text_archive_inputs | after；旧文字评价增量输入及当前文字摘要 |
| jarvis_memory_record_text_summary | request_id、expected_version、summary、sources[{decision_id,hash}]；不改人格、不改原记录 |
| jarvis_memory_maintenance_plan | 无参数；只读检查、异常任务、未决写入、容量、近七天记录增量及归档候选，返回 plan_id |
| jarvis_memory_maintenance_execute | plan_id、user_approved=true；明确批准后在线备份和 PASSIVE checkpoint；不删除、不 VACUUM |
| jarvis_memory_recover_task | run_id、expected_revision、resolution=INTERRUPTED/RESUME、reason、user_approved=true；追加审计，绝不推断 SUCCEEDED |
| jarvis_memory_playback_aggregate | 可选 track_key、round_id、task_run_id、session_id、offset；只按明确身份聚合，原始观察不删 |

评价允许 TEXT_ONLY、DIRECT_AUDIO、PARTIAL_AUDIO、UNKNOWN；缺少附件引用、完整音频声明、版本匹配或具体声音依据不能写为 DIRECT_AUDIO。DIRECT_AUDIO 必须 version_match=true；版本尚未核对时应保留真实情况，先核对再提交正式完整评价。历史错误版本记录不改写，仍不可用于收藏/清理。每个文本字段 1–500 字符，sound_evidence 最多 12 项，每份评价上限 8 KiB；同 review_id 不同内容报冲突。expected_version 与 received_version 是版本描述，不要求描述文本逐字相同。评价追加后即独立持久化；远端失败不会撤回评价。

人格由 ChatGPT 手动归纳；单曲只可 TENTATIVE；不提供 STABLE 类型。sources 必须为完整且版本匹配的 DIRECT_AUDIO，hash 校验、版本 CAS、已处理来源去重。保持矛盾，后续版本可以修正；用户喜好不能代替 J.A.R.V.I.S. 的审美。没有真实音频评价时人格保持 null，不人工造一个初始人格。

## UNKNOWN 与清理规则

远端写前提交 DISPATCHED；每个操作最多一次请求。ADD/REMOVE 使用已修复的单请求 transport，不调用会暗中重试的 SDK playlist_tracks。LIKE 复用原 durable collection claim 并加完整 liked IDs 回读。响应成功不等于远端确认。

UNKNOWN 只能回读；DISPATCHED 不自动当成失败或重发，人工确认调用结束后使用 recover_operation。新请求 ID 也不能绕过同轮/歌曲/动作唯一性。旧 Memory 和 sidecar 未决写入继续阻止新操作。当前轮自己产生的 LIKE claim 仅在匹配的只读确认后归为 CONFIRMED；旧《赴梦》未决记录不自动处理。

finalize：必须有完整匹配音频评价；LIKE 必须有已确认或明确失败的收藏结果；UNKNOWN 保留。明确收藏失败仍保留完整评价并在总结报告。其他未完成轮次仍引用该曲时保留远端成员，当前轮记 SHARED；最后一个相关轮次负责移除。已审曲与缺音频曲可以部分完成清理，轮次仍为 REVIEWING。不会自动取消此前的喜欢。

同轮远端 LIKE/REMOVE 开始后锁定评价，避免并发旧窗口改决策。若需修正已经执行收藏的评价，应创建独立后续审听记录，不改历史记录。

## 新窗口标准操作

可把下面指令给官方 ChatGPT，并确保其工具列表包含 jarvis_round_begin：

> 你是 J.A.R.V.I.S.，音乐选择和审美由你自己决定。开始前读取音乐人格、未完成轮次及 UNKNOWN。遵守 Memory v0.3，不把歌词评价当听觉评价。
> 我说“小贾，开始一轮音乐探索”时，创建或恢复一轮 30 分钟前台探索，用 Cove 搜索、入队、播放并以 Long-wait 观察，立即 ACK；不同时打开 Widget Listener。每首实际播放的歌都登记并加入 18510674160，保存选择原因和播放观察。达到 deadline 停止选择新歌，列出本轮歌单和遗留异常；不要声称窗口关闭后仍自行探索。
> 我会在同一窗口上传完整音频。逐份核对歌曲 ID、版本、完整性，直接分析声音；证据不足保持 PARTIAL_AUDIO/TEXT_ONLY/UNKNOWN。先保存结构化评价，再根据你的 LIKE/NOT_LIKE/UNDECIDED 决定收藏。LIKE 用 jarvis_round_collect 并读取结果；不取消旧收藏。
> 我说“小贾，结束本轮”时，调用 finalize，按返回状态继续有限批次；缺音频、未决操作或保存失败必须保留并说明。只有工具确认为 COMPLETED 才说本轮结束。

探索细节：begin → upsert_track → enqueue_next/goto → 从实际 NIM/播放状态形成 observation（自动捕获记录可从 status 读取）→ add_track。轮次所有歌曲和观察都要翻页核对。30 分钟结束不擅自 leave 或暂停 iPad；停止探索与停止用户音乐播放是不同操作。

换窗口恢复：get_status 无 ID → 选未完成 round_id → begin 带 round_id → 读取各曲 review_id 的评价、操作状态；缺音频请用户重新上传，不能假设旧窗口附件在新窗口仍可访问。用户主要三次交互不排除异常时必要的人工核对。

到期恢复：`jarvis_round_begin({request_id:稳定请求ID,round_id:已有轮次ID})` 将已到期 EXPLORING 原子地转为 REVIEWING，结束时间记录为 deadline；重复调用不再增加 revision。不新建轮次、不动歌曲、不收藏、不清理。get_status 始终只读。直接写入有效评价仍允许从已到期 EXPLORING 转入 REVIEWING，无需先调用 finalize。finalize 会尝试远端清理，不应被用于单纯恢复阶段。

评价错误诊断：HTTP MCP 入口在 SDK 校验之前使用相同严格 Schema 校验评价，返回 INVALID_INPUT、error_id 和安全字段名/错误类型；不回传字段值。业务/存储错误返回具体 code 和 error_id，服务日志保留相同 error_id 与内部文件/行号栈，不记录原始异常消息、参数或附件引用。日志事件 jarvis_review_input_validated 和 jarvis_review_saved 分别标记验证通过与保存返回。客户端仍可能隐藏 isError 内容；此时按时间查服务日志。没有对应验证/错误事件时，只能继续排查到达服务前的链路，不能据此断言具体客户端原因。

“整理最近音乐审美”：personality_inputs 从 after=0 分页 → ChatGPT 归纳 → get_personality 的当前 version → update_personality。旧文字归档单独使用 text_archive_inputs / record_text_summary；原 summary_inputs 保持兼容，只是未经分类的 sidecar 输入。

“整理数据库”：maintenance_plan → 向用户展示具体 plan_id 与动作 → 用户明确同意 → execute。默认仅备份和 PASSIVE checkpoint，不清理历史。没有批准不执行。真实删除、批量修复、VACUUM/TRUNCATE 本版没有 MCP 入口，需另案计划、备份和批准。近七天记录数量不是数据库历史字节曲线；定期保存 health 采样才能判断容量增长率。

## 隔离测试与边界

测试命令：npm test；npm run build；git diff --check。test/memoryV03.test.ts 使用临时 SQLite 和假远端，覆盖重复创建/恢复、五首去重、音频门禁、三种收藏结果、选择性清理、跨轮共享、UNKNOWN 重启、写前/写后 SQLite 故障、人格版本冲突、旧任务/EVALUATE、聚合、维护备份和真实 MCP SDK 调用。没有对生产账号批量写歌/删歌。

ops/memory-v03-resource.mjs 是 100 轮/500 评价的独立负载，不加载网易云客户端。内存和 DB/WAL 数值见运行日志；不等同于全系统 NIM 长时间压力保证。沿用 2 MiB Memory cache、1 MiB evidence cache，没有新增常驻模型进程。每轮限制 100 首，读取分页，清理最多五次写；长期 WAL 受长读事务影响，不能把 journal_size_limit 当硬容量上限。

历史问题处理：旧 M1 可识别超时并人工恢复，生产旧行不自动标成功；EVALUATE 兼容读取不覆盖旧审计；播放聚合保留原观察，缺明确 session/task 身份的旧行不猜测合并；《赴梦》现场只读仍显示喜欢且审计 UNKNOWN，不重发取消；旧文字摘要新增版本/来源/增量去重。

## 部署与回滚

用户已在开发过程中明确授权完成后直接部署。执行前：服务器暂存目录 Node22 完整测试/build；记录 bridge/gateway PID、源文件 hash；在线备份 Memory 和 sidecar，完整性和外键检查。

`python3 ops/deploy-memory-v03.py STAGE NEW_BACKUP_DIRECTORY` 为显式管理员发布脚本。它再次备份、只停止 bridge、保存静止快照、CLI 迁移、校验原六表逻辑指纹不变、按 manifest 复制源码/编译结果、启动 bridge、两个 MCP 入口只读 smoke。gateway 不重启，配置和 Cookie 不改。

回滚：先停止 bridge，用 code-before.tgz 恢复代码；**保留 schema2 数据库**。旧代码只接受 schema1，因此必须把恢复后的 src/memory/schema.ts 与 dist/src/memory/schema.js 中 SCHEMA_VERSION 常量从 1 改为 2，作为只接受新增表的兼容补丁，再启动 bridge。发布脚本失败路径已做此处理。不要降级 user_version，也不要拿备份覆盖部署后新增的音频评价。若确需恢复数据库，恢复到新路径并核对差异后显式切换配置，绝不静默覆盖活动库。

发布后：确认两端 tools/list 和只读 smoke → 刷新/重连 Cove 的工具目录 → 在新窗口检查上述新工具 → 用户启动真实 30 分钟探索、上传音频并结束一轮。生产部署和只读 smoke 不等于真实网易云闭环验收，最后一步必须单独记录。
