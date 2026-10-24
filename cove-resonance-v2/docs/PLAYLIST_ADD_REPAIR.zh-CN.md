# 网易云歌单添加修复记录（2026-10-20）

本地项目：`D:\Doc_2\cove-resonance-v2`。
线上只读核对目录：`/home/admin/cove-resonance`。
本次没有部署、重启服务、修改账号或执行真实歌单写入。

## 定位与证据

原调用链：

```text
netease_add_to_playlist
→ client.updatePlaylistTracks
→ SDK playlist_tracks（写入操作）
→ /api/playlist/manipulate/tracks
→ SDK 返回 {status:200, body:{status:200, body:{code:200,...}, cookie:[...]}}
→ client.call 检查外层 body.code（undefined）
→ NeteaseApiError("playlist_tracks", null)
→ MCP SDK 返回 isError=true
```

原添加工具没有写后验证，也没有调用 MCP `netease_playlist_tracks`。
不要混淆 SDK 写入操作 `playlist_tracks` 与 MCP 读取工具 `netease_playlist_tracks`。
Mock 已复现嵌套成功响应，以及 SDK 遇到 512 后将歌曲 ID 重复拼接、再次写入的行为。

线上 Node 为 22.23.3，NeteaseCloudMusicApi 为 4.32.0。线上以下文件的 SHA-256 与本地修改前一致：

| 文件 | SHA-256 |
| --- | --- |
| src/netease/client.ts | e1e1b84c943fb03516c2bdf7d05a1b46a879d6d2d4163d38903f02eb734abde9 |
| src/netease/accountTools.ts | e0e4635db56b912d1b55921208803d867a37a48be1f6d9335be5716cd66e0293 |
| SDK module/playlist_tracks.js | 882688ccb3053cf93910d1ab8d80ebacb7e89309145191fcee747b4b12714a8c |

另核对线上 dist：仍检查外层 code，并直接 await updatePlaylistTracks 后返回成功。

已确认：该返回结构不兼容足以解释“写入成功却报 playlist_tracks failed”；SDK 隐式重写是额外风险。
未确认：没有原始两次请求响应，不能逐次还原历史事件；最近 7 天 bridge journal 中相关错误字符串计数为零。MCP SDK 会将 handler 异常变为工具错误，项目及所检查 gateway 源码没有找到 `INVALID_ARGUMENT` / `RuntimeException` 包装实现，因此其最终包装来源仍未证实。

没有证据将故障归因于网易云同步延迟、privacy=10 或登录失效。读后同步延迟是此次防御性处理的场景，不是已证实的历史根因。

## 修改内容

- `src/netease/accountTools.ts`：添加工具调用新流程；保留旧字段，增加状态、逐歌曲结果及诊断字段。
- `src/netease/client.ts`：增加完整 trackIds 检查及添加入口，不修改一起听或认证代码。
- `src/netease/playlistAdd.ts`：前置检查、单次写入、有限只读验证、共享并发/未决状态保护。
- `src/netease/playlistTransport.ts`：复用固定版本 SDK 传输源码，通过局部 CommonJS 加载隔离其原始错误日志，并给 axios 增加超时和取消信号。不会修改全局 console、axios、require.cache 或 node_modules。
- `test/playlistAdd.test.ts`：Mock、SDK 缺陷复现与 MCP 内存传输回归测试。

`netease_my_playlists` 仍只返回第一页，`netease_playlist_tracks` 仍默认 50 首、最多 100 首。这些公开工具的参数和结果未改变。内部成员检查直接使用与 SDK playlist_detail 相同的 `/api/v6/playlist/detail` 参数（n=100000, s=8），不依赖分页歌曲详情；校验 playlist.id、trackCount、trackIds 完整性，包含不可播放歌曲 ID。缺字段或数量不一致时不写入。

本地 SDK 的直接函数调用没有经过其 HTTP server 缓存层，也未发现此传输层读缓存。无法排除网易云上游快照暂时陈旧。

## 状态与兼容性

保留 `ok`、`playlistId`、`songIds` 和原输入 schema；新增：

| 字段 | 含义 |
| --- | --- |
| status | SUCCESS / UNKNOWN / FAILED |
| alreadyExists | 所有目标歌曲在前置检查时已存在 |
| songs | 每首去重后歌曲的状态及 alreadyExists |
| diagnostics | 写入是否发起、写入结果与数字 code、验证次数、错误阶段/类型及原因 |

SUCCESS 只表示观察到全部目标歌曲存在，不声称一定是本次添加产生。
UNKNOWN 表示无法确认全部目标存在，也没有可靠依据把未决项判为失败。
FAILED 表示有明确拒绝且没有 UNKNOWN 项；批量中可同时有已经存在的 SUCCESS 项，需查看 songs。

只有 SUCCESS 才返回 `ok=true`。UNKNOWN / FAILED 是正常结构化业务结果，不抛成参数错误，不设置 MCP isError。
旧调用方可以继续读取原字段，但不得把所有 `ok=false` 都当成“可以重写”。自动任务应检查 status；UNKNOWN 后只读查询或交由人工处理。`retryWriteAllowed=false` 是保守的自动重写禁令。

写入响应 200 仅记录 ACKNOWLEDGED；缺失 code、512、408、5xx、超时/异常保留 UNKNOWN。400/401/403/404 视为明确请求/授权/资源拒绝，但仍尝试读取，实际观察到歌曲存在时以存在为准。

前置读取失败时没有发起写入，仍返回 UNKNOWN，并通过 `writeAttempted=false` 与 `PREFLIGHT_UNAVAILABLE_NO_WRITE` 明确区分，避免把“没能检查”当成确定失败。

## 次数、超时与幂等边界

1. 一次前置全量 ID 检查，读取逻辑超时 3 秒。
2. 输入歌曲先去重，只写缺少的 ID，一次调用最多发送一次写入；写入逻辑超时 5 秒。
3. 至多 3 次只读验证，分别等待 0 / 250 / 750 毫秒；每次逻辑超时 3 秒。
4. 歌单传输实际网络请求另有 2.5 秒 axios timeout 与 AbortSignal 取消。超时不能证明远端没有执行写入。
5. 整个流程逻辑等待预算约 18 秒（不含事件循环阻塞），无无限循环。
6. 每次验证使用单个完整快照，不拼接不同快照来伪造全量成功。

守卫是模块级共享的，覆盖同一进程内每个 HTTP 请求新建的 client 和两个 MCP profile。按会话 Cookie 的 SHA-256（只作内存键，不记录）+ playlistId 隔离，同歌单并发调用直接返回 UNKNOWN。

写入前登记未决歌曲，只有观察到存在或收到明确拒绝才清除。状态不明的后续调用只读验证，不会再次写；含未决歌曲的整个批量也不会写入其他歌曲。无自动 TTL。未决记录总数达到 10000 时拒绝新写入并返回 UNKNOWN，避免内存无上限增长；不会通过淘汰记录恢复写入资格。

**这不是持久化的 exactly-once 保证。** 服务重启、多进程/多副本、Cookie 更换会使守卫失效或分离；外部客户端也不受这个锁控制。陈旧读快照下仍有跨边界重复请求风险。长期无人值守如需跨重启保证，后续应增加持久化操作日志与账号级分布式协调；本次没有为此扩大部署或存储架构。重启或更换 Cookie 后，历史 UNKNOWN 不应自动重放。

已确认成功的记录会释放未决保护。若之后再次出现陈旧的“歌曲不存在”快照，也可能重新发送请求；前置检查与远端写入不是原子事务。外部删歌后再加歌也属于新的操作。没有网易云提供的幂等键或事务支持，不能承诺跨这些场景绝对不重复。

未来确实需要重新添加曾失败的歌曲时，应先人工核实上游状态；不要靠重启服务清空未决记录来“修复”。

## 日志与影响范围

新增日志只包含工具名、歌单/歌曲 ID、阶段、状态、数字响应码、验证次数、确认到的目标 ID、固定错误类别。不会记录 Cookie、Token、账号密钥、原始响应或异常 message。

隔离 SDK 传输的原因是原 SDK 的 `console.log('[ERR]', answer)` 可能包含响应 Cookie。只屏蔽此次添加流程的 SDK 原始输出，其他工具的日志行为未全局修改。该局部加载依赖固定版本 SDK 的内部文件布局；升级 SDK 必须重新运行回归测试。

一起听队列、监听、聊天室、实时状态、切歌、播放控制、OAuth gateway、登录认证、环境变量及部署配置没有修改。删除歌曲仍走旧实现；相同 SDK 缺陷在旧删除路径可能存在，未顺带改变其行为。

## 验证

新增 21 个测试覆盖用户提出的全部 7 类场景，另覆盖：

- 重复输入、多次调用、并发请求、跨调用对象守卫、容量上限。
- 512/502/缺失 code 不盲目重写，显式拒绝后实际存在优先。
- 读取和写入超时；部分成功/未知；不合并不兼容快照。
- 超过 100 首及私密歌单 Mock、完整 ID 校验。
- 原 SDK 成功响应嵌套与隐式重复写入复现。
- 传输日志脱敏、网络取消信号、MCP SUCCESS/UNKNOWN/FAILED 输出 schema。

未调用真实歌曲添加 API，没有重复添加用户给出的两首歌曲。

最终验证结果：

| 检查 | 结果 |
| --- | --- |
| npm test（本机默认 Node 24.12.0） | 99/99 通过 |
| 完整测试（临时 Node 22.23.3，与线上一致） | 99/99 通过 |
| npm run build | 通过 |
| git diff --check | 通过 |

原有 78 项测试全部保留并通过，包含两个 MCP 入口、监听/ACK、队列、聊天室、实时状态、播放确认、切歌、插队和退出一起听。未执行线上真实账号写入验收，因此不把 Mock 通过等同于所有网易云边界都已实测。

## 部署步骤（仅供获明确批准后执行）

当前实际服务为 `cove-bridge.service`；另有 `cove-gateway.service`，本次无需更改 gateway。

1. 先停止自动任务发起新的歌单添加，核对是否有历史 UNKNOWN 待处理。服务重启会丢失进程内守卫及原有内存队列，应安排维护窗口。
2. 在独立暂存目录使用 Node 22.23.3、原 package-lock 安装依赖，执行 `npm test`、`npm run build`；不要在运行目录更新依赖。此补丁没有依赖/锁文件变更。
3. 核对运行目录中这两个旧源码文件仍匹配上述基线；若线上已有更新，先合并，不能直接覆盖。
4. 在服务器备份代码（不复制或输出凭证），例如：

   ```bash
   backup="/root/cove-playlist-code-$(date +%Y%m%d-%H%M%S).tar.gz"
   tar -C /home/admin/cove-resonance -czf "$backup" src/netease dist/src/netease
   ```

5. 将已验证的 4 个 `.ts` 和对应的 4 个 `.js` 文件上传到暂存目录。获批准后，在维护窗口复制到运行目录对应位置。保持文件属主/权限与旧文件一致；不要覆盖 `.env`、systemd 单元、gateway 或 node_modules。
6. 执行 `systemctl restart cove-bridge.service`；这一步本次未执行。
7. 检查 service active、MCP 初始化和 tools/list、歌单只读查询，以及一起听状态。先做只读验收，不把真实歌曲写入作为默认冒烟测试。若需真实写入验收，另行授权。

## 回滚步骤（仅供获明确批准后执行）

1. 停止新的自动添加任务，保留 UNKNOWN 操作记录，避免重放。
2. 使用第 4 步实际备份路径恢复：

   ```bash
   tar -C /home/admin/cove-resonance -xzf /root/实际代码备份文件.tar.gz
   systemctl restart cove-bridge.service
   systemctl is-active cove-bridge.service
   ```

3. 旧 client/accountTools 恢复后不会引用新增模块；遗留的新模块文件不参与旧流程，不必冒险递归删除。检查 MCP 与只读状态，无需重启 gateway。
4. 回滚会恢复旧版误报/隐式重复请求风险，应继续暂停无人值守歌单写入，直到修复重新上线。
