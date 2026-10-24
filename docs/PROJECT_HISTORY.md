# 项目历程与证据

时间均按原记录标注。没有证据的日期不补写。开发者在 2026-10-24 的归档说明提供了项目起源、栗游之名及真实探索经历；这些作为参与者回顾保存，与部署验收和 Git 提交分开。

| 时间 | 记录与成果 | 证据 / 边界 |
| --- | --- | --- |
| 2026 年 10 月 | 希望 J.A.R.V.I.S. 拥有自己的网易云账号，探索音乐、形成偏好；账号角色名“栗游” | 项目所有者的归档回顾，非推断的 Git 创建日期 |
| 2026-10-04 | 本地上游基线 `e63cfa5`，提交标题 `docs: clarify Docker runtime compatibility` | 本地浅克隆仅含一个提交；这是 Cove 上游时间，不是 J.A.R.V.I.S. 全部开发史 |
| 2026-10-20 | 历史导入源码保存五首歌及一次早期任务快照 | `src/memory/history.ts` 明确标为用户确认快照；不等同于后来正式完整音频审听，归档未重导入 |
| 2026-10-20 | Cove V2 升级、播放/Listener 链路及延迟调查 | `history/升级记录.md`；Quick Tunnel/SSE 及宿主链路限制没有被自动消除 |
| 2026-10-21 | Memory 入口复核、v0.2 sidecar、收藏策略调整 | `../cove-resonance-v2/docs/JARVIS_MEMORY_ENTRY_VERIFICATION.md`、`JARVIS_MEMORY_V02_PROGRESS.md`、`COLLECTION_POLICY_UPDATE.zh-CN.md` |
| 2026-10-22 | v0.3 轮次、正式音频评价、人格版本和维护机制部署 | `JARVIS_MEMORY_V03_DELIVERY.zh-CN.md` 记录 schema 2、161/161 隔离验证；交付时尚未真实审听验收 |
| 2026-10-22 | 曾执行一次明确授权的历史数据重置；之后修复 like/unlike 与音频评价入口 | `history/jarvis-reset-20261022.md`、`jarvis-like-repair-deployment-20261022.md`、`jarvis-audio-review-deployment-20261022.md`；这是过去的操作，本次归档不执行重置 |
| 2026-10-22 | 第一次正式音乐探索，后来又有第二轮、第三轮 | 所有者回顾：播放、审听、评价、收藏与记忆确实发生；本次不导出生产内容，不虚构每轮时间和曲目 |
| 2026-10-22 | Vue + Python 只读 Dashboard 部署 | `../jarvis-memory-dashboard/DEPLOYMENT.md`：六类页面、独立服务；原记录的视觉验收未执行 |
| 2026-10-23 | Enhanced v4.41.1 独立实例与 7 个扩展 MCP 工具部署 | `history/jarvis-enhanced-deployment-20261023.md`：53→60 工具，读取验收，写入初始关闭；没有借此宣称全社交验收 |
| 2026-10-23 | 多轮普通动态发布 HTTP 250 诊断；独立登录、请求 profile、Token 候选研究 | `history/jarvis-publish-250-diagnosis-20261023.md`：多次单次授权尝试均未恢复发布，Token 替换撤回；保留 UNKNOWN 和候选代码 |
| 2026-10-24 | 所有者决定暂停研发，整理私有归档；纪念首页、自由输入入口与服务器倒计时 | 本次归档任务及 `ARCHIVE_REPORT.md`；没有新增音乐探索、账号操作或数据库测试 |

## 如何阅读原始资料

原始部署报告保留当时的判断及后续更正，不能把早期方案当最终状态。尤其 v0.2 的收藏门槛已被后续策略更新，v0.3 初次交付的“未验收”也不否定后来由参与者报告的正式探索。已撤回的 SDK Token 候选只作为排查轨迹保存。

本地原仓库上游 remote 为 `yanceydaisy/cove-resonance`，J.A.R.V.I.S. 的多项改动未提交。此次独立归档保持模块路径，从安全检查后的文件快照建立新仓库，不改写原历史、不伪造历史提交，也不把新仓库误推给上游。原浅克隆完整历史不可在本地证明；归档仅声称检查了本地实际存在的对象。
