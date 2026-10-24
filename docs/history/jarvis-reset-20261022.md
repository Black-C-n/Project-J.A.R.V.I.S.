# J.A.R.V.I.S. 生产重置记录

后续更新：用户授权后，收藏／取消收藏修复已部署，详见 [部署记录](jarvis-like-repair-deployment-20261022.md)。下文“未部署修复”描述的是本次重置完成时的状态。

执行日期：2026-10-22（北京时间）。服务器：47.116.64.108。已完成数据库和遗留待审听清理；喜欢歌单仍需官方客户端手工处理。

## 独立验收结果

| 项目 | 重置前 | 重置后 |
|---|---:|---:|
| 待审听 18510674160 | 5 | 0 |
| Lab 18506968453 | 0 | 0 |
| 喜欢 8881961973 | 4 | 4 |
| tracks | 18 | 0 |
| task_runs | 7 | 0 |
| listening_sessions | 26 | 0 |
| music_decisions | 35 | 0 |
| memory_requests | 160 | 0 |
| personality_snapshots | 0 | 0 |
| exploration_rounds / round_tracks / round_observations | 各 0 | 各 0 |
| audio_reviews / round_operations / round_operation_audit | 各 0 | 各 0 |
| personality_sources / personality_details | 各 0 | 各 0 |
| task_recovery_audit / text_summary_versions / text_summary_sources | 各 0 | 各 0 |
| evidence_sessions / evidence_events | 各 230 | 各 0 |
| evaluation_inputs | 7 | 0 |
| organization_cursor | 1 | 0 |
| collection_denials / manual_grants | 各 0 | 各 0 |
| collection_claims（防重放记录） | 8 | 13 |
| evidence_rooms（序列水位） | 1 | 1 |

主库 17 张表共 246 条实验/请求记录清空；旧 M1 RUNNING 已随任务记录删除。schema 对象逐项比较未变。主库 user_version=2，观察库 user_version=1；integrity_check=ok、foreign_key_check 无违规。没有删除或替换正在使用的数据库文件。

MCP 回读：jarvis_round_get_status 返回 rounds=[]；jarvis_memory_get_personality 返回 personality=null、details=null。/mcp 和 /mcp/music 均发现 53 个工具，轮次创建、登记、收藏、收尾、评价和 Listener wait/ACK 工具均存在。未创建测试轮次、未写音频评价。

## 备份及恢复边界

服务器目录：`/var/backups/jarvis-reset-20261022-115553/`（0700）。

- `memory.sqlite`、`playback-evidence.sqlite`：清理前在线 SQLite backup API 快照。
- `memory-locked.sqlite`、`playback-evidence-locked.sqlite`：双库写锁持有期间再次完成的快照。
- 两批备份均通过完整性、外键检查。对应两批文件的 SHA-256 一致：
  - memory：`7587213a778366e36ae8f6f18890e6edc890fbcb052862e0f6894c5dd4e06881`
  - playback-evidence：`8e5232d29fafc7c43a919f877621d945e409fd6a1fe64c883181fbb0292ae50e`
- `before.json`、`reset-intent.json`、`reset-complete.json`、`independent-db-after.json`：结构、外键、统计、执行与独立复核。
- `remote-before.json`、`legacy-dispatch.json`、`legacy-response.json`、`legacy-after.json`：远端快照及一次性删除日志。
- `cleanup-legacy.mjs`、`reset-local.py`：本次受控操作脚本；禁止盲目重跑。
- `tools-after.json`、`checkpoint.json`：工具发现和 WAL 检查点记录。

双库各自 BEGIN IMMEDIATE，外键始终开启，按子表到父表清理；总耗时 49ms。两个 WAL 数据库不具备跨文件崩溃原子性，因此先提交包含防重放保护的观察库，再提交主库，崩溃时不会先丢失保护。最终两库均提交并通过独立连接复核。PASSIVE checkpoint：主库 88/88，观察库 166/166 页，无 busy。未 VACUUM、未改凭据或工具配置。

如需恢复，必须先隔离项目数据库写入并使用 SQLite backup API 恢复，经完整性/外键复核后再恢复写入；不能将备份直接覆盖活跃数据库或只复制主文件而忽略 WAL。恢复本地备份不会恢复已删除的远端歌单成员，也不授权自动重放远端写入。

## 远端操作和失败项

确认登录账号为小贾 8981623425，固定歌单均由其拥有。待审听只发送一次包含精确 5 个 ID 的删除请求：35678539、3387014105、3410346265、21969945、3359628307。发送前确认无旧轮次/在途决策，并将不可重试日志 fsync；完整 trackIds 回读为 []，随后连接器独立回读 songs=[]，最终歌单列表 trackCount=0。Lab 未发送删除。ww（17915042809，另一账号拥有）未修改。

喜欢列表实际仍有：

- 3387014105《小船》
- 21969945《To The Sky》
- 1432898602《惊蛰记》
- 2653415582《赴梦》

完整歌单成员与 `/api/song/like/get` 独立读数一致，均为这 4 首。

根因已在生产所用 SDK 中确认：`query.like = query.like == 'false' ? false : true`。调用方传布尔 false，SDK 比较字符串 'false' 失败，实际请求变成 like=true。通过注入假传输的无网络测试复现：false→true，字符串 'false'→false。旧工具又把 code=200 当作成功，没有成员回读，所以错误报告取消收藏成功。

本次没有重放任何 unlike，没有部署修复或重启服务。请在小贾账号的官方网易云客户端手动取消这 4 首；修复上线前不要使用现有 unlike 工具。

## 防重放与服务

原 8 条 collection_claims 保留，将已备份的历史 session 外键置 NULL 后清空观察。增加 4 条 unlike UNKNOWN 防重放记录，以及《赴梦》的 like UNKNOWN 保守阻断记录，共 13 条。原《赴梦》UNKNOWN 决策完整内容在备份和 reset-intent 中留存。

现有轮次执行器会读取任意目标的 UNKNOWN claims，普通收藏也受 like claim 阻断；已核实四首均有保护。**现有普通 unlike 路径本来就不读取 claims，且存在上述参数缺陷；这些记录不能被描述为已修复该接口。** 本次执行器没有调用 unlike，未来仍应禁止自动重放并使用官方客户端处理。

Cove bridge PID=1027795、gateway PID=616276，前后均 active、NRestarts=0，无重启。NIM connected=true、credentialsReady=true、lastError=null，并收到新的实时事件。Listener 的服务状态端点与 wait/ACK 工具正常；检查时 Widget clients=0、sessions=0，未开启新的 Listener 或消费队列，因此未声称验证新窗口端到端收消息。真实 M5 由用户在新窗口启动。
