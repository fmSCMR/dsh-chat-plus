# DSH Chat Plus

Select and remove messages, recover conversations, search visible replies and start quick chats in DeepSeek Harness.

**[Download 1.1.0 RC 1](https://github.com/fmSCMR/dsh-chat-plus/releases/tag/v1.1.0-rc.1)** · [Report a bug](https://github.com/fmSCMR/dsh-chat-plus/issues) · [MIT](LICENSE)

![Message selection in a synthetic session](https://github.com/fmSCMR/dsh-chat-plus/raw/v1.1.0-rc.1/docs/images/selection.png)

Download the Windows ZIP and SHA256SUMS.txt from the release assets.

[简体中文](README.md) · [Compatibility](docs/COMPATIBILITY.md) · [Privacy](docs/PRIVACY.md) · [Limitations](docs/LIMITATIONS.md)

Windows release candidate for DeepSeek Harness 0.4.0-rc.1. Use a separate test profile. Desktop end-to-end validation remains open.

Exit DSH, verify the ZIP against SHA256SUMS.txt and extract into a permanent folder. Run `scripts/install.ps1` as a regular user, then restart. Use a new folder on upgrade and retain the old folder for rollback. See [installation](docs/INSTALL.md). No separate plugin manager is included.

- Use **Move to trash** for released JSONL conversations. Native permanent deletion bypasses this plugin. Undo lasts 10 seconds by default. Trash retention defaults to seven days.
- The sidebar bin opens management, search, saved messages, recovery and temporary chats. Ctrl and Shift select rows. Group actions skip pins. Export visible text to Markdown, TXT, JSON or offline HTML.
- Right-click a message to save it, add a note later, or create a revised copy. The original stays archived. Undo retains both sessions. External effects and files remain unchanged.
- Right-click a message and choose **Remove message range**. Click a circle to toggle one message. The blue double ring moves to your latest manual pick. Other selected messages are purple. **Select through here** adds the interval from the blue ring without moving it. If you uncheck the start, the most recent remaining manual pick takes over, followed by the most recent remaining range pick. Review each selected group before confirming removal. Unchecked gaps are retained. Escape exits selection. This follows the Remove message setting and always requires confirmation.
- Numbered separators mark turns. Right-clicking outlines the target. With confirmation enabled, verify the first and last affected messages and visible count, including unloaded history. If the conversation changes, open a new preview. Separators never enter exports.
- Temporary sessions persist until explicitly ended. Native indexes, caches, attachments, server records and backups may persist. Disabling this plugin can restore host tools.
- Ctrl+Alt+N starts Quick Chat. If the host reserves it for a new session, check the tooltip for Ctrl+Alt+Shift+N. Preferences affect future quick chats only. A working folder does not isolate tools from your system.
- Review exported files before sharing. Pattern matching cannot find every credential. Avoid uploading logs or private data in reports.

From the source ZIP, run `node --test tests/*.test.js` and `node scripts/build.mjs` on Windows with Node 24 and PowerShell 5.1. UI fragments are assembled into client.js. No npm install is needed. MIT.
