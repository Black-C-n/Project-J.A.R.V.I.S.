# 收藏／取消收藏修复部署

2026-10-22 已部署到 47.116.64.108 的 `/home/admin/cove-resonance`。

## 修复内容

- 绕过 SDK 将布尔 false 错转为 true 的 like 包装函数；使用已有私有、限时传输，保持请求中的实际布尔值。
- 普通收藏、取消收藏与轮次收藏统一使用真实 liked-list 前置检查和写后回读。只有状态匹配才返回成功；HTTP 200 本身不再代表成功。
- 操作前持久化 claim，最多写一次；超时、回读失败或状态不匹配保留 UNKNOWN，禁止重放。
- 同一首歌两个方向的 DISPATCHED／UNKNOWN 在 SQLite 事务内互斥；manualGrant 不能绕过。
- 历史 OTHER/unlike UNKNOWN 和重置留下的防重放记录均受保护。
- 更新工具说明。没有修改 schema、连接凭据、gateway、Listener 协议或 Bridge 队列逻辑。

## 验证

- 本地完整测试 169/169，TypeScript 构建通过，git diff --check 通过。
- 使用生产源代码与相同依赖建立隔离目录 `/home/admin/cove-like-repair-20261022`，Node 22.23.3 下完整测试 169/169，构建通过。
- 新增 8 项回归：false 请求值、ACK 与实际状态不一致、独立回读、已达目标不写、读取失败、网络结果不确定、跨连接并发、旧 UNKNOWN 和重置防重放。
- `/mcp`、`/mcp/music` 各 53 个工具，已确认加载新版说明。
- 使用生产编译客户端和数据库备份副本，对 4 首历史歌曲分别检查普通收藏、取消收藏、轮次收藏：12/12 被拦截，网络读取与写入均为 0。
- 独立数据库检查确认主库 17 表仍全为 0，观察和摘要输入仍为 0，13 条防重放记录逐行未变；schema、完整性、外键正常。
- `jarvis_round_get_status` 为 rounds=[]；音乐人格为 null。
- 待审听 0、Lab 0、喜欢 4。没有调用真实收藏／取消收藏，没有重放历史 UNKNOWN，没有创建测试轮次或音频评价。

## 服务与备份

生产 ESM 模块缓存要求重启 bridge 才能加载代码；已在无待处理聊天消息、无已保留事件、无活跃 Widget Listener 的检查后执行一次 bridge 停启。bridge 新 PID=1030467；gateway 始终 PID=616276，没有重启。NIM 已重新连接，credentialsReady=true、lastError=null。Listener 服务端点和工具正常，未启动新的监听或声称完成新窗口端到端验收。

服务器备份目录：`/var/backups/jarvis-like-repair-20261022/`。

包含两份通过 SQLite backup API、完整性和外键检查的数据库快照、`code-before.tgz`、文件清单、测试日志、配置哈希及部署记录。部署前后凭据配置哈希、gateway PID 均一致。数据库恢复不属于代码回滚；部署脚本发生错误时只回滚代码并保留数据库。

## 仍需手工处理

历史剩余歌曲：3387014105《小船》、21969945《To The Sky》、1432898602《惊蛰记》、2653415582《赴梦》。请在小贾账号官方客户端取消收藏。新版代码已实际拦截这些歌曲的自动重放；部署修复不解除 UNKNOWN 保护。
