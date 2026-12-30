# 已知限制 / Known limitations

- 本版不能安全释放其他组件创建的实时 Agent。整段移除会拒绝正在生成、活跃任务、分支依赖、未释放会话，以及目录含额外文件或多个格式世代的情况。请停止任务并重新启动，保持目标会话未打开。工作区附件不会随会话清除。
- 消息删减对支持的文本事件生成可继续的副本。原件归档，不宣称物理删除。含工具、附件、压缩、未知扩展或不安全引用的记录会拒绝。发生中断后请查看删减来源，恢复原件，按 ID 区分副本。内容变化或无法证明写入已停止时保留所有版本。
- 搜索按需扫描，长历史耗时取决于磁盘和日志规模。插件的排除规则不改变宿主原生索引。归档原文需先在宿主取消归档。长会话中尚未渲染的节点可能只能定位到对话。重建使节点身份改变时，收藏可能显示失效。
- 临时聊天保存在宿主磁盘中。清理不涉及原生索引、外部存储、附件和日志。若会话已被其他组件接管，请重启并在不打开该会话的情况下重试。禁用插件时不再提供额外工具限制。账号可用性、模型推理、工具实际运行及多插件组合未验证。
- 快捷键冲突检测仅覆盖宿主目录和常见保留组合。系统或外部软件占用可能无法发现。导出目录固定。磁盘失败或取消时请核对逐项状态。
- 回退支持绝对路径的本地链接，不回滚本地对话。版本检查严格限制已核验的 DSH 版本。未经完整桌面验收，请勿用于唯一一份重要历史。

Live sessions owned elsewhere, branches and complex message logs can be rejected. Originals remain archived. Search filters do not affect native indexes. Long histories may require manual navigation. Temporary cleanup cannot erase host or remote copies. Tool restrictions require an active plugin. Only absolute local links can be rolled back. This candidate has no signed-in desktop certification.
