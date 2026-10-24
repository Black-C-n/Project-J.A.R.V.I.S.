# J.A.R.V.I.S. Memory v0.2 开发交接

更新时间：2026-10-21 16:39（Asia/Shanghai）。已部署并完成只读验收：P0 审计、P1 保守收藏守卫、P2 有界读取完成；P3 完成增量评价资料提取基础，语义摘要/结果写入接口未实现。真实 NIM 自然结束仍不可证明，自主收藏保持 fail-closed。下文早期阶段记录仅为历史，最终状态以文末部署验收为准。

## P0 实际审计

- `src/server.ts` 每个 MCP HTTP 请求创建 `src/mcp.ts` 的服务；两个 profile 都注册七个 Memory 工具。`src/memory/registerTools.ts` → `store.ts` → Node SQLite，工具只记录事实，没有执行器。
- 七个工具：health、get_context、upsert_track、record_session、update_task、prepare_action、finalize_action。Schema v1 六表：tracks、listening_sessions、music_decisions、task_runs、personality_snapshots、memory_requests。CLI init/migrate 才执行 DDL，普通打开不迁移。
- `registerTogetherTools.ts` 的 goto/next → `TogetherWorker` → HTTP report → NIM confirmation；next 是解析 displayList 后的 GOTO。确认控制成功不等于媒体播放完成。
- `realtimeTransport.ts` 解码 PLAY/PAUSE/GOTO/PROGRESS、serverSeq、歌曲、接收时间；缺失 progress 默认 0，UNKNOWN status 在 worker 被补成已知状态。不能将这种补值作为完成证据。
- `togetherWorker.ts` 先过滤旧序号，再更新 `playbackState.ts`，异步取元数据/歌词，向 Queue 推送歌曲变化或暂停/恢复。原始进度事件不持久化，Queue 合并状态。`now` 按服务器时钟外推进度并截到歌曲长度；单次 100% 没有证明力。
- 没有经验证的自然结束标志、源端采样时间或连续完整事件交付保证；歌曲变化可能是手动 GOTO。HTTP reconcile 和主动 heartbeat 不能证明客户端实际听歌。
- `accountTools.ts` → `NeteaseClient.addToPlaylist` → `addPlaylistSongs`：完整成员预读、最多一次远端写入、最多三次回读；UNKNOWN 不在同进程重发，但 pending Set 重启丢失。旧 `updatePlaylistTracks(add)` 和 like 是潜在旁路。现有 Memory action ledger 没有强制绑定该入口，MCP 调用方可以自报证据，不能用于安全授权。
- 仓库没有自动探索/收藏 scheduler。worker 约 4 秒 poll、10 秒 heartbeat；Listener fallback 和 wait 仅投递事件。`update_task` 仅记账。外部 ChatGPT 定时任务不在此仓库内，是否存在及配置尚未核实，不能声称已审计。
- v1 已有 WAL、FULL synchronous、1 秒 busy timeout、2MB cache、256 页 autocheckpoint、8MB journal_size_limit、65536 页上限和 80% 容量提示。长读事务可能阻碍 checkpoint；没有定时清理。备份使用 SQLite backup API；不删除原始记录。
- v1 get_context 每类单独 limit，JSON 每条最高 16KB，personality 无读取预算；总记录数/字节数均非有界目标。已有近期/状态/歌曲索引，可通过定向查询避免 `? IS NULL OR`。

## 最小方案与明确限制

1. 保留生产 Memory SQLite v1 不变。新增独立 sidecar SQLite（独立 application_id、schema version），存可信播放观察、会话和收藏写入 claim；服务不开启隐式迁移。此隔离方案避免修改生产 Memory 数据并允许代码回滚。
2. 可信事件在 worker 补值、过滤和 Queue 合并之前捕获；旧 record_session/ENDED 不参与资格生成。不导入五首历史歌曲为完成。
3. 状态机要求近起点、连续合理进度、无异常、明确可信结束。当前 NIM adapter **永远不提供可信自然结束证明**，因此真实自主收藏保持 fail-closed；正向完成路径只能由隔离模拟事件验证，不能宣称已解决底层证据缺失。
4. 在实际 client 收藏入口及旧 add/like 旁路强制检查；持久化 claim 在任何写入前提交。UNKNOWN/重启残留只准回读，不能重发。人工例外必须由服务器管理员签发精确绑定目标/歌曲且短期单次使用的能力凭据，不能让模型自报 manual=true。
5. P2 保留七个旧工具和字段，限制全局记录数、字符串、整体序列化结果字节，优先 unresolved；增加独立长期读取模式。估算不是模型 tokenizer。
6. P3 在前两项稳定后再做增量资料提取/来源绑定，不推断播放次数等于喜爱，不接付费模型。

## P0 时点的验证和计划范围（历史记录）

- 基线 `npm test`：120/120 通过（本地默认 Node；Node 22 待复验）。日志 `.planning/memory-v02/baseline-test.log`。
- 必测：完整模拟播放、跳歌/跳进度、暂停/断线、重复/乱序/延迟、无结束、歌曲混淆、跨重启 UNKNOWN、重复写入、旧历史、预算、MCP schema。
- 必须执行 npm test、npm run build、git diff --check；真实歌单不用于测试。
- P0 修改文件：本交接文档、`.planning/memory-v02/{task_plan,findings,progress}.md`。
- 新表/MCP 变化：尚未实现。部署：否。生产连接：尚未进行。

## 续接提示词

继续 D:/Doc_2/cove-resonance-v2 的 Memory v0.2。先读 AGENTS.md、本交接文档末尾验收记录和 .planning/memory-v02 三个计划文件，检查 git diff，保留已有未提交改动和 ASCII ID 正则。保守版已于2026-10-21部署，本地及服务器Node22测试143/143通过；不要重复运行一次性部署脚本。原Memory schema v1未迁移，另有8表证据sidecar。优先研究可信自然结束信号（未证明前禁止自主收藏），随后评估P3来源绑定的摘要结果接口；v0.3仅有迁移设计，不提前实现人格引擎。只用模拟事件和隔离库，不操作真实歌单，不改生产数据库。需要后续代码发布时重新验证和准备回滚。

## P1/P2 阶段完成记录（部署前）
- 播放证据 sidecar、近起点/进度连续性/异常状态机、原始 NIM 捕获、断线/重启失效、资格查询已实现。真实 NIM 不授予 COMPLETED，模拟已验证正向路径。
- client.addToPlaylist、旧 updatePlaylistTracks(add)、likeSong(true) 统一强制守卫；UNKNOWN 和成功 claim 均不重新写入。删除/取消喜欢不变。
- 人工指定操作通过管理员 evidenceCli grant 签发 5 分钟单次能力凭据，绑定完整歌曲集合和目标；MCP 只能使用，不能签发。其授权不是完整播放证据。
- 独立 sidecar application_id=1246900786，user_version=1；原 Memory schema_version 仍为 1，无迁移。误指原库拒绝。
- P2：get_context 新增 max_records(默认20/最大50)、max_bytes(2048..8192)、category；保留原字段和 limit/offset（每类候选页），使用 next_offsets 分类翻页。长 JSON 标记 omitted，完整原始数据不变；全部七个 Memory 工具结果均限制字符串，JSON响应通常双份返回，完整 envelope 测试小于32768字节。估算 ceil(UTF8 bytes/3) 不是实际token。
- P3 最小资料整理：每6小时最多读取50条新的 decision rowid，只有 EVALUATE 初始 reason 进入来源输入表；事务游标与去重，来源hash，UNCLASSIFIED/UNKNOWN，无喜好推断、无模型调用。只读原库、不删除源数据。变更后的 diagnostics/outcome 不在这版提取范围。语义摘要生成及结果写入接口留待后续，不冒称完成人格系统。
- 新增 MCP：jarvis_memory_playback_evidence、jarvis_memory_summary_inputs。原七个工具均保留。收藏/喜欢增加可选 manualGrant；未提供时执行强约束，语义有意收紧。
- 本地 Node 24.12.0：141/141通过，构建通过、diff检查通过。其中一个旧历史测试改为检查存储原文，避免依赖预算响应包含完整JSON。
- 生产检查：Node22.23.3，bridge/admin运行，gateway PID616276；原server有127.0.0.1监听补丁，已保留。服务器有admin cron指向/tmp/heartbeat.sh，未验证外部ChatGPT自动任务配置。

## v0.3 兼容性审计（仅设计，不实现）
现有 tracks 可作为歌曲稳定主键；listening_sessions 是追加观察，不能替代可信证据会话。personality_snapshots 已具备独立version与唯一ACTIVE索引，可保留兼容。music_decisions 的 EVALUATE/reason 不足以表达多次评价的来源和认识类型，不应原地覆盖为人格表。
未来使用显式、事务式 Memory schema v1→v2 增量迁移：新增 track_evaluations(evaluation_id,track_key,evaluated_at,statement,epistemic_type,collection_decision,source_ref)，epistemic_type区分OBJECTIVE_FACT/MODEL_JUDGMENT/UNVERIFIED_HYPOTHESIS/UNKNOWN；新增 evaluation_sources 关联原记录和可信播放session，新增 preference_versions 与 preference_evaluation_links 连接每次摘要的评价依据。旧 personality_snapshots 不改、不补造初始人格；没有评价时 current人格继续null。每条新评价与偏好版本只追加，用supersedes引用演化关系，历史仍可查询。sidecar跨库session引用必须显式校验来源与hash，不能宣称SQLite跨库外键保证。迁移测试用隔离备份；回滚代码保留新增表和版本，绝不删历史评价。这些表本次都没有创建。

## 已发布范围与文件清单
- 新增：src/memory/playbackEvidence.ts、collection.ts、budget.ts、evidenceCli.ts、evidenceBackup.ts、organizer.ts、registerEvidence.ts。
- 修改：src/memory/store.ts、validation.ts、registerTools.ts；src/netease/client.ts、accountTools.ts、togetherWorker.ts、realtimeTransport.ts；src/mcp.ts、src/server.ts、.env.example。
- 测试：新增 test/playbackEvidence.test.ts、test/memoryBudget.test.ts；修改 test/memory.test.ts、test/publicMcpCompatibility.test.ts。
- 运维：新增 ops/memory-v02-smoke.mjs、ops/deploy-memory-v02.py；本交接文档及 .planning/memory-v02 下的计划/测试日志。此前已有 v0.1 未提交文件不是本阶段新增。
- sidecar 共8表：evidence_sessions、evidence_events、evidence_rooms、collection_claims、collection_denials、manual_grants、organization_cursor、evaluation_inputs。使用独立application_id和user_version=1，原Memory六表/字段不改、不倒填历史。
- 备份：原Memory备份CLI继续可用。新 evidenceCli backup SOURCE NEW_TARGET 使用SQLite在线backup API、完整性/外键检查且拒绝覆盖；恢复到另一个新路径使用同一命令，再在维护窗口切换配置。不可只复制WAL活跃库的主文件。
- 原始记录不自动清理。sidecar限制1MB cache、256页autocheckpoint、8MB journal_size_limit、65536页容量；每6小时PASSIVE checkpoint和80%容量告警，不VACUUM。长读事务下WAL仍可能增长，需要运维监测，不能把journal_size_limit当硬上限。
- `collection_claims`保留歌曲、目标、会话和状态；UNKNOWN/重启残留永不重放。即便远端实际上没写入，保守claim也可能阻止后续请求；本版不提供清除claim的MCP入口。既有Memory未知写入也会拦截。只读远端核验后需要管理员调查，不能凭等待或模型自报来解锁。
- 人工授权命令：`node dist/src/memory/evidenceCli.js grant /var/lib/cove-memory/playback-evidence.sqlite playlist:歌单ID 歌曲ID1,歌曲ID2`（like目标为like）。仅服务器管理员运行。返回值作为对应工具manualGrant；5分钟、精确目标、精确歌曲集合、一次性。不要将凭据放进日志或记忆。
- 自主收藏当前始终因缺少NIM可信自然结束证据而fail-closed；模拟完成路径通过不等于真实平台自然结束已验证。iPad是否实际输出声音、历史统计/等级积分均不作保证。
- 语义摘要及摘要结果存储接口暂未实现。当前人格读取仍可为null；评价来源输入不等于人格。v0.3仅写迁移设计，无提前开发。

## 发布与回滚操作
仅在隔离暂存目录Node22 build+143 tests通过后运行 `python3 ops/deploy-memory-v02.py`。脚本备份src/dist/test/docs/ops及配置示例到`/root/cove-memory-v02-backup-20261021/code-before.tgz`；记录原Memory只读逻辑指纹；停止bridge，初始化独立evidence文件，复制所列源文件及编译产物，添加40-jarvis-memory-v02.conf，启动bridge并执行只读smoke。任何错误恢复代码和原配置并重新启动，不恢复/覆盖原Memory数据库。gateway不重启，不改端口/认证。公网ChatGPT缓存须用户刷新Cove应用；服务端重构建已包含。

手动回滚：
```sh
sudo systemctl stop cove-bridge
sudo tar -xzf /root/cove-memory-v02-backup-20261021/code-before.tgz -C /home/admin/cove-resonance
sudo rm -f /etc/systemd/system/cove-bridge.service.d/40-jarvis-memory-v02.conf
sudo systemctl daemon-reload
sudo systemctl start cove-bridge
```
保留playback-evidence.sqlite和原Memory库，不能删除审计证据。旧版回滚后不再具备v0.2收藏守卫，因此应暂停自主收藏任务，不能误认为旧版同样受保护。

发布包SHA256：6c2a4353d64cd1ced191830d34a4451e31f1a178908f85bcb84ea13d165cb757（之后仅交接文档更新不改变已验证代码）。本地最终143/143、build与diff检查通过；服务器最终测试/部署结果记录在下面。

## 最终部署验收（2026-10-21）

- **已经部署**：北京时间约12:02完成；16:38:55恢复会话后补查通过。没有再次部署或重启。
- 本地 Node24.12.0 `npm test` **143/143**，`npm run build`、`git diff --check` 通过；服务器暂存目录 Node22.23.3 最终同为 **143/143**、build通过，测试耗时约30.4秒。
- `/mcp` 和 `/mcp/music` 均为 **36个工具**；七个原Memory工具保留，新增两个资料/证据读取工具。只读smoke检查包含health、受限context、证据查询、摘要输入、together_now，全部通过；ID正则仍为指定ASCII规则。
- 原生产 `/var/lib/cove-memory/memory.sqlite` 的六张表发布前后**逻辑指纹一致**，schema仍为1；没有修改或迁移原生产记忆数据，没有倒填五首历史歌的完成证据。
- 新库 `/var/lib/cove-memory/playback-evidence.sqlite`：application_id=1246900786，独立schema version=1，8张表；补查时80KiB，integrity_check/foreign_key_check通过，collection_claims=0。未执行真实收藏、喜欢、删除或播放控制测试。
- 代码和编译产物逐文件SHA256与暂存已测试版本一致，核验脚本留在服务器回滚目录`verify-release.mjs`，本地副本在`.planning/memory-v02/`。
- bridge PID1013568，active，NRestarts=0；gateway PID616276与发布前相同，active，NRestarts=0。两个服务仍只监听127.0.0.1:8788/8787；网关未认证MCP请求返回401，认证未改。
- 发布前与补查时Together均为inRoom=true、PAUSE；没有通过测试启动真实长期播放。补查bridge MemoryCurrent约93.3MiB，仅为一次采样，不是长期负载保证。
- 回滚资料：`/root/cove-memory-v02-backup-20261021/`，包括code-before.tgz、manifest.json、service-before.txt、memory-before.sha256、memory-after.sha256、smoke-after.log。暂存测试日志：`/home/admin/cove-memory-v02-stage-20261021/test.log`、build.log。
- 新配置仅为`/etc/systemd/system/cove-bridge.service.d/40-jarvis-memory-v02.conf`中的JARVIS_EVIDENCE_DB。原Memory配置和网关配置未改变。
- ChatGPT Cove应用端未执行刷新/重连验证。服务端已构建，用户应刷新工具列表；如仍看不到两个新工具或新参数，再重新连接应用。
- 6小时整理timer已接入，但未等待首个生产周期；增量处理、幂等游标和来源保留已通过隔离测试，不宣称已观测生产定时器运行。

## 中断与恢复记录

12:02发布验收之后，额外的只读播放状态复查被自动审批服务的使用额度限制中断，未执行；这不是安全风险拒绝。16:38恢复后完成该复查及文件一致性、证据库完整性检查。只进行了只读检查和交接文档同步，未再次重启或部署。SSH凭证不保存到文件、日志或数据库。

## 尚未解决与下一步

2026-10-21 后续专项审计已完成，见 [NIM自然完播可行性报告](JARVIS_NIM_COMPLETION_FEASIBILITY.md)。仅本地保存文档和只读提取资料，未同步部署、未修改生产DB/Schema/歌单、未控制播放、未重启；未重复143项验收。真实日志发现大量NONE及非逐条递增serverSeq，当前证据不足以区分自然完播/手动切歌；保持fail-closed。下一步等待用户确认人工A/B/C对照实验，诊断补丁也尚未实施。续接时优先阅读该报告，不能将合成NATURAL_END测试当作协议事实。

1. **真实自然结束证据缺失**：当前NIM适配器不会生成COMPLETED。需要先证明信号语义、源端时间与交付连续性，再实现真实adapter；不能用缓存100%、旧ENDED或HTTP heartbeat替代。
2. **P3只完成来源输入**：语义摘要生成、带来源校验的摘要结果存储接口未实现；不得将UNCLASSIFIED输入当作确定偏好。v0.3多次评价/偏好版本化仅设计，不包含本次生产表。
3. **人工收藏兼容性有意收紧**：原参数仍接受，但无完整证据须管理员签发manualGrant；不能依靠模型声称“用户已授权”。成功或未知claim不会自动清除，后续同目标重复请求可能被保守拒绝。
4. **外部调度未全面审计**：仓库没有自主收藏executor，服务器admin cron出现/tmp/heartbeat.sh，未发现工具名字引用但不足以证明其全部行为；ChatGPT外部定时任务配置仍未核实。通过本Cove收藏入口的任务受守卫限制，直接绕过Cove调用第三方API不在此边界内。
5. **维护限制**：没有自动删除历史、没有自动备份sidecar的定时任务；需管理员安排备份、容量/WAL监测。未解决Bridge队列持久化等原有roadmap。
