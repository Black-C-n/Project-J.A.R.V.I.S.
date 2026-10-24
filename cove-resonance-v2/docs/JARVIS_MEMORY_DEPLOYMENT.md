# Memory v0.1 交付与生产验证记录

验证完成时间：2026-10-21 01:44 UTC / 北京时间09:44。按用户最后明确授权，已部署至47.116.64.108。

## 测试结果

| 环境 / 验证 | 结果 |
|---|---|
| 本地 Node 22.23.3 完整回归 | 120/120 通过：99项已有 Cove 测试 + 21项 Memory 测试 |
| 生产服务器隔离暂存目录、Node 22.23.3、admin 用户 | npm run build 成功；npm test 120/120，通过耗时约28.45秒 |
| 本地默认 Node 24.12.0 | 首轮完整114/114；最终 Memory 21/21；构建成功 |
| git diff --check | 通过 |
| CLI 初始化、重复迁移、历史导入两次、检查、备份、恢复和恢复库检查 | 全部通过，仅本地隔离库 |
| 多进程竞争同一发送权 | 四个进程中仅一个获得许可 |
| 写锁冲突 | 明确 DATABASE_BUSY；锁释放后可成功写入 |
| UNKNOWN / 崩溃窗口模拟 | 不重复发送，可经新证据确认；ACK 单独不能确认 |
| 线上新旧工具兼容 | /mcp 与 /mcp/music 均为34工具；原27个完整定义一致 |
| 线上空库在线备份与新路径恢复 | integrity_check / foreign_key_check 均为ok |

测试覆盖列表与实现位于 `test/memory.test.ts`；没有真实网易云写入测试。安全检查未把服务器密码写入仓库、配置、脚本、数据库或日志。期间遇到 npm 缓存权限和 SCP 沙箱网络限制，使用明确的工具权限升级后完成，并非代码失败。

## 实际部署

- 应用：`/home/admin/cove-resonance`；运行用户admin；Node v22.23.3。
- 暂存与测试：`/home/admin/cove-memory-stage-20261021`；完整测试日志 `test-results.log`。
- 发布包：`/root/jarvis-memory-v01-release.tar.gz`；SHA-256 `7a030551d736e30bd273546422c884312f7bcf048398afaa409462b57f16bcc4`。
- 回滚资料：`/root/cove-memory-backup-20261021/code-before.tgz`、`tools-before.json`、`unchanged.sha256`、`unchanged-check.txt`、`smoke-after.jsonl`、`service-before.txt`。
- 生产数据库：`/var/lib/cove-memory/memory.sqlite`；目录0700，文件0600，admin所有。
- 备份目录：`/var/backups/cove-memory`；目录0700，admin所有。
- systemd新增独立配置：`/etc/systemd/system/cove-bridge.service.d/30-jarvis-memory.conf`，只设置 JARVIS_MEMORY_DB、JARVIS_MEMORY_BACKUP_DIR 和 UMask=0077。
- 仅重启 cove-bridge；cove-gateway PID仍为616276。没有更改网易云登录、Cookie、鉴权或会话代码。
- SHA-256核对确认 `src/server.ts`、`dist/src/server.js`、网易云源文件和编译文件、gateway源码均未改变。
- 监听仍为 `127.0.0.1:8788` bridge 与 `127.0.0.1:8787` gateway；无新端口。
- gateway未授权请求仍返回401；未绕过或变更认证。未进行真实 ChatGPT 客户端重新连接验证，只确认服务端工具发现与调用；客户端缓存如未刷新，需要重新连接后再试。

生产发布的是记忆源码与编译文件、mcp注册文件，以及package.json、配置示例、忽略规则、兼容测试、只读检查脚本与文档。保留了生产原有loopback监听补丁和此前歌单修复。

## 生产只读检查

两个端点的 health 均返回：schema_version=1、foreign_keys=true、journal_mode=wal、synchronous=2(FULL)、database_bytes=126976、wal_bytes=0、capacity_warning=false。

两端点 get_context 均为空，personality=null；原有 `netease_together_now` 只读调用正常。没有测试播放、收藏、歌单写入或发送聊天消息。

空库在线备份：

`/var/backups/cove-memory/jarvis-1792547051421-69f0bbda-6ecb-4555-aa18-eeaa48fcea26.sqlite`

恢复演练库：

`/home/admin/cove-memory-stage-20261021/restored-production-empty.sqlite`

恢复库完整性与外键检查通过，计数为 tracks=0、sessions=0、decisions=0、tasks=0、personalities=0、requests=0。生产未导入历史样例，数据库已就绪等待后续明确记录操作。

## 资源观测与后续

部署前系统可用内存约981MiB、空闲磁盘约23GiB。bridge MemoryCurrent：部署前113221632 bytes（约108MiB），启动后峰时观测154255360 bytes，稳定后115470336 bytes（约110MiB）；NRestarts=0。两次采样不是精确的模块开销或压力测试，不能据此保证未来负载。当前空库124KiB，无新增常驻服务或外部依赖。

后续应监控容量、WAL与备份配额；按需要显式导入历史，导入前先备份；真实歌单写入前重新读取远端真实状态。尚未实现人格演化、自动任务执行、自动音乐探索、Bridge队列持久化或强制包裹旧音乐工具，这些不属于本版。

## 回滚

如果需要回滚应用注册，管理员在维护窗口执行以下命令。保留数据库和备份，以免丢失部署后产生的记忆；不覆盖数据库：

```sh
sudo systemctl stop cove-bridge
sudo tar -xzf /root/cove-memory-backup-20261021/code-before.tgz -C /home/admin/cove-resonance
sudo rm -f /etc/systemd/system/cove-bridge.service.d/30-jarvis-memory.conf
sudo systemctl daemon-reload
sudo systemctl start cove-bridge
```

新增 memory 文件可以保留，旧mcp注册不引用它们。gateway无需重启。正式数据库恢复需要恢复到新路径并显式切换配置，详见 `JARVIS_MEMORY.zh-CN.md`。
