# Memory v0.3 实际交付记录

交付日期：2026-10-22（Asia/Shanghai）。用户在开发中明确授权完成后直接部署。

| 验证层级 | 实际结果 |
|---|---|
| 代码实现 | 已完成轮次、音频评价、独立收藏状态、按条件清理、人格版本、文字归档、恢复与维护接口 |
| 本地隔离验证 | 161/161 通过，失败/跳过均 0；TypeScript build、git diff --check 通过 |
| 服务器暂存验证 | Node 22.23.3，admin 用户，161/161 通过，约 36.7 秒；build 通过 |
| 生产部署 | 完成；Memory schema 2；原六张表迁移前后逻辑指纹一致 |
| 线上只读验证 | /mcp 与 /mcp/music 各 53 个工具；新旧工具 smoke 通过；现有 Cove 连接器 health 已读到 schema 2 |
| 真实网易云审听闭环 | 尚未验收；未用真实账号批量加歌/删歌做测试；需用户实际探索、上传完整音频、结束一轮 |

## 文件与接口

本次发布的 23 个文件完整列于仓库根目录 `v03-manifest.json`，含 15 个源码、4 个测试、1 个接口/操作文档和3个运维脚本。这个清单只描述本轮工作；仓库原本已有 v0.1/v0.2 未提交修改，未重置或丢弃。

源码：

- `src/memory/schema.ts`、`store.ts`、`cli.ts`
- `src/memory/v03Schema.ts`、`rounds.ts`、`personality.ts`、`textArchive.ts`、`maintenance.ts`、`registerV03.ts`、`captureRound.ts`
- `src/mcp.ts`、`src/profiles.ts`
- `src/netease/client.ts`、`playlistAdd.ts`、`togetherWorker.ts`

测试：`test/memory.test.ts`、`playbackEvidence.test.ts`、`publicMcpCompatibility.test.ts`、`memoryV03.test.ts`。

文档/运维：`docs/JARVIS_MEMORY_V03.zh-CN.md`、`ops/deploy-memory-v03.py`、`memory-v03-smoke.mjs`、`memory-v03-resource.mjs`。本交付记录、manifest、`.planning/memory-v03/` 为另外保存的交付/过程资料。未把密码、Cookie 或密钥写入文件。

17 个新增 MCP 工具及参数、原工具兼容改动、11 张新增表/视图/触发器、迁移步骤和新窗口标准提示词，详见 [接口与运行说明](JARVIS_MEMORY_V03.zh-CN.md)。完整 DDL 是 `src/memory/v03Schema.ts`。schema2 共 17 张表，sidecar 保持原 schema1。

## 历史问题状态

| 问题 | 本次结果 |
|---|---|
| M1 残留 RUNNING | 只读确认仍存在；新增超时检查与 revision 校验的人工 INTERRUPTED/RESUME 恢复、追加审计；未擅自标记成功或修改旧任务 |
| EVALUATE + SKIPPED | 旧行保持原样；兼容读取区分 SAVED_TEXT_ONLY、本地历史执行不确定、远端 NOT_EXECUTED；新音频评价独立表保存 |
| 播放观察分散 | 新增按明确 session/song/task/round 聚合；保留原始观察，缺少身份的旧行不猜测合并 |
| 《赴梦》取消喜欢 UNKNOWN | 歌曲 2653415582 仍在喜欢歌单；原 UNKNOWN 保留，未重发取消；人工核对入口保留 |
| 旧文字评价归档 | 独立 TEXT_ONLY 增量摘要、来源 hash、版本 CAS、重复处理保护；不能作为听觉人格证据 |
| personality=null | 读写/审计机制完成；尚无完整音频评价，未伪造人格初始内容 |

## 备份、生产状态与资源

服务器暂存：`/home/admin/cove-memory-v03-stage-20261022`。

备份：`/root/cove-memory-v03-backup-20261022`，含 `memory-online.sqlite`、`evidence-online.sqlite`、停止 bridge 后的 `memory-quiesced.sqlite`、`evidence-quiesced.sqlite`、迁移 CLI 备份、`code-before.tgz`、发布 manifest、原六表前后指纹和 smoke.log。数据库备份使用 SQLite backup API，并验证完整性/外键，未只复制活跃 WAL 主文件。

发布包：`D:/Doc_2/jarvis-memory-v03-stage.tar.gz`，SHA-256：

`c25f44b9d5ec8aef023d69a2a020beba14b29603497c23ed98819db56175265c`

生产 bridge PID 1027795，ActiveState=active，NRestarts=0，采样 MemoryCurrent=114786304 bytes（约109.5 MiB）；gateway PID仍为616276，未重启。连接器 health：schema2、WAL、foreign_keys=true、FULL synchronous、DB503808 bytes、采样 WAL0 bytes。

服务器隔离负载：100 轮/500 条评价，约3112ms；RSS91938816 bytes（约87.7 MiB），增加约24.9 MiB；DB1560576 bytes，WAL1095952 bytes。没有新依赖、后台模型或新常驻服务。这些是实测样本，不是长时间 NIM 与所有并发场景的资源保证。

## 回滚与后续正式验收

隔离回滚演练已通过：把当前生产旧 Memory 代码复制到临时目录，仅将 schema 版本接受常量改为2，能够读取、检查带新增表的隔离数据库并保留旧曲目。实际回滚按主说明执行：停止 bridge、恢复 code-before.tgz、加 schema2 接受补丁、启动；保留当前数据库，不降低 user_version、不覆盖新增音频评价。gateway 不动。

下一步：

1. 刷新/重连 Cove 工具目录，在官方 ChatGPT 新窗口确认能看到 `jarvis_round_begin` 等工具。当前开发对话仍缓存旧工具目录，因此不能仅凭本窗口旧列表判断部署失败。
2. 使用主说明中的标准提示词，说“小贾，开始一轮音乐探索”。运行期间保持前台工具调用，结束探索后核对所有实际播放曲目都进入本轮待审听记录。
3. 在同一窗口上传对应完整音频，确认歌曲与版本，保存评价后分别确认收藏结果。
4. 说“小贾，结束本轮”。只有 finalize 返回 COMPLETED 才算结束；缺音频、版本不符、写入失败或 UNKNOWN 应保留并报告。
5. 单独记录真实网易云验收结果。未经用户上传音频，不把生产已部署写成真实审听已通过。

明确限制：完整音频真实性依赖官方 ChatGPT 对附件的如实声明，服务端不分析音频；保守的旧 sidecar UNKNOWN 可能继续阻止清理，即便某次新工具结果为 FAILED，也必须先核对所有未决审计；长期容量增长目前提供记录增量和当前字节数，尚无过去字节数时序；原 Bridge 内存队列持久化不属于本轮重构范围。

最终发布一致性核验：23 个 manifest 文件与15个编译文件均与服务器暂存版本逐字节一致（mismatches=[]）；生产 integrity_check=ok、foreign_key_check 错误0、audio_reviews=0；双服务 active。没有伪造审听数据。
