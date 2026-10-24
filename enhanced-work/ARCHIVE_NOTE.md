# 历史实验目录

这里保存 Enhanced 部署、只读审计、真实单次发布诊断与候选修复脚本。它们不是安装向导，也不构成新的发布授权。`authorized-publish-*` 会触发真实社交操作，`delete-latest-round.py` 等历史管理脚本可能修改数据；归档期间没有运行这些脚本，恢复时也不要批量执行。

`sdk-token-candidate-*` 为已撤回的候选，并未解决 HTTP 250。`verification.md` 是较早检查点，最终状态应参照 `../docs/history/jarvis-publish-250-diagnosis-20261023.md`。

`upstream/` 是 Enhanced v4.41.1 源码快照，保留 MIT LICENSE 和锁文件；不包含 node_modules、生成图谱、运行日志、原始登录二维码、真实请求正文、压缩发布包或歌曲样本。部分上游文档截图也未复制，运行核心 API 不依赖这些图片，原文件仍留在工作目录。业务数据不在本目录。
