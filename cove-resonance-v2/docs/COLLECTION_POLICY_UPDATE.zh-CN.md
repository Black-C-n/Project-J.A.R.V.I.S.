# 收藏规则更新（2026-10-21）

用户明确取消“必须完播才能收藏”和可信自然完播证明要求。本规则覆盖旧 v0.2 文档中的完播门槛说明。

- 加入歌单、喜欢均无需完播记录或 manualGrant；旧参数保留兼容。
- 经现有播放状态处理确认切换歌曲后，上一首记作 COMPLETED，原因 SONG_CHANGED。包含手动切歌及 HTTP 状态同步；不声称网易云历史计数或设备实际发声得到证明。
- 保留持久化发送记录、历史结果不明写入拦截及歌单成员校验。数据库仍承载防重记录，不迁移或清空数据。
- 播放观察失败不再单独阻断收藏；发送记录库不可用时仍无法安全记录写入。

本地 144/144 测试、构建和 git diff --check 通过。服务器 Node 22.23.3 隔离暂存环境 144/144 测试、构建通过。

暂存目录：`/home/admin/cove-collection-policy-stage-20261021`。
回滚目录：`/root/cove-collection-policy-backup-20261021`，包含原文件归档、发布文件哈希及只读检查结果。

回滚时停止 cove-bridge，将 code-before.tgz 解包至 /home/admin/cove-resonance，再启动 cove-bridge。数据库和 gateway 不需要回滚。

已部署至 47.116.64.108。发布文件哈希一致；/mcp 与 /mcp/music 均36工具、只读检查通过。bridge PID1018147、NRestarts=0；gateway PID616276保持不变。未进行真实收藏或播放控制测试。
