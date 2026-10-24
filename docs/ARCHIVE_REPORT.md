# Project J.A.R.V.I.S. 归档报告

归档日期：2026-10-24（Asia/Shanghai）。状态：**Paused / 暂停开发**。

## 归档范围

独立归档目录为 `D:/Doc_2/Project-J.A.R.V.I.S.-archive`。原 Cove 工作树与上游 remote 保持不变，没有 reset、clean、强推、删除功能或业务重构。归档内保留原模块组织：

- `cove-resonance-v2/`：Bridge、Listener、网易云适配、SQLite Memory、轮次/审听/收藏/人格、Enhanced 接入、测试及原始技术文档。
- `cove-resonance-v2/private-gateway/`：本次从服务器只导出源码补齐的 OAuth 网关，未导出状态或认证配置。
- `jarvis-memory-dashboard/`：Vue 前端、Python 只读 API、历史部署脚本及本次获授权的纪念界面改动。
- `enhanced-work/`：Enhanced v4.41.1 上游快照、原测试与调查脚本、已撤回候选、部署资料；附明确的历史脚本说明。
- `docs/history/`：原工作目录中的升级、数据库重置、音频评价修复、like 修复、Enhanced 部署和 HTTP 250 诊断报告。旧重置是历史事件，本次没有重复执行。

原始 `.planning/`、开发过程日志和发布压缩包保留在原工作目录，不作为可直接部署源码上传。原源文件复制清单与最终归档文件校验和分别记录，避免将纪念页面修改误当原始历史版本。

## 文档与配置

新增总 `README.md`，主要保留项目所有者给出的纪念叙事，并补充证据边界与技术索引。新增 `ARCHITECTURE.md`、`PROJECT_HISTORY.md`、`LIMITATIONS.md`、`RESUME_GUIDE.md` 及本报告。Dashboard 模板 README 改为实际说明，部署文档追加归档变化，Cove README 增加总归档指引，未覆盖原上游介绍。

新增 `docs/config/` 中的 Dashboard、OAuth Gateway、Enhanced 脱敏环境示例。保留原 `.env.example`、schema/migration 源码和 SQL 历史结构说明。未上传真实 SQLite，也未新增生产数据示例。原 `src/memory/history.ts` 内已有用户确认的 2026-10-20 历史导入常量（公开歌曲资料、时间和歌单 ID），按原实现保留；它不是匿名示例数据，本次没有执行导入。

## Git 与目标仓库

目标为 `Black-C-n/Project-J.A.R.V.I.S.`。GitHub API 核验 `private=true`、`visibility=private`、`permissions.push=true`；最初 `ls-remote` 无引用、仓库 size=0。归档使用独立 main 分支上传，不修改原上游 origin，不改变仓库可见性。

原本地 Cove 是浅克隆，仅一个可见提交 `e63cfa5`；主要 J.A.R.V.I.S. 成果原为未提交修改及未跟踪文件。本次检查全部本地对象，不声称已取得上游远端完整历史。归档以安全快照建立新历史，原仓库与本地历史仍在原位置，没有历史重写。

上传的最终执行结果、提交号及远端引用核对以交付消息和本地 `D:/Doc_2/.planning/archive-20261024/` 的执行记录为准。本报告随归档提交，无法在同一提交正文内自我包含其最终哈希。

## 敏感信息检查

执行源码/文档/测试与配置模式扫描，检查原已跟踪与未跟踪文件、所有本地 Git 对象（含不可达对象）、工作目录下压缩归档的可读条目，并对命中逐项复核；最终另核对 Git 暂存文件及禁止上传扩展名。规则包含私钥块、GitHub/常见服务 Token、JWT、Cookie、凭据 URL、硬编码认证字段与环境变量值。

初次扩展审查覆盖 867 个本地文本文件、20 个压缩包、61 个原 Git 对象；归档文件随后因交付文档和证据清单增加，最终清单见 `archival-evidence/file-manifest.json`。压缩包不上传，超大条目、依赖及二进制不是此文本检查的保证范围。

**未发现需上传的真实账号密钥、Cookie、SSH 私钥或密码；未发现本地 Git 对象中的真实凭据。** 本次用户提供的已知凭据另做精确内容匹配，归档与原 Git 对象均为 0 命中。候选命中为测试假值、明确占位值、代码中的环境变量/生成表达式，以及上游公开协议常量，详见 `archival-evidence/security-review.json`。扫描不构成绝对无敏感信息证明。

`.gitignore` 排除环境文件、认证文件、SQLite/WAL/SHM、备份、日志、完整音频、上传目录、缓存、依赖、构建物和历史压缩包。例外只允许明确的 example 配置。原协议常量及测试假值不替换，以免改变业务行为。

## 留在仓库外的重要资料

| 位置 | 类型 | 保管建议 |
| --- | --- | --- |
| 服务器 `/var/lib/cove-memory/memory.sqlite` 及 sidecar、WAL/SHM | 真实长期记忆、音频评价元数据、观察与防重记录 | 到期前使用在线 backup API 另存加密副本；不要只拷贝活跃主文件 |
| 服务器 `/var/lib/cove-enhanced/` | 独立登录、去重与 UNKNOWN 状态、私有风控诊断 | 分开加密保管；恢复时保留防重状态，不上传 Git |
| 服务器 `/etc/jarvis-dashboard.env`、Cove 环境配置、OAuth state、证书/SSH 材料 | 运行认证与配置 | 用密码管理器或加密存储保管，恢复时重新配置；本次没有下载这些内容 |
| `/root/cove-*backup*`、`/var/backups/jarvis-*` | 历史数据库与部署备份 | 结合原报告逐项核对，在服务器到期前转存；本次没有删除或代为迁移 |
| `/root/jarvis-dashboard-archive-20261024-152648` | 本次仪表板原代码与静态文件备份 | 需要恢复旧界面时使用，数据库不在其中 |
| 本地 `.memory-test/`、各 `.planning/`、`*.log` | 隔离数据库、开发记录和可能含隐私的诊断 | 原地保留，私密备份；不将它们冒充生产成果 |
| 本地根目录及 `enhanced-work/` 中 ZIP/TGZ/GZ | 历史发布快照，可能混有生成物或运行资料 | 保留原文件与校验和，作为离线私密档案，未上传 |
| `enhanced-work/enhanced-login-qr*.png`、`textonly-actual-input.json` | 登录流程二维码、实际输入记录 | 不上传；原文件未删除 |
| `enhanced-work/upstream/module_example/test.mp3` | 上游音频样本，版权状态未核对 | 不上传；原文件未删除 |

完整歌曲音频没有进入仓库。Git 源码归档**不是生产数据的离线备份**；服务器期限是 **2027-01-11 23:59:59（北京时间）**，如要保留真实记忆，需要另行安全转存。此次没有设置提醒或承诺自动续费。

## 运行影响与用户追加的界面要求

所有者明确追加：自由输入的密码样式入口、合适的纪念前端，以及服务器实时倒计时。因此界面不只撤销密码判断：新增唱片封套视觉、给未来的信、真实记录摘要与原页面入口；采用墨绿与纸色配色，兼顾小屏幕，倒计时在组件卸载后释放定时器，到期归零而不控制服务。

Dashboard 现在是**公开可读**的纪念档案；空白或任意字符串均可进入，密码框不再代表安全权限。仍保留只读 SQLite、字段白名单、同源校验和 HttpOnly 会话。原登录字段与运维配置未删除，Cove OAuth 和账号写入权限未改。

仅 `jarvis-dashboard` 在备份后重启，PID 1036007 → 1075766。Cove Bridge PID 1060746、Gateway PID 616276、Enhanced PID 1063889 均保持 active 且 PID 不变；Dashboard 配置文件哈希前后相同。没有停止、卸载或重启音乐服务，没有对数据库执行查询测试、写入、迁移、清空或重置。静态页面回读只是确认发布结果，不触发业务工具。

按要求不运行业务测试；仅执行前端生产构建以及归档必需的文件/Git/权限/敏感信息核对。旧测试结果作为历史记录保留，未声称本次重新通过。部署文件哈希与服务快照见 `archival-evidence/`。

## 恢复要点

先保全服务器外的加密数据与配置；再按锁文件建立本地隔离环境，恢复新副本只读浏览，核对外部身份与认证，最后才考虑恢复探索和公开操作。优先读 `RESUME_GUIDE.md` 与 `LIMITATIONS.md`，不要因代码中存在接口就将尚未验证的能力视为已完成。

**项目暂停，成果保留，未来可恢复。**
