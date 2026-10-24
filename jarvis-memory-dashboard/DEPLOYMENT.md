# Deployment

Deployed at https://47.116.64.108 on 2026-10-22.

- Six live-data views: overview, library, timeline, personality, database browser, system.
- App: /opt/jarvis-memory-dashboard
- Service: jarvis-dashboard.service (enabled at boot)
- Read-only source: /var/lib/cove-memory/memory.sqlite
- Configuration: /etc/jarvis-dashboard.env (root-only)
- Access password: /root/jarvis-dashboard-access.txt (root-only, independent of SSH)
- Nginx: /etc/nginx/sites-available/jarvis-dashboard
- TLS: self-signed IP certificate; browser trust warning expected.
- Existing port-80 site and Cove services preserved.
- Backup: /root/jarvis-dashboard-backup-20261022-184507

Validation: production build passed; login, unauthenticated denial, six data endpoints and SQLite query_only passed. Browser visual QA was skipped at user request to deploy immediately.


## 2026-10-24 纪念性归档更新

按所有者最新要求，将首页改为纪念页面：栗游唱片封套、项目回顾、写给未来的信、真实档案入口，以及 2027-01-11 23:59:59（北京时间）的实时倒计时。密码框保留样式，接受空白或任意字符串；它不再保护页面访问，页面数据是公开可读的。Cove OAuth 与写入权限不变。

仅构建前端，未运行业务测试。部署前备份 `/root/jarvis-dashboard-archive-20261024-152648`；仅重启 `jarvis-dashboard`，PID 从 1036007 变为 1075766，active。Cove Bridge 1060746、Gateway 616276、Enhanced 1063889 均保持 active 且 PID 不变。配置文件 SHA256 前后相同；部署脚本未打开或修改 SQLite。

页面 title/favicon 后续静态更新无需重启。旧 PASSWORD_HASH 配置保持原样但入口不使用它。恢复历史私有入口时，先评估用途并使用备份源文件；不要覆盖真实数据库。
