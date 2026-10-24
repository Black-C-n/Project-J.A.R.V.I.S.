# 当前 Cove 入口与 Memory 工具复核

时间：2026-10-21 北京时间09:56–09:58。只读检查，没有重启、改配置或触发音乐写入。

## 实测
- 服务器 http://127.0.0.1:8788/mcp tools/list：HTTP 200，34项。
- 服务器 http://127.0.0.1:8788/mcp/music tools/list：HTTP 200，34项。
- 两个列表均包含：jarvis_memory_health、jarvis_memory_get_context、jarvis_memory_upsert_track、jarvis_memory_record_session、jarvis_memory_update_task、jarvis_memory_prepare_action、jarvis_memory_finalize_action。
- 公网 https://textile-representatives-passing-purchases.trycloudflare.com/ 返回200，service=cove-private-gateway。
- 公网 OAuth protected-resource 元数据返回200，resource/authorization_servers均为同一域名。
- 未认证公网 /mcp tools/list 返回401，这是正常鉴权结果，不是工具列表缺失。
- 当前会话已有 Cove 插件的 netease_together_now 只读调用成功；09:56:36–37 同服务器 gateway 日志出现 /mcp 200/202。返回歌曲ID与播放观测时间与本机后端一致，支持该连接经当前 gateway 到达同一后端。
- 当前会话已提供的 Cove 工具共22项，jarvis_memory_*为0项。不能声称当前 ChatGPT 会话已加载新记忆工具。

## 源码证据与边界
private-gateway/gateway.mjs 仅对 /mcp 执行OAuth鉴权后proxy；保持原路径转发到127.0.0.1:8788，响应体直接pipe，不做工具名单过滤。/mcp/music只在后端提供，并不通过该公网gateway发布。因此七工具在现有 /mcp 后端注册，当前公网入口路由未将其过滤。

本次没有取得或修改ChatGPT的OAuth令牌，没有直接抓到公网已认证 tools/list 原始响应。入口暴露判断基于后端实时列表、正在运行的gateway转发源码、当前插件成功调用及相应日志；与直接抓包证明区分。

建议在ChatGPT Cove连接详情刷新工具元数据，再新开对话检查并调用jarvis_memory_health。当前结果与连接元数据尚未刷新相符，但未仅凭缺失推断唯一原因（也可能存在宿主工具暴露设置）。
官方依据：https://developers.openai.com/plugins/deploy/connect-chatgpt （Refresh metadata）。
