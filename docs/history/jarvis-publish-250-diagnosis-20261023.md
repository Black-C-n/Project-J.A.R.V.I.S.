# 普通动态发布250诊断（2026-10-23）

用户明确授权一次真实发布测试，使用歌曲29452826和原正文。管理员单次测试标识 explicit_user_authorized_publish_test_20261023_01；独立防重记录 /var/lib/cove-enhanced/authorized-publish-test-20261023。测试前查询无相同动态；仅执行一次发布，没有自动重试。

结果：UNKNOWN，UPSTREAM_250，upstreamHttpStatus=250，upstreamMessage=安全验证分享异常。发布后本人动态列表为空。此信息明确表明分享安全校验异常，不能从此推断正文超长或登录失效。没有足够证据确认是特定设备参数还是平台账户风控导致。

已部署改进：保留经过凭证脱敏并限长的上游错误消息与HTTP状态；关闭Enhanced全局HTTP响应缓存，防止动态回查和其他POST请求读到旧响应；原有UNKNOWN和去重记录保持不变。197/197测试通过，包括250诊断脱敏、不自动重试。备份 /var/backups/jarvis-publish-diagnostics-20261023-152539。

下一步：用户在官方网易云客户端登录同一账号，尝试正常分享并处理客户端明确提示的安全验证。如官方客户端同样失败，应先由平台恢复分享能力。如官方客户端正常，后续排查第三方接口兼容性；本次一次授权已用完，不能继续发送公开测试。

后续：用户确认官方客户端分享正常。只读验证默认与XEAPI均识别账号8981623425；checktoken/v3 registered=true。发现当前会话未包含UID，而XEAPI加密报文从Cookie读取UID。仅新增写入的临时Client补齐由user/account核验的UID，原始Cookie及Cove旧工具不改。此为兼容性修正，尚不能认定解决分享250；没有再次发布。

用户再次明确授权一次真实测试：requestId=explicit_user_authorized_publish_test_20261023_uid_02，已补齐核验UID。发送前无相同动态；仅发送一次，仍返回HTTP250/安全验证分享异常，随后动态列表为空。UID缺失不是已证实的根因，兼容性修正没有解决发布问题。没有自动重试，原始UNKNOWN记录保留。

文档核对补充：v4.41.1调用前须知明确POST时间戳须在URL中；已新增单调唯一URL时间戳。文档允许仅MUSIC_U，不能把缺失完整Cookie断言为故障。verify/getQr需要上游返回verifyId/verifyType/verifyToken/params(event_id,sign)，不能根据250猜测这些值。新增私有挑战参数保存，MCP只返回opaque verificationRef，无Token泄露。深读crypto实现发现options.uid未被XEAPI明文构造使用，之前UID补齐不是有证据的修复。当前发布250根因仍未确认；本轮无实际发布。

第三次受控诊断调用（用户继续授权）仍250，无动态。错误结构仅含code/message/errDetail/resUrl等，未有顶层verifyId/verifyType/verifyToken，未能生成二维码。该次结构记录未保存errDetail/resUrl值，无法事后还原。现已补齐这些字段的私有诊断保存。新发现：server.js将loopback req.ip传给request，后者加X-Real-IP/X-Forwarded-For。新服务wrapper改为剔除loopback，仅省略无效来源头，不伪造IP。出口IP查询api.ipify失败，未使用猜测地址。该变更还未实际发布验证。

loopback来源头清理和私有诊断补充已部署，服务器全量202/202测试通过。备份/var/backups/jarvis-publish-diagnostics-20261023-154534。旧UNKNOWN记录不变。该修正后尚无公开发布测试。

第四次单次公开测试（用户明确授权）explicit_user_authorized_publish_ip_20261023_04：清理loopback转发头后仍返回250安全验证分享异常，回查动态0条，无重试。诊断文件4d1b6b45-fc3d-40c4-a5e1-bfaae87d1c95显示errDetail为空、resUrl为空、没有二维码参数，因此不能进入verify/getQr。省略loopback头未解决发布250，根因仍未定位。

独立扫码：首轮803后SimpleCookie解析失败且未保留凭证，用户重扫后第二轮803，采用保留Cookie对并过滤Set-Cookie属性的解析后，user/account确认同账号8981623425。独立凭证私存，原有Cove.env未改。准备Enhanced专用cookie文件及固定设备上下文，未公开发布。

独立会话已接入生产Enhanced，原.env SHA256保持一致。新增桥接与API的50-enhanced-session.conf指向私有cookie.txt，cookie带已登录设备上下文，API启动使用同一deviceId生成公钥。身份只读核验通过，服务active；203/203测试通过，无公开写入。备份/var/backups/jarvis-isolated-session-20261023-155652。尚未验证此会话能否解除分享250。

第五次用户明确授权的单次发布测试 explicit_user_authorized_publish_session_20261023_05：使用独立扫码新会话及固定设备上下文，仍HTTP250安全验证分享异常。查询本人动态0条，无重试。说明复用旧会话不是已验证的根因；发布仍未恢复，不能宣称修复。

离线请求审计：Axios和校验Token均用桩替换，networkRequestsSent=0。上游原始默认请求UA9.5.61/Android12，但x-appver9.1.65/x-osver16；当前独立Cookie确无os/appver/osver，确认使用该矛盾默认值。GitHub提交6ce6b84015(2026-07-26)明确share从默认加密改为xeapi/v3；不回退算法。新增只限share且缺省客户端参数时的统一profile9.5.61/Android12，保持MUSIC_U/deviceId和显式客户端参数，不改变其余接口。该修复尚无实际发布验证。

统一share缺省客户端profile已上线：离线真实request.js装配前x-appver9.1.65/x-osver16，装配后9.5.61/12，UA版本同时一致，网络发送0。服务器全量204/204测试通过。备份/var/backups/jarvis-share-profile-20261023-160611。尚未进行修正后的真实发布，不能声称250已解决。

第六次单次公开测试（用户回复“好”授权）explicit_user_authorized_publish_profile_20261023_06：查重后仅发送一次，仍返回HTTP250/安全验证分享异常；随后本人动态0条，没有重试。独立记录/var/lib/cove-enhanced/authorized-publish-test-20261023-profile。诊断90af0189-257c-4b8a-b17e-3d83423cb3e1确认errDetail/resUrl均为空。对齐客户端版本没有解决发布问题，根因仍未确认。

补充只读审计：分享网络发送被桩拦截（shareRequestsSent=0），实际读取一次实时易盾Token，非空32字符；真实Cookie提供MUSIC_U，各设备字段一致，密钥必要字段存在，profile版本9.5.61/12。只能证明字段存在，不能证明平台接受Token。三种用户动态读取方式eapi/weapi/xeapi均code200/events=[]/more=false/size=0，个人资料eventCount=0，identity/account相符。用户澄清官方App测试动态发布后已自行删除，因此空列表符合已知操作，不能推断账号不一致或官方发布未成功。

继续只读检查：公钥nextUpdateTime未到，公钥注册deviceId与登录Cookie一致。上游main的share_resource与register_checktoken_v3实现仍与部署代码一致（通过raw/main主源码核对）；v3直接读取/v3/b返回字符串，另一套v2实现调用Watchman SDK的getToken(BUSINESS_ID)。该差异是继续研究的候选方向，未证实v3无效，不能直接将v2替换为修复，也没有再次公开试发。GitHub API仓库请求404而网页/raw主分支可读，故未据此断言仓库下架或存在更新版本。

2026-10-23继续诊断取得新证据：从易盾官方配置加载器解析得到https://acstatic-dun.126.net/2.7.5_af2952a4/watchman.min.js，仅静态解析字符串字典，没有执行改写后的SDK。SDK的/v3/b处理器将响应数组第3项保存为WM_TID；其getToken业务流程另将r/d/b等字段封装编码后回调。Enhanced register_checktoken_v3却直接返回/v3/b第3项，二者语义不同。独立进程执行已有register_checktoken_v2只读探测成功，生成170字符SDK业务Token，耗时1934ms，未调用分享接口。

准备候选修正：仅XEAPI分享路径读取SDK业务Token，以请求头传入并关闭request.js的v3覆盖；空Token或32位hex值直接阻止发送。其他路径保持原选项。此为有源码依据的兼容性修正，尚未以真实发布证明解决250。

候选修正已部署，备份/var/backups/jarvis-share-sdk-token-20261023-195606。全量205/205测试通过，修正既有测试的TS类型断言后build和3项相关测试通过，git diff --check通过。离线加载真实request.js确认最终X-antiCheatToken保留SDK业务Token（发送0次）。本轮没有公开发布；不能宣称250已经修复。

第七次明确授权单次测试 explicit_user_authorized_publish_sdk_token_20261023_07：先查重，再使用SDK业务Token发送一次，仍HTTP250/安全验证分享异常，随后本人动态0条，没有重试。诊断引用1bf44c5a-44b9-4f12-b4f6-0b6d7aad1704。此次结果说明SDK替换未解决问题，且静态观察到两种Token语义不同并不证明XEAPI分享必须使用Web SDK业务Token；此前称此为明确问题的措辞过强，现纠正。撤回这项未经成功验证的生产Token替换，恢复既有上游v3路径，候选代码和测试另存enhanced-work/sdk-token-candidate-*以便追溯。

撤回确认：生产bootstrap与测试前备份字节一致；构建与2项相关测试通过，服务启动就绪。第七次错误errDetail/resUrl均为空。用户明确确认官方iPhone成功发布的是同一首歌、完全相同的正文，随后自行删除；因此内容本身失败的可能性进一步下降。尚无成功官方请求的网络对照，无法区分具体协议字段、安全Token接受规则或服务器环境风控；不能将任何一项假说写成已证实根因。

用户另外报告纯文字测试jarvis_textonly_20261023_2002_first失败。本地请求日志确认其UNKNOWN/UPSTREAM_250/retryAllowed=false，对应诊断fcee1685-e6ed-4970-ac09-7e826dae0c3d确实存在，errDetail/resUrl为空，无verificationRef。本轮仅只读检查。注意：使用生产writeSchemas.publish与SHA256复算，用户贴出的56字符纯文字正文及emoji后换行/空行/空格变体均未匹配该记录fingerprint。日志未存原文，无法还原差异；需取得实际工具调用JSON才能确认全部参数。此差异不否定用户报告，只限制逐字核对的结论。
