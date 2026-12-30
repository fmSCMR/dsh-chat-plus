# 安装、升级、停用与回退

适用范围为 Windows 本地桌面 profile 和 DSH 0.4.0-rc.1。先启动一次 DSH 生成 profile，再完全退出。不要同时运行其他包管理命令。建议先备份整个测试环境。候选版仅供隔离试用。

1. 用 PowerShell 的 `Get-FileHash .\dsh-chat-plus-1.1.0-rc-windows.zip -Algorithm SHA256` 比对 SHA256SUMS.txt。校验和只能检查文件一致性。
2. 解压到仅自己可写、长期保留且不含链接的目录。不要直接在 ZIP 中运行，不要覆盖原来的插件目录。
3. 普通用户双击 scripts 下的安装.cmd。默认查找常用安装位置、注册表和本地盘根目录。也可指定可信的 DSH 安装目录。路径支持空格和中文。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -InstallDir "<DSH 安装目录>"
```

4. 脚本读取应用归档中的版本标识，使用宿主自带运行时、pnpm 和 DSH 的 Electron CLI 载体。默认安装到 DSH_HOME 下的 profiles/desktop。依赖为 link，脚本重复执行不应重复添加。脚本保留已禁用状态。重启后在设置中检查启用状态、消息菜单及入口。
5. 升级时把新包解压到新目录，再执行新脚本。旧版 settings.json 在首次启用时导入。旧版 state.json 和 trash 原地保留，不执行旧版自动清理。发现旧 pending 或未知文件会显示提示。若旧版有待处理记录，先离线备份，核对原件和续聊后再迁移。禁止把旧状态复制成新日志。
6. 在插件页禁用后，重启可验证 UI 消失。卸载运行 `scripts\卸载.cmd` 或 uninstall.ps1。卸载保留 chat-plus 中全部恢复数据、收藏、设置和导出。再次启用可继续恢复，已过期的记录可能随即清理。停用前请将重要记录恢复出来，结束临时会话。
7. 回退运行 `scripts\恢复.cmd` 或 restore.ps1。只能恢复最近一次有效变更前的本插件链接和启用状态。旧目录必须保留。该操作不回滚会话数据。1.0.0 不识别 1.1.0 的保管区，且可能执行旧 pending 的清理，存在旧待处理记录时不要直接启用旧版。
8. CLI 报错或发现其他插件配置不一致时，先检查当前 profile。请勿用旧 profile 整体覆盖。脚本不接管注册表包、相对链接或未知版本。pnpm 可能更新锁文件或留下失效链接。若遇到 writer.lock，先检查是否仍有宿主进程，确认异常退出后按下方说明处理。

锁由宿主进程持有。正常退出时释放，异常退出后下一次插件启动会检查旧进程是否已退出。无法判断时拒绝第二个写入进程。请勿在运行中手工解除锁。仅在所有宿主都已退出、已备份且已确认进程死亡时，将残留锁移到备份目录后再启动。

## English

Verify the Windows ZIP with Get-FileHash. Exit DSH, extract to a private permanent directory and run scripts/install.ps1. The optional -InstallDir argument selects the DSH folder. Keep the previous local link target for upgrades. Restart to activate. Disable through DSH or run scripts/uninstall.ps1 after closing DSH. Settings, exports and recovery data remain. scripts/restore.ps1 replays the last local dependency and enabled state only. Restore important data before downgrading. Legacy pending operations may run again under the older build. Never replace a whole profile from an old backup. Do not remove a running writer's lock.
