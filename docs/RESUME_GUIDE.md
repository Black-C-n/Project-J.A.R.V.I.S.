# 恢复开发交接指南

项目暂停，源码与技术线索保留。恢复前先重新确认目标：自主音乐生活与偏好演化，而不仅是评价流程验证。不要直接运行历史发布、删除、回滚或清理脚本。

## 当前模块状态

Bridge、Memory、Enhanced 和只读 Dashboard 已有部署。生产源码与本地 Cove `src/`、`ops/` 文本在归档日一致，换行符差异已单独识别。OAuth 网关从服务器补存。社交普通动态发布仍 HTTP 250；其他未真实验证写入不得假定可用。原内存 Bridge 队列未变成 SQLite 队列。

## 依赖

- Cove：Node 22，TypeScript；原生产记录为 Node 22.23.3。使用其 `package-lock.json`，不擅自升级。
- Dashboard：Vue 3 / Vite；package 要求 Node `^22.18.0 || >=24.12.0`；Python 至少 3.9（使用 `Path.is_relative_to`），生产使用 `/usr/bin/python3`，SQLite 需支持现有 schema。
- Enhanced：保留 v4.41.1 上游快照及 `pnpm-lock.yaml`；原生产入口为 `ops/enhanced-bootstrap.cjs`。不要把上游 `npm start` 等价于本项目带限制的部署。
- 部署依赖 Linux、systemd、Nginx、HTTPS 与外部网易云/NIM、ChatGPT MCP 连接。Python 运维助手用 Paramiko，但 Dashboard 运行本身只用标准库。

## 安全的本地阅读与启动

以下仅供恢复时使用，本次归档未执行数据库初始化或业务测试。所有命令在新的本地目录运行，不能指向 `/var/lib/cove-memory` 或生产挂载。

```powershell
cd cove-resonance-v2
npm ci
$env:TOGETHER_ENABLED = 'false'
$env:NETEASE_COOKIE = ''
$env:BRIDGE_HOST = '127.0.0.1'
$env:PORT = '18788'
$env:ENHANCED_WRITES_ENABLED = 'false'
$env:JARVIS_MEMORY_DB = ''
$env:JARVIS_EVIDENCE_DB = ''
npm run build
npm start
```

这只启动没有真实账号连接的本地 Bridge，不代表能完成网易云业务。先检查当前 shell 没有通过其他文件注入生产认证信息；Node 不会自动读取所有 `.env` 文件，恢复部署时要明确采用哪种加载方式。

需要演示数据库时，可在 Cove 目录执行 `npm run memory -- init --db .memory-test/demo.sqlite`，只允许新建隔离路径。不要使用 `import-history` 当通用初始化，它带有历史快照语义。sidecar 初始化入口是 `node --import tsx src/memory/evidenceCli.ts init .memory-test/evidence.sqlite`。DDL 以源码为准，旧 SQL 文档不是完整 schema 2。

在 Dashboard 目录安装锁定依赖后 `npm run build`。另设本地环境，再 `python server/app.py`：

```powershell
$env:MEMORY_DB = (Resolve-Path '../cove-resonance-v2/.memory-test/demo.sqlite').Path
$env:DASHBOARD_SECRET = (python -c "import secrets; print(secrets.token_hex(32))")
$env:COOKIE_SECURE = '0' # 仅本地 HTTP；生产 HTTPS 保持 1
$env:PORT = '18790'
python server/app.py
```

浏览 `http://127.0.0.1:18790`，空白或任意文字均能进入。该服务只读 SQLite，不负责初始化数据库。`npm run dev` 是前端开发入口，不能假定有同源数据 API。页面倒计时使用浏览器时钟及固定 `+08:00` 截止时间，到期不执行关机或数据操作。

## 部署位置与外部服务

| 服务 / 数据 | 原位置与用途 |
| --- | --- |
| Cove Bridge | `/home/admin/cove-resonance`，`cove-bridge`，回环 8788 |
| OAuth Gateway | 同目录 `private-gateway/gateway.mjs`，`cove-gateway`，回环 8787 |
| Enhanced | `/opt/jarvis-enhanced-v4.41.1`，`cove-enhanced`，回环 3001 |
| Dashboard | `/opt/jarvis-memory-dashboard`，`jarvis-dashboard`，回环 8790，经 Nginx 443 |
| Memory / evidence | `/var/lib/cove-memory/memory.sqlite`、`playback-evidence.sqlite` |
| Enhanced 操作状态 | `/var/lib/cove-enhanced/`：写入去重、独立凭证和私有诊断；具体配置以原服务器为准 |
| Dashboard 配置 | `/etc/jarvis-dashboard.env`；旧密码 hash 可保留但纪念入口不使用它 |
| HTTPS 配置 | `/etc/nginx/sites-available/jarvis-dashboard` 与服务器证书目录 |

重新配置网易云会话、Enhanced 独立 Cookie/设备上下文、OAuth 网关密码与状态文件、HTTPS 公网 origin、ChatGPT Cove 连接及工具目录。模板见 `docs/config/`。不可复用仓库占位值作为凭据。独立 Listener 可参考 `ops/vps-listener/`，其存在不证明本项目已全天自主运行。

## 数据备份与迁移

**Git 不含真实历史数据库。** 服务器到期为 **2027-01-11 23:59:59 Asia/Shanghai**；到期前应由所有者安排脱离该服务器的加密备份。仓库归档没有完成这项数据托管。

活跃 WAL 库应使用 SQLite backup API 或现有备份 CLI，不能只复制主文件并忽略 WAL。主库、sidecar、Enhanced 去重/UNKNOWN 记录与原配置分别保管，以免恢复后重复外部写入。先在全新隔离目标上恢复并检查，禁止覆盖现有生产文件或降级 `user_version`。

`memory/cli.ts` 提供 init/migrate/check/backup/restore；restore 要求显式 `--from` 与 `--test-target`。迁移会变更数据库，只在新副本与完整备份准备好后执行。恢复生产需要单独计划，不能机械重跑历史 `deploy-*.py`。

## 推荐顺序

1. 保存服务器外的加密数据与配置副本，记录校验和与版本；原库和 UNKNOWN 防重状态保留。
2. 阅读本归档的限制、历史及架构，确认新的研究目标与成本条件。
3. 本地安装锁定依赖，隔离恢复数据库，只读打开 Dashboard。
4. 恢复私有网关与网易云认证，先检查读取和身份，不重发历史 UNKNOWN。
5. 恢复官方 ChatGPT 的工具元数据，单独确认 Listener 消费模式。
6. 如决定继续研发，再分别验证人工审听闭环、独立运行条件与人格研究；公开社交动作重新取得具体授权。

重要入口：`src/profiles.ts` 的会话约束，`src/mcp.ts` 的工具注册，`src/memory/registerV03.ts` 的轮次与人格工具，`src/enhanced/register.ts` 的动作目录，`private-gateway/gateway.mjs` 的认证边界。历史测试结果见部署报告，本次仅构建纪念前端，没有重跑它们。
