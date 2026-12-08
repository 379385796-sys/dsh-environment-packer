# v0.7.6 — 环境备份改为 Agent 可直接读取的文件夹

> 当前版本说明。历史版本的 Release Notes 保留在 [docs/history/](docs/history/) 与 [Releases](https://github.com/379385796-sys/dsh-environment-packer/releases) 中。

## 中文

### 主要变化

- 环境备份改为 **结构化文件夹**：目标 DSH 中的 Agent 可以直接读取、理解并据此恢复，不需要任何恢复程序。
- **取消独立恢复器**：恢复 WPF 页面、启动器、迁移引擎与旧 ZIP 读取全部移除。
- 支持 **通过自然语言恢复环境**：把文件夹路径交给 Agent，由它检查环境、适配路径、必要时询问用户并验证结果。
- **解除旧 ZIP 环境归档的固定容量限制**（单文件 128 MiB / 总量 2 GiB / 6 万条目），改为流式复制。
- **不再保存 API Key**：采集阶段排除凭据文件并清空配置中的密钥字段，provider/model/baseURL/参数保留。
- 保留成熟的离线备份与异常处理机制：助手接管、进程检测、任务锁、读租约、中断处理、异常清理、逐文件完整性校验。
- 更新插件界面与使用帮助（备份 / 备份记录 / 使用帮助）。

### 使用方法

在原 DSH 中创建环境备份文件夹；在目标 DSH 中提供该文件夹的实际路径，并告诉 Agent 恢复环境：

> 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

### 重要变更

- v0.7.6 **不兼容**旧版 ZIP 环境备份，不提供转换器。
- **API Key 需要用户重新配置**。
- **工作区工程文件需单独准备**。
- 恢复效果取决于实际 Agent 能力、目标宿主及数据兼容性。
- 备份完整性验证不等同于所有私人业务数据恢复认证。

### 已知边界

- 历史会话正文、第三方插件私有库、附件可能含用户曾粘贴的敏感内容；Packer 只排除已识别的凭据文件与字段。
- 无法安全改写的大配置文件保持原样并记入 `meta/coverage.json`。
- 仅支持 Windows x64；原生工具需按平台重新获取。

## English

### What changed

- Environment backups are now a **structured folder** that the Agent in the target DSH can read, understand and restore from — no restore program required.
- **The standalone restorer is gone**: the recovery WPF page, launcher, migration engine and old ZIP reader were removed.
- **Restore by natural language**: hand the folder path to the Agent; it inspects the target, adapts paths, asks only when it cannot decide, and verifies the result.
- **The old ZIP capacity caps are gone** (128 MiB per file / 2 GiB total / 60,000 entries); files are streamed.
- **API keys are no longer stored**: credential files are excluded and secret fields are cleared, while provider, model, base URL and parameters remain.
- The proven offline mechanics are unchanged: assistant hand-off, process detection, task lock, read leases, interruption handling, cleanup and per-file verification.
- The settings UI and help text were updated (Backup / Backup records / Help).

### How to use

Create the backup folder in the old DSH. In the target DSH, provide the folder path and ask the Agent to restore:

> Read this DSH environment backup folder and restore it according to this machine's actual environment. If anything is uncertain, pause and ask me.

### Important

- v0.7.6 is **not compatible** with old ZIP environment backups; there is no converter.
- **API keys must be re-entered.**
- **Workspace project files must be prepared separately.**
- Results depend on the target Agent, host version and data compatibility.
- Integrity verification is not a guarantee that private business data was restored.

### Known limits

- Historical session bodies, third-party plugin databases and attachments may still contain secrets the user pasted; Packer only excludes recognized credential files and fields.
- Large configuration files that cannot be rewritten safely are kept as-is and recorded in `meta/coverage.json`.
- Windows x64 only; native tools must be obtained per platform.


## 预发布状态（v0.7.6 首个 Release）

本版本以 **Pre-release** 发布，原因是两项核心验收尚未在真实宿主中完成：

| 验收项 | 当前状态 |
|---|---|
| 自动化回归（17/17，含容量、凭据、会话索引、UI 组件） | 通过 |
| 容量真实跨越（单文件 130 MiB / 总量 2.18 GiB / 62,126 个文件） | 通过 |
| 独立冷备份助手真实界面（浅色 + 深色） | 通过（截图见 docs/images） |
| 隔离 DSH 宿主中插件安装、加载、显示 0.7.6、README 与描述渲染 | 通过 |
| 设置页在真实宿主中的截图（浅/深、中/英、成功/失败/记录） | 未完成 |
| 全新 DSH 中「只给文件夹路径 + 自然语言」由目标 Agent 完成恢复 | 未完成 |

上述两项需要在真实交互桌面中操作，本机自动化只能做到隔离实例启动与页面读取。它们完成后会以 v0.7.6 正式版重新发布（同一版本号的 Release 会由 Pre-release 转为正式，安装包不变）。

发布门禁未全部满足前，请把本版本当作「可试用的预发布」而不是验证完成的正式版。
