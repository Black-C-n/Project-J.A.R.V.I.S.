# NIM 自然完整播放证据可行性审计

日期：2026-10-21。范围：现有源码、已保存日志及证据库的只读分析。没有启动播放、修改生产数据库/Schema/配置/歌单、重启或部署；没有重复 v0.2 验收。本轮只新增本地调查资料。以下实验与实现均未执行。

## 结论与证据等级

**现有已保存证据不足以可靠区分自然完整播放与中途切歌，不能开放自主收藏。** 这不等于证明 NIM 原始协议绝无可用信号：当前解码及日志存在盲区，需要带人工标签的对照实验。即使识别了结束原因，也仍须证明从头开始和连续过程，三项缺一不可。

- 已验证事实：在真实日志中出现指定命令及数值；当前代码如何处理这些字段；只读查询得到的已保存记录。它们不等于已验证客户端行为语义。
- 代码推断：序号可能具有时间属性、存在自报心跳回流风险、信息在解码时丢失。没有协议保证的部分不能当作事实。
- 待实验假设：某个原始字段/组合能够区分自然结束、手动 NEXT 和临近结束的手动切歌；NONE 是否表示状态同步、由谁产生、发送周期如何。尚无结论。

## 1. 当前完整链路

| 阶段 | 位置 | 实际行为 |
| --- | --- | --- |
| MCP 控制/查询 | `src/netease/registerTogetherTools.ts:19,205,230` | now 读取状态；goto/next 进入 worker |
| 控制发送 | `src/netease/togetherWorker.ts:179,198,548`；`src/netease/client.ts:483` | NEXT 在本地选下一首后调用 GOTO；发送前中断当前证据；匹配 clientSeq、sender、命令等的回声确认控制 |
| NIM 接收 | `src/netease/realtimeTransport.ts:656` | receiveMsg → decodeRealtimePlaybackEvent；连接/退出回调更新状态和中断证据 |
| 解码 | 同文件 `:156,184,268` | 找 event_type/type=20000 的首个 envelope，再找首个 command；进度缺失/无效被补0、负数归0；状态仅 PLAY/PAUSE |
| 归档 | `src/netease/togetherWorker.ts:738` → `src/memory/playbackEvidence.ts:73` | 在 UI fallback 前记录，但已经过上述解码；仅识别 PLAY/PROGRESS/PAUSE/GOTO，其余 UNKNOWN；始终 verifiedNaturalEnd=false |
| 状态显示 | worker `:704,778` → `src/netease/playbackState.ts:78` | 获取元数据并更新锚点；now 的进度可按本机时间外推到100%，不是新的观测 |
| HTTP 辅助 | worker `:678,685`；client `:426,538` | 一般30秒校准 playCommand，10秒发送自身估算进度心跳；不是独立 iPad 播放器完成证明 |
| 资格与写入 | `playbackEvidence.ts:130,187`；`src/memory/collection.ts`；`src/netease/client.ts:292,303` | 按 songId 查 COMPLETED、关联 session、事务领取 claim 后才远端写入；UNKNOWN/DISPATCHED 不自动重试 |
| 证据读取 | `src/memory/registerEvidence.ts:14` | 有界返回 session/operation；明确说明当前适配器不能证明自然完播 |

目前 NATURAL_END 是内部类型及合成测试输入，**没有真实 NIM 到该事件的适配**。`test/realtimeTransport.test.ts`、`test/togetherWorker.test.ts` 的手写夹具及 `test/playbackEvidence.test.ts` 的合成完播不能当作自然结束实测。

## 2. 真实样本、事件与字段

只读提取脚本在 `.planning/nim-completion-audit/read_existing_logs.py`；结果为同目录 `existing-evidence.json`、`recent-evidence.json`。仅提取白名单数值、命令及统计，没有导出聊天文本、Cookie、Token 或完整原始消息。

近期查询 since=2026-10-18（服务器本地时间），得到4787行 journal，记录时间 UTC 2026-10-17 16:03:03 至 2026-10-21 09:09:09。其中匹配的播放日志：GOTO 575、NONE 488、PROGRESS 43、PAUSE 20、PLAY 8；跨7个进程样本，不能拼成一个连续会话。早期查询达到20000行上限，止于 UTC 10月18日21:55，不是完整历史；两份样本重叠，不能相加。JSON 的旧字段名 latest_journal_lines_cap 仅表示提取上限，不能据此声称取到了最新20000行。

| 需求 | 现有证据 | 能力限制 |
| --- | --- | --- |
| 从头开始 | 多次 GOTO progress=0；也有 GOTO progress=118070 | GOTO 不天然表示从头；日志0还可能来自缺失值归0；控制回声不证明实际开始输出 |
| 进度 | PROGRESS 及 NONE 带进度；songId、serverSeq、接收时间 | NONE 语义未验证；同歌两次 NONE 可相隔约300秒，无法证明间隙没有暂停/跳跃 |
| 暂停/恢复 | 真实 PLAY、PAUSE 命令；解析 PLAY/PAUSE 状态 | 没有带人工标签的恢复对照；普通日志未保存全部状态和来源 |
| 手动切换 | 本工具 NEXT 实际发送 GOTO；真实 GOTO 多 | 官方客户端自然切换是否也用同样结构待验证；不能按命令名归因 |
| 自然结束/自动下一首 | 真实日志存在换歌序列，甚至新歌首条为 NONE | 没有经验证的结束原因或原歌曲终止证明；换歌不是完播证据 |
| 断线/重连 | receive/link/exit 路径、连接日志、证据中断逻辑 | 无持久连接代次和完整连接事件流水；未看见断线日志不证明无丢事件 |
| 重复/乱序 | serverSeq、到达时间；部分 sender/clientSeq 在内存 | 无完整持久消息身份；无法由现有日志证明可靠交付与缺失数量 |

真实数值反例：相邻样本 serverSeq 差302435，到达时间差302351ms；另一对分别243005和242989ms。**“serverSeq 逐条加1”不符合这些真实样本。** 数值像时间戳是推断，不能确定时钟来源，更不能把差值解释成丢失消息数。现有“15秒必须有新观测”也不符合许多日志间隔；它是拒绝资格的保守策略，不是已证实的协议频率。

当前诊断开关为 false；所取两个窗口没有匹配的结构化诊断。只读证据库共3条：GOTO、PAUSE、UNKNOWN各1，3个session均 UNKNOWN/START_NOT_PROVEN，均 verifiedNaturalEnd=false。UNKNOWN 对应日志 NONE，说明原始命令名已在归档层丢失。以上仅为读取时快照，不是重新验收。

当前解析对象可含：serverSeq、commandType、targetSongId、formerSongId、progress、playStatus、clientSeq、senderId、receivedAtMs。证据 Observation 只保留 roomId/songId/seq/receivedAt/progressMs/durationMs/title/kind/verifiedNaturalEnd。

本地已安装 NIM SDK 的 `node_modules/node-nim/types/chatroom_def/chatroom_def.d.ts` 定义还提供 client_msg_id_、timetag_、from_client_type_、msg_type_、sub_type_、from_id_、room_id_。这证明接口类型可承载这些字段，不证明每个真实消息都有，也不证明 timetag_ 是媒体采样时刻；缺失应保持 null。

## 3. 影响后续判定的代码缺口

1. **归一化制造伪起点**：缺失进度被变成0。可信证据层必须保留存在性、原始合法值及无效原因。
2. **过滤盲区**：只处理 type=20000、只取首个匹配；诊断也在解码成功后才输出。未匹配到结束事件不代表线上没有其他类型事件。
3. **来源丢失**：未归档消息身份、sender/clientSeq、formerSongId、原始命令/状态、连接代次、源消息时间；无法区分自己心跳/控制回声与独立客户端观测。
4. **新歌元数据竞争**：先归档后异步取新歌详情，时长可能为0，使真实起点直接 UNKNOWN。后到元数据不能伪造先前缺失的观测，但可以独立关联原始起点。
5. **去重模型不足**：事件键为 hash(roomId,seq)，指纹包含后取的 title/duration；元数据变化可能制造“冲突重复”。冲突内容及重复接收次数没有追加归档；room watermark 无连接代次。
6. **结束契约尚为空**：布尔 verifiedNaturalEnd 没有来源引用/适配器版本。未来不能只将布尔改true，应绑定可复核证明链和规则版本。
7. **归档与查询限制**：中断只改session，缺少独立连接事件；缺 song/seq 时不保存原事件；超时查询只投影 UNKNOWN。旧数据不能据此追补完整事实。

## 4. 最小实验方案（待确认，不执行）

先利用现有普通日志，不重启、不改配置：用户在 iPad 官方网易云客户端操作，记录每轮编号、当地开始/操作/结束时间、歌曲A/B及版本、播放模式、可见进度；其他控制端保持不操作。可自行录屏作为实验标签，避免通知及私人聊天入镜。录屏是人工对照资料，不是自动收藏凭证。

| 轮次 | 用户手动步骤 | 对照目的 |
| --- | --- | --- |
| A，建议重复一次 | 选A并确认从0开始，完全不触碰直到自动进入B；记录切换时刻，再手动暂停B并标注 | 获取自然结束标签，暂停B不得混入A的结论 |
| B | 同一A→B顺序，A播到中段手动下一首 | 检查手动NEXT是否与自然切换同形 |
| C | 同一顺序，A距尾部约2–3秒时手动下一首 | 排除“接近时长+换歌”误判 |
| D，必要时 | A从头开始后拖至尾部，再等待自动下一首 | 区分自然结束与完整经历整首 |
| E，必要时 | 分别做暂停/恢复、短暂断网/重连 | 识别异常和事件恢复行为，不能混在一轮 |

可分次完成，无需长时间循环。必要时再做单曲循环、队列末尾实验；先记录实际客户端模式，不假定其选项或行为。

若普通日志不能区分 A/B/C，停止下结论，另行批准**诊断专用观测**后再做少量对照：

- 在现有 NIM 接收入口、解码前观察自定义消息类型及结构，不新建第二个 NIM 登录、不轮询播放、不加入任何自动收藏逻辑。
- 只采集严格类型白名单：原始命令/状态/进度存在性、目标/前歌、序号、消息时间、接收墙钟和单调时钟、消息身份/发送方/房间的稳定哈希、客户端类型、连接代次、控制和心跳关联ID。未知字段先只记键名/类型；不直接输出 opaque content/clientExt/聊天/完整payload。
- 现有 sanitizer 会原样返回部分字符串，且仅观察解码成功事件，不能直接作为完整安全诊断方案照搬。现有环境变量也没有热启用接口：当前约束下不能靠修改 env 生效；任何需要部署或重启的诊断补丁须另行确认。
- 建议独立诊断 JSONL，默认关闭，单次约20分钟/2MiB上限、有界队列；到限停止并记录观测缺口，不自动删除未归档资料。无须修改生产数据库或Schema。观测端丢数据同样判UNKNOWN。
- 将带人工标签、脱敏的真实消息变成离线重放夹具；加入重复、乱序、缺消息、近尾手动切歌、seek、跨连接/重启扰动。少量样本只能建立假设；没有可靠语义及交付依据时仍不授予资格。

## 5. 推荐状态机与异常规则

复用持久状态 PLAYING/COMPLETED/INCOMPLETE/UNKNOWN。内部阶段可在JSON记录 START_CANDIDATE、OBSERVING、END_PENDING，不急于新增SQL状态。

- START_CANDIDATE：具有真实存在的近起点位置、准确song/room/连接代次、明确来源和播放状态；控制请求本身不算开始。元数据另行带来源绑定，不修改原始事件。
- OBSERVING：来源可靠的连续过程；允许的采样间隔、时间误差必须有实测/协议依据。稀疏事件不能用外推填满。serverSeq 暂作不透明标识，未验证前不以+1判断丢包。
- END_PENDING：仅收到已验证语义的结束候选；100%、换歌、理论时长只作辅助。必须关联结束的原歌曲和同一session，而不是新歌的状态。
- COMPLETED：从头证据、连续证据、可信自然结束三者齐备，且无跳跃/中断/未知缺口，记录证明事件引用、策略/适配器版本。有限等待不能消除无限迟到风险；无法保证交付完整性时不能凭等待升级。
- 明确手动切歌/seek：INCOMPLETE；暂停按当前严格策略结束资格，不自动跨暂停拼接。请求结果不明时UNKNOWN。
- 断线、重启、缺字段、来源不明、丢失、冲突、不可解释乱序：UNKNOWN。新连接开新代次，不能跨缺口补连续性。
- 用稳定消息身份+原始有效载荷摘要去重，元数据补全不进入原始指纹；冲突追加保存，禁止覆盖事实。结束后矛盾也须撤销未使用资格；已发生远端写入不能假装可自动回滚。
- UNKNOWN 收藏操作保留，不自动重试；任何未证明的session均不允许自主收藏。

## 6. 后续最小改动与存储兼容

先诊断、后决定是否值得实现。第一步仅改 `src/netease/realtimeTransport.ts` 的受限诊断与对应 `test/realtimeTransport.test.ts`，不改变资格判定。实验数据不足则到此停止。

只有信号语义和连续性可证明时，再考虑：

| 文件 | 最小职责 |
| --- | --- |
| `src/netease/realtimeTransport.ts` | 保留缺失值、消息/来源/连接代次/时间元信息，识别经验证的结束结构 |
| `src/netease/togetherWorker.ts` | 原始观察与元数据异步关联；区分控制、自己的心跳和客户端观测；记录连接生命周期 |
| `src/memory/playbackEvidence.ts` | 版本化证明、事件引用、去重身份、冲突追加、保守状态机；资格校验可信版本及完整链 |
| `src/memory/registerEvidence.ts` | 有界展示新增证明字段及未知原因；保留现有工具兼容 |
| `src/memory/collection.ts` | 继续使用入口守卫和UNKNOWN幂等；仅在需要时增加证明版本校验，不放宽授权 |
| 对应三个测试文件及真实脱敏夹具 | 离线回放与上述正反/扰动案例；仅隔离数据库 |

现有 sidecar 的 event/session JSON 可以容纳可选 proofVersion、origin、rawKind/rawStatus、fieldPresence、sourceMessageTime、receivedMonotonic、connectionEpoch、messageHash、endReason、sourceEventRefs、metadataSource 等，不必先改原Memory v1。event_key格式可版本化，但不能将旧room+seq键当新身份；旧证据缺字段仍UNKNOWN，不能倒填。若需要新表、状态CHECK或连接索引，须单独提供sidecar迁移、备份及版本门禁；本轮没有DDL。

原历史/v0.3评价及偏好迁移设计不变。以后评价可以引用完成证据session及证明版本，不能把模型评价变成客观完播来源。回滚诊断应关闭采集并保留资料；未来功能回滚应退回fail-closed，不能让旧代码误接受新版本证明。

## 7. 补充方案与不可消除的边界

| 方案 | 用途 | 能否单独满足自主完播资格 |
| --- | --- | --- |
| 更完整NIM观测 | 最小成本，可能发现结束原因、来源和排序信息 | 当前未知；自然结束与手动切歌若仍同形，则不可 |
| HTTP playCommand/加密集查询 | 辅助排错、降低部分时间不确定性 | 否；可能是同源命令状态，含自身上报回流，采样间隙仍不可证明 |
| 历史记录/播放时长/列表变化 | 外部交叉参考 | 否；入账延迟、阈值和换歌都不证明整首连续自然结束 |
| 用户观察/录屏 | 为实验提供真值标签；另走既有明确人工授权 | 不满足无人值守资格，不能包装成机器完成证据 |
| 可信播放器端生命周期与进度遥测 | 若未来有受支持接口，可关联真实start/seek/pause/end和连接 | 有潜力，但当前官方iPad客户端可用接口未建立；不能假设已有或私自替换播放器 |

服务端最多证明“某可信来源报告了怎样的播放过程”；不能直接证明 iPad 扬声器/耳机持续出声、用户听见、网易云历史最终入账。NIM消息发送时间也不必然是媒体采样时间。源端若只同步最新状态且没有可靠结束原因、事件序列与恢复机制，仅增加采样和宽松阈值无法达到本任务要求。

下一步续接提示词：阅读本报告和 `.planning/nim-completion-audit/`，保留v0.2 fail-closed；本轮仅完成只读审计。先确认用户是否同意开展A/B/C人工对照，以及是否需要另行批准诊断补丁；不得直接实现完播资格、启动播放或重启部署。
