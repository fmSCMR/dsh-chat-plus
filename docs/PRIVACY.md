# 隐私、恢复和保留 / Privacy and recovery

本插件通过宿主认证、仅限本机所有者的接口工作。不会主动向第三方上传对话。查询读取有权访问的本机会话。模型请求、标题生成、工具、宿主原生搜索和遥测由 DSH 自行管理。本插件无法替你控制这些外部行为。

所有相对路径以下均基于 DSH_HOME，默认是用户目录下的 .dsh。数据是本机明文或压缩文件，未额外加密。

| 项目 | 内容及清理时机 |
| --- | --- |
| chat-plus/journal-v2.json | 设置、标题、关联 ID、时间、校验摘要、收藏标签与备注。收藏不另存原文，失效后备注仍保留到取消收藏。删减来源会保留到手工恢复。 |
| chat-plus/vault/记录编号 | 整段会话日志，默认 7 天。可设 1 天、30 天、永久或撤销期后删除。过期在插件运行时检查，停用期间不会清理。清空和彻底删除不可撤销。 |
| sessions 下的原件与副本 | 消息删减后原件归档，副本继续使用。原件不随短时撤销到期而消失。两者可能被 DSH 索引。 |
| chat-plus/temporary | 临时聊天工作目录。结束后只处理匹配的本机会话日志。空目录、工作文件、标题痕迹、宿主缓存、索引、备份、附件和服务端记录可能保留。异常退出后请重新打开临时列表，核对后再次结束。 |
| chat-plus/exports | 导出文件由用户自行管理。不会随删除、取消收藏、停用或卸载清理。 |
| chat-plus/install | 前一个本地插件链接、启用状态、安装事务校验值。 |
| settings.json、state.json、trash（旧版 chat-plus 下） | 原地保留，仅兼容读取。未知内容不自动恢复、搬动或清理。 |

恢复时，原工作区不存在会尝试未分组恢复。标题相同不会合并，ID 或目录冲突时保留独立保管文件。若出现冲突，请暂设永久保留，退出宿主并备份整个 chat-plus 与 sessions，勿重命名会话 ID 或修改日志。无法校验时不要清空。若需彻底移除，请在卸载前先恢复需要的内容、清理不需要的记录并备份，再退出 DSH，卸载后由用户逐项检查遗留文件。

脱敏是模式匹配。导出只提取用户和助手的可见文本块，可选工具事件类型，不写入原始请求、工具参数、结果正文、系统消息、开发者消息、推理块和模型配置。可见正文中的未知密钥、口述密码和自定义标识仍可能漏掉。导出后请检查，Markdown 交给第三方渲染时可能加载链接资源。静态 HTML 转义文本，并阻止外部资源和脚本。

Local files are not encrypted by this plugin. The default trash retention is seven days. Archived originals, exports, personal notes and legacy records persist until managed separately. Temporary chats are written to disk. Ending one removes its verified local session log only. DSH caches, attachments, server logs and backups can remain. Review every export before sharing.
