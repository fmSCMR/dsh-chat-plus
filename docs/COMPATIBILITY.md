# 兼容性 / Compatibility

| 环境 | 核验结果与范围 |
| --- | --- |
| Windows + 0.4.0-rc.1 Web Host | 使用本机桌面安装内的应用模块和隔离 web profile，未登录。实测插件路由、会话服务、JSONL v4 Zstandard、React 插槽和部分交互。 |
| 0.4.0-rc.1 桌面载体 | 在独立 DSH_HOME 使用 Electron CLI 管理临时 desktop profile。真实桌面窗口、账户、工具执行和其他插件组合尚未通过端到端验证。 |
| 0.3.0-rc.4 | 仅旧版本历史环境。无本版本实测，不接受自动安装。 |
| SQLite、早期日志、其他版本、网络共享 | 不支持回收移动。脚本只接受已检查版本。 |
| Node.js 24，Windows PowerShell 5.1 | 本地构建和测试。无需 npm 依赖。 |

Only Windows with the inspected DSH version is targeted. The isolated Web Host and desktop CLI are separate test surfaces. The signed-in desktop UI, tool execution, alternate storage and earlier releases have no compatibility guarantee.

