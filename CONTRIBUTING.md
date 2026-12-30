# 参与开发 · Contributing

请使用 Windows、Node.js 24 和 Windows PowerShell 5.1。运行时使用宿主提供的 React。修改界面时编辑 `ui/` 下的源文件，并一起提交生成的 `client.js`。

```powershell
node scripts/client.mjs
node --test tests/*.test.js
node scripts/build.mjs
```

请为删除、迁移、恢复相关改动提供覆盖失败路径的测试。仅使用临时目录和合成对话。请勿提交个人配置、日志、真实聊天或凭据。对宿主兼容性的声明应注明 DSH 版本和验证环境。

Use Windows, Node.js 24 and Windows PowerShell 5.1. Edit the UI sources under `ui/` and commit the regenerated client. Run the commands above before sending a pull request. Include failure cases for deletion, recovery or migration changes. Use synthetic sessions and temporary directories only. State which host version and environment you verified.
