# 音频评价故障排查与安全修补部署

2026-10-22 13:44（Asia/Shanghai）已部署到 47.116.64.108。**历史三次失败的真实根因尚未证实，不能宣称原故障已经闭环解决。** 部署的是已确认的诊断、证据门禁与生命周期修补；正式评价由原 ChatGPT 对话重新提交验收。

## 根因调查结果

- 用户提供的第三次完整 JSON：1,367 UTF-8 字节，在本地 Node 24、服务器 Node 22.23.3 原编译代码以及生产 SQLite 在线快照上均通过严格参数校验、MCP 保存、完整回读和相同 review_id 重试。
- 生产相关源码 SHA256 与本地原文件一致。schema_version=2，audio_reviews 十个字段与原 INSERT 十个值一致；完整性和外键检查正常。
- 原 `Rounds.review()` 不拒绝过期 EXPLORING；成功后转 REVIEWING。因此不能把过期状态判定为本次原因。版本描述字符串允许不同，version_match 表示 ChatGPT 的版本匹配声明；没有用描述文本相等代替真实核对。
- 原 MCP SDK 在 handler 外校验参数，`registerV03Tools()` 的 catch 丢弃内部堆栈；历史日志只有网关 POST /mcp 的 HTTP 状态，没有请求级评价异常。因此无法确认历史请求究竟在哪里失败。网关代码只透传请求/响应，HTTP 200 也不能证明业务成功。
- 生产未提交任何正式或虚构评价；原始 JSON 仅用于隔离库/快照，未用真实收藏测试。

## 已部署内容

- `src/memory/reviewDiagnostics.ts`：使用相同严格 Schema 在 HTTP MCP 的 SDK 校验前检查评价；返回 INVALID_INPUT、error_id、安全字段名与类型。服务端保留内部文件/行号栈及关联 error_id，不记录原始参数、异常消息或附件引用。
- `src/server.ts`：连接 MCP transport 后安装上述校验边界；不更改网关、认证或 Bridge 队列协议。
- `src/memory/registerV03.ts`：业务错误使用安全诊断；记录验证/保存阶段；明确工具描述的字段上限、版本匹配、先回读再收藏及到期恢复方式。
- `src/memory/rounds.ts`：明确 round_id/track_key 关联业务错误；DIRECT_AUDIO 强制 version_match=true；INSERT 显式列名；阶段转移只执行一次。`begin` 恢复已到期轮次时原子转入 REVIEWING，不调用远端；get_status 仍只读。
- `test/memoryV03.test.ts`、`test/publicMcpCompatibility.test.ts`：补充回归；`docs/JARVIS_MEMORY_V03.zh-CN.md`：更新操作与排错说明。
- 无数据库迁移，无既有评价改写；未知远端操作的防重放机制保留。

## 测试与部署

- 本地完整测试 176/176；服务器隔离目录以 admin、Node 22.23.3 运行 176/176。两处 TypeScript 构建通过；git diff --check 通过。
- 覆盖正常写入、完整回读、重复 ID 和冲突、LIKE/NOT_LIKE/UNDECIDED、缺失/不完整/版本不匹配音频、轮次歌曲关联错误、到期幂等恢复、写入失败阻止收藏、五首保留、字段错误返回及日志不泄露值。原有 UNKNOWN、并发、远端结果不确定的测试仍通过。
- 生产仅用空参数进行拒绝测试，HTTP 200 / isError=true，返回 INVALID_INPUT 与 error_id；服务日志存在同一 error_id。该请求在数据库访问前拒绝，没有音频内容或数据库写入。
- `/mcp`、`/mcp/music` 均 53 个工具，只读检查通过。bridge PID=1032064、active；gateway PID=616276 未变化。NIM connected=true、credentialsReady=true、lastError=null。未做真实播放/收藏/清理回归。
- 备份：`/var/backups/jarvis-audio-review-20261022-134434`。含两库在线及停服快照、完整性/FK校验、code-before.tgz、测试日志、配置哈希、发布文件哈希和逐表逻辑指纹。配置未变。代码回滚脚本不会恢复旧数据库覆盖现有数据。

## 数据与轮次

部署前后全部 Memory 表逐行逻辑指纹一致。随后通过现有 `jarvis_round_begin` 对原轮次显式恢复并重复验证：

```json
{"round_id":"round:a066dac9-5fbd-4fd9-bae3-28c14e6f9791","status":"REVIEWING","revision":1,"exploration_ended_at":"2026-10-22T04:51:34.751Z"}
```

恢复后仅 exploration_rounds 表变化，其余表指纹不变。schema2、integrity_check=ok、foreign_key_check=[]。五首歌曲及原观察/加歌记录保留；远端歌单独立回读仍为 1486112866、27647245、468738013、463014554、29452826。目标评价回读仍 null；未调用收藏或移除。

## ChatGPT 后续

刷新 Cove 后，在实际完成审听并持有真实附件证据的原 ChatGPT 对话中，用原 ID `review-20261022-r1-29452826-audio01` 和用户提供的第三次参数重新提交。无需再恢复轮次。服务端不自行验证附件内容，审美与真实性仍由 ChatGPT 负责。

保存成功后按 review_id 回读，核对 round_id、track_key、完整 payload、证据和 decision。只有完整匹配 DIRECT_AUDIO + LIKE 才继续 jarvis_round_collect，并确认远端结果。若仍失败，保存失败时间（含时区）和 error_id，查 jarvis_review_validation / jarvis_review_input_validated / jarvis_memory_error / jarvis_review_saved 日志；没有对应日志时继续检查服务之前的调用链，不盲目推断根因或执行收藏。
