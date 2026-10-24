# J.A.R.V.I.S. Enhanced 部署交付（2026-10-23）

## 实际结果

Enhanced API v4.41.1 已部署到 `/opt/jarvis-enhanced-v4.41.1`，systemd 服务 `cove-enhanced`，仅监听 `127.0.0.1:3001`。启用开机启动、失败重启、Node 堆192MB、服务内存上限320MB、CPU80%、网络超时与禁止隐式写入重试。上游应用日志关闭以避免凭证进入日志；systemd 保留服务生命周期记录。

原有 Enhanced4.37.0/公网3000进程仍保持原样，未替换其用途。本次 Cove 仅访问新回环地址实例。现有登录会话复用成功，无须扫码。没有重置登录、账号或音乐人格。

生产 Cove 已接入7个新增工具，总数53→60；`/mcp`、`/mcp/music` 均验证。原有53个工具完整定义逐项比对相同。网关PID616276在部署中未变。新增写入权限保持关闭。

## 工具及能力

| 工具 | 用途 |
|---|---|
| netease_enhanced_catalog | 分页发现动作和精确参数Schema |
| netease_enhanced_explore | 专辑/歌手/歌单搜索，歌曲/专辑/歌手资料、歌曲/专辑列表、相似资源、歌词/逐字歌词、百科、曲风、新歌/新专辑、榜单、历史日推、私人FM、关注作品、视频、红心数、话题 |
| netease_enhanced_comments | 热门/最新评论、按评论ID读取父评论与回复、自己的评论、收到的回复 |
| netease_enhanced_events | 自己/他人动态、关注动态流、在有限分页内定位动态详情 |
| netease_enhanced_social | 用户公开资料、关注/粉丝、通知 |
| netease_enhanced_account | 身份、等级、收藏专辑/歌手、曲风偏好、日历、听歌报告/排行/时光机 |
| netease_enhanced_write | 评论、回复、评论点赞/取消、普通动态发布/删除/可见范围、关注/取消、资源收藏、资料/头像、歌单编辑/封面/删除/排序 |

原有歌曲搜索、歌单创建/歌曲管理、日推、听歌历史继续复用旧工具。关注歌手的新专辑通过收藏歌手列表和逐歌手 artist_albums 查询。

默认返回5条，上限10条，完整新增工具结果默认6000字节；均可配置。长歌词、百科、简介、评论按需分段。保留ID、分页标识、内容偏移；截断列表时保留续读位置，签名分页防止篡改。只输出一份JSON文本，不重复输出相同 structuredContent。临时音乐信息不自动存入 SQLite。

## 验证

服务器Node22构建通过，最终全量回归196/196通过。专项19项包含：凭证过滤、完整响应大小、翻页不漏ID、分页签名、Unicode歌词/长评论恢复、准确父评论查询、任意路由拦截、关闭写入零网络、超时UNKNOWN重启后去重、并发去重、200不冒充成功、误删/外部歌单拦截、限频以及评论/回复/点赞分路由。

生产MCP只读验收通过：动作目录与参数Schema、歌手搜索、歌曲评论和楼层、自己的动态、关注、账号身份。写入工具在生产测试仅返回WRITES_DISABLED，未产生去重日志或公开内容。

额外只读验证成功：歌曲/专辑资料、歌手热门/全部歌曲与专辑、相似歌曲/歌手/歌单、新歌、历史日推日期、曲风列表/歌曲/专辑/歌手、歌词、音乐百科、私人FM、榜单、关注作品、红心数、话题、用户资料/关注/粉丝/通知、收藏列表、曲风偏好、等级、听歌足迹和日历。部分列表为空是账号当前无内容，不是发帖测试。

旧工具只读回归通过：memory_health、round_get_status、get_personality、together_now、realtime_status、歌曲搜索、我的歌单、每日推荐。当前无活动一起听连接；未声称真实播放、聊天、完整审听或收藏流程经过线上写入验收。这些路径由既有回归测试覆盖，真实验收需用户入房。

## 限制与未验证项

- 新专辑接口在扩展验收中返回上游502，保留明确错误；未声称成功。
- 指定历史日推日期、逐字歌词、年度报告是否有数据依账号/歌曲/平台而定；年度接口文档仅覆盖2017—2023。
- 动态详情没有独立直达接口，使用指定用户的有限动态页定位；未找到时返回分页信息。
- 动态删除和可见范围目标必须在本人最近100条内确认；排序要求完整列表且不超过100首。受保护待审歌单与系统歌单不能通过新增编辑工具修改。
- 头像/封面支持管理员预先放入独立assets目录的PNG/JPEG，最大512KB；此次无图片素材，未真实上传。
- 所有真实社交、资料、歌单写入仅Mock验证，留给用户最终验收。无法回查或回查不匹配时返回UNKNOWN，不能重复发送。

## 数据、备份及文件

现有SQLite没有新增表、改表、清空或重写历史评价。部署停止bridge的窗口内，对两个数据库的结构与行数，以及memory全记录指纹进行了前后比对，一致。运行中的原有播放证据监听仍可按旧逻辑产生记录。

服务器备份：`/var/backups/jarvis-enhanced-20261023`，含在线SQLite备份、原代码、部署前代码、旧/新工具定义、数据库比对与验收日志。新增独立去重文件位置为`/var/lib/cove-enhanced/writes.json`；写入关闭时不会创建。

新增代码：`src/enhanced/{client,compact,operations,reader,register,writer}.ts`；修改`src/mcp.ts`仅接入注册。新增`test/enhanced.test.ts`、`docs/ENHANCED_USAGE.zh-CN.md`和`ops/{enhanced-bootstrap.cjs,cove-enhanced.service,deploy-enhanced.py}`。生产还增加`/etc/systemd/system/cove-bridge.service.d/40-enhanced.conf`。构建输出对应`dist/src/enhanced/*`及`dist/src/mcp.js`。

## 用户后续操作

刷新官方ChatGPT中的Cove工具列表或重新连接。先调用`netease_enhanced_catalog`，再读取一首歌的热门评论和指定楼层。

按最初要求，写入尚未开启。需要最终真实验收时，明确批准开启`ENHANCED_WRITES_ENABLED`；管理员修改40-enhanced.conf并daemon-reload/restart bridge。随后依次进行单条歌曲分享→远端读回→单条评论→准确回复→点赞/取消→关注，每步检查ID和结果。UNKNOWN先读回核对，不能重发。无需重新扫码登录。

详细参数、分页、图片准备、写入开关、去重与频率配置见`docs/ENHANCED_USAGE.zh-CN.md`。
