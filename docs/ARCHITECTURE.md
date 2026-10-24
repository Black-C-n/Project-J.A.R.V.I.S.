# 暂停时的系统架构

归档日期：2026-10-24。依据实际源码、部署记录及本次服务器文件比对。这里的“已部署”只表示部署存在，不等同于全天自主运行或所有业务已通过真实验收。

```mermaid
flowchart TD
  U[Sir / 官方 ChatGPT 会话与人工音频附件] <--> H[ChatGPT 模型]
  H <-->|MCP / OAuth| G[private-gateway :8787]
  G <--> B[Cove Bridge :8788]
  B <--> Q[内存事件队列 / ACK / 回复路由]
  Q <--> L[Widget Listener 或 Long-wait]
  L <--> H
  B <-->|Together Worker / NIM| N[网易云一起听与聊天室]
  B <-->|账号与播放工具| A[网易云音乐接口]
  B <--> E[Enhanced API :3001]
  E <--> A
  B <--> M[SQLite Memory schema 2]
  B <--> P[Playback evidence sidecar schema 1]
  W[浏览器纪念页 / Vue] --> X[Nginx HTTPS :443]
  X --> D[Python 只读 Dashboard :8790]
  D -->|mode=ro / query_only| M
```

## 模块与目录

| 目录 | 职责与状态 |
| --- | --- |
| `cove-resonance-v2/src/bridge/`、`queue.ts`、`listener-html.ts` | 已实现 Bridge、队列、Widget 与长等待协议；队列仍在内存中 |
| `cove-resonance-v2/src/netease/` | 已部署 Together/NIM 接入、状态同步、歌词上下文、播放控制、账号与歌单工具 |
| `cove-resonance-v2/src/memory/` | 已部署轮次、评价、操作防重、人格版本、维护和 SQLite 数据层 |
| `cove-resonance-v2/src/enhanced/` | 已部署扩展读取和受控写入入口；公开发布仍受 HTTP 250 阻断 |
| `cove-resonance-v2/private-gateway/` | 本次从服务器补存的 OAuth 网关源码及原测试；认证状态和密码不归档 |
| `cove-resonance-v2/ops/` | 部署历史脚本、独立 VPS Listener 方案；保留脚本不代表已运行所有脚本 |
| `jarvis-memory-dashboard/` | Vue/Vite 前端与 Python 标准库只读 API，独立 systemd 服务 |
| `enhanced-work/upstream/` | Enhanced 上游源代码快照；非本项目原创，保留原许可证 |
| `enhanced-work/` | 排查、单次授权发布、候选修复及部署脚本；仅作历史资料，不应批量运行 |
| `docs/history/` | 原始部署、修复和诊断记录 |

## 调用与数据流

`server.ts` 创建内存队列、播放状态和 Together Worker，`mcp.ts` 注册工具。`profiles.ts` 提供 `/mcp` 与 `/mcp/music` 后端入口；现有私有网关的公网入口以 `/mcp` 为准，不能推断后端的每个路径都被公网代理。

聊天事件 FIFO；状态按 `stateKey` 合并为最新值。SSE 只是唤醒提示，权威数据从队列同步获得。需要回复的事件保持背压，回复按原 `replyRoute` 返回，使用 fingerprint 和发送进度防止同一运行期间重复发送。队列与回复进度不因此获得崩溃后的持久化能力。

Widget 与 Long-wait 是同一队列的替代消费者，不能同时使用。Long-wait 的单次等待最多 45 秒，要求一个已经运行的模型回合；它不会自行开启新 ChatGPT 会话。上游跨宿主验证记录与本项目部署记录分开理解。

正式审听由官方 ChatGPT 接收人工音频附件并提交结构化评价。服务端验证字段、版本、来源引用及收藏条件，不在服务器上自动听音频，也无法独立证明附件真实性。`DIRECT_AUDIO`、`PARTIAL_AUDIO`、`TEXT_ONLY` 不可混用。

## SQLite 结构与责任

Memory 主库包含曲目、任务、观察、音乐决策、审计、人格快照，以及 v0.3 的探索轮次、轮次曲目/观察、音频评价及详情、轮次操作、人格详情、文本摘要与处理记录。schema 2 共 17 张表；准确 DDL 以 `src/memory/schema.ts` 和 `v03Schema.ts` 为准。旧 `docs/JARVIS_MEMORY_SCHEMA.sql` 仅描述早期结构，不能单独用作当前完整初始化脚本。

独立 `playback-evidence.sqlite` 的 8 张表在 `playbackEvidence.ts` 中定义，记录播放证据、事件、防重 claim、拒绝、人工 grant、房间序号、组织游标和评价输入。歌曲切换可被当前规则记为 `COMPLETED/SONG_CHANGED`，不证明自然完播、设备发声或官方听歌计数。

写入的 `UNKNOWN` 保留原义；恢复前先读回外部结果，不盲目重复请求。人格由 ChatGPT 综合后通过来源 hash、版本校验保存，不能从“有快照表”推断已经形成独立人格。

Dashboard 只读主库；表与字段白名单不包含认证材料和请求账本。2026-10-24 按所有者要求改为纪念性入口，任何文本或空白均可建立浏览会话。它是公开可读档案，密码框不再提供访问控制；Cove OAuth 与账号写入接口保持独立。

## 部署边界

Bridge、Gateway、Enhanced 与 Dashboard 均是独立进程。应用配置、OAuth 状态、网易云 Cookie、真实数据库、私钥在服务器私有目录，不进入 Git。历史独立公网 3000 服务并未在此次归档中处理；归档未改变该既存暴露面。原 Quick Tunnel/SSE 局限与生产网关历史回归问题见原记录，恢复时需要重新核对。
