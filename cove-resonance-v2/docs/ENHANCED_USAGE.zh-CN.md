# J.A.R.V.I.S. Enhanced 扩展使用说明

新增 7 个工具：netease_enhanced_catalog、netease_enhanced_explore、netease_enhanced_comments、netease_enhanced_events、netease_enhanced_social、netease_enhanced_account、netease_enhanced_write。

先调用 catalog 获取分组 action 清单，再指定 group/action 获取精确 paramsSchema。读取工具共用 action、params、limit、maxBytes、page、detail、textOffset、textLimit。默认5条，服务器最大10条，完整工具响应默认上限6000字节；管理员可配置最大20条与16384字节。返回 nextPage 时，保留相同 action/params/limit/detail 传入下一次。分页标识带签名，不可自行构造。

评论讨论优先 comments/thread：params={kind:"song",songId:"29764564",commentId:"24731624"}。返回指定父评论与关联回复。detail=true 可按 textOffset/textLimit 阅读长评论，按 nextContentOffset 续读。歌词、简介、百科按 nextTextOffset 续读。列表内容为摘录，不构成已经听过音频的证据。

write 明确区分 comment、reply、comment_like；publish 支持 text/song/album/playlist，正文140字。每次业务操作分配唯一 requestId。UNKNOWN 禁止重试，先用 write/action=status 与原 requestId 查询，再用只读工具核对远端。去重记录独立位于 /var/lib/cove-enhanced/writes.json，不写现有 SQLite。相同内容会持续去重；管理员清理前须逐条核对，不能删除 UNKNOWN 后重发。

初始 ENHANCED_WRITES_ENABLED=false。用户明确批准启用自主写入后，由管理员将 /etc/systemd/system/cove-bridge.service.d/40-enhanced.conf 中该值改为 true，再执行 systemctl daemon-reload 和 systemctl restart cove-bridge。默认间隔120秒，每24小时最多20次。无需逐条手工批准，但仍应按目标和平台规则决策。

删除与覆盖要求 confirmId 与目标一致并检查所有权；待审歌单18510674160与系统歌单受保护。歌曲排序要求完整歌曲列表，最多100首，避免用部分列表覆盖。动态删除/可见范围只接受在本人最近100条中确认的目标。动态详情采用有限用户动态页定位；找不到时可翻页，不会扫描全部历史。

头像和歌单封面只接受管理员预先放到 /var/lib/cove-enhanced/assets 的 PNG/JPEG 文件名 assetId，最大512KB，不接受任意URL或任意文件路径。缺少素材时应先准备素材。

原有歌曲搜索、歌单创建、歌单歌曲管理、日推、听歌记录、一起听与记忆工具继续复用。关注歌手的专辑可先查询收藏歌手，再按 artist_albums 分页读取。年度报告接口只记录上游文档支持的2017—2023；实际是否可读受账号与平台限制。

刷新官方 ChatGPT 的 Cove 工具列表或重新连接后，首先调用 catalog，再验收评论读取。需要真实写入时，先明确启用开关，再依次测试一条歌曲分享、读回动态、一条歌曲评论、准确回复、点赞/取消点赞、最后关注；每步核对结果，不对 UNKNOWN 重试。

2026-10-23：探索轮次取消固定30分钟窗口。恢复轮次和播放登记不再检查历史deadline；开始审听或finalize仍会结束探索阶段。该变更不修改数据库结构或历史轮次。
