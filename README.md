# DSH Environment Packer

**尽可能完整地备份，按你的意愿恢复。**

[![版本 0.7.7](https://img.shields.io/badge/version-0.7.7-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[下载与安装](#下载与安装) · [使用方式](#备份与恢复) · [文档](#文档与反馈) · [English](README.en.md)

Environment Packer 是面向 DSH（DeepSeek Harness）的环境备份插件。

它只做一件事：在你熟悉的环境里，把当前 DSH 环境尽可能完整地保存为一个**可读、可校验的结构化文件夹**——Profile、用户资料、历史会话、工作区关联、Agent 指令、插件与配置、本地安装包、记忆与 Skills。

恢复则交给目标环境里的 AI Agent：把备份文件夹交给它，用自然语言说明你想恢复什么，它读取备份、清单与恢复指南后，按你的意愿和实际环境完成恢复。

## 设计理念：备份与恢复分离

**Packer 负责备份，Agent 通过自然语言负责恢复。**

为什么不让备份工具顺便把恢复也做了？因为每一次恢复面对的环境都不同：

- 不同机器的路径、盘符和已有工作区不同；
- 源环境与目标环境的 DSH 版本、插件版本和配置格式可能不同；
- 目标环境往往已有自己的会话、记忆、模型配置和凭据，不能机械覆盖；
- 用户真正想要的是"只恢复这几个会话""保留当前模型配置""旧插件先停用"这类具体意图，而不是一套固定流程。

把这些判断交给具备文件操作能力的 AI Agent，比在备份工具里写死一套恢复逻辑更可靠，也更符合实际。因此 Packer 专注把备份做完整、做可读、做可验证，并提供清晰的恢复指南和索引；**你不需要学习或运行任何 Packer 专用恢复命令**。

## 工作方式

```text
当前 DSH 环境
  Profile · 用户资料 · 会话 · 工作区 · 插件 · 配置 · 记忆
        │
        │  Packer 离线冷备份：采集 → 凭据处理 → 索引与恢复指南 → 逐文件校验
        ▼
DSH-Backup-YYYYMMDD-HHMMSS/
  README.md · manifest.json · checksums.sha256 · docs/ · index/ · data/ · meta/
        │
        │  复制到目标环境，交给 AI Agent + 你的自然语言要求
        ▼
AI Agent
  校验备份完整性 → 判断目标环境与版本差异 → 确认关键决定
  → 恢复/合并数据 → 处理不兼容插件与缺失运行时 → 启动 DSH 实际验证
        ▼
目标 DSH 环境（按你的意愿可用）
```

## 主要功能

- **完整环境备份**：保存选定 Profile 的插件与配置、`DSH_HOME` 用户数据、历史 Session、工作区指令与 Skills、外部记忆/技能/Agent 数据、本地 `file:` 安装包与原生 Mnemon 运行时。备份文件夹保持原始文件格式，Agent 和人都可以直接阅读。
- **Agent 可用的索引与恢复指南**：每个备份自带 `manifest.json`、会话/工作区/插件索引，以及 `docs/01-restore.md` 到 `05-limits.md`，说明目录结构、Session/Workspace 关联、插件模型、版本差异和恢复注意事项。
- **逐文件完整性校验**：所有文件都记录 SHA-256，写入完成后重新读取并逐一比对；任何缺失、篡改或半成品都会明确失败。
- **覆盖完整性审计**：区分"已收录文件字节完整"与"应备份内容是否齐全"。声明插件的运行时入口/导出文件缺失会产生关键缺口（`manifest.coverage.complete=false`），不会把校验通过当作备份完整；排除项、跳过项、读取失败与缺失运行时都会记录并提示。
- **精确的凭据保护**：识别并排除真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥/密钥库等），并对 JSON/YAML 配置中的密钥字段做结构化清空；`node_modules` 中的程序文件与 Markdown 记忆文档不会因文件名包含 `token`/`secret` 等词而被误删。**不保存 API Key**，目标环境需重新填写。
- **Session 与工作区关联**：索引记录磁盘 `projectKey`、会话头 `cwd` 与期望目录名，适配 DSH 0.3 的 WorkspaceId 工作区登记格式，让路径迁移导致的"会话消失"可见、可处理。
- **原有备份体验**：独立冷备份助手、进程检测、任务锁、读租约、中断处理与设置页布局沿用 v0.7.6，仅更新版本与覆盖缺口提示。

## 自然语言恢复示例

把备份文件夹路径交给目标 DSH 中的 Agent，然后直接说明需求：

**完整恢复**

> 请读取这个 DSH 环境备份文件夹，并根据本机实际环境把整套环境恢复到目标 DSH。遇到无法确定的事项，请暂停并询问我。

**选择性恢复**

> 只恢复备份里的会话 `session-abc` 和写作预设，其他会话和插件先不要动；记忆文档只恢复 `writing-notes.md`。

**跨版本恢复**

> 这是旧版 DSH 0.2.2-rc.5 上生成的备份，现在要恢复到 DSH 0.3.0-rc.4。请恢复用户数据、历史会话、工作区登记和兼容的插件；不兼容的旧插件保留文件和配置但不要启用，并告诉我哪些需要升级。

**保留现有数据**

> 把备份里的历史会话合并进当前工作区，但保留我现有的会话、记忆文档、`.credentials.yaml` 和当前模型配置（包括现有 API Key）；备份中已清空的密钥不要写回来。

Agent 会先校验 `checksums.sha256`、读取 `manifest.json` 与覆盖缺口、判断源/目标版本差异，再集中确认少数真正影响结果的问题，执行恢复并启动 DSH 验证。恢复的完整流程、判断点和注意事项见 [Agent 恢复指南](docs/AGENT-RECOVERY.md)。

## 界面截图

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer 独立冷备份助手成功页：真实备份文件夹路径、文件数与逐文件校验结论">

截图来自 v0.7.6 隔离测试环境；v0.7.7 保持相同布局，仅更新版本、恢复方式说明与覆盖缺口提示，不新增恢复按钮。

## 下载与安装

当前版本 **v0.7.7**，面向 Windows x64 的 DSH Desktop，目标宿主为 **DSH 0.3.0-rc.4**。

从 [v0.7.7 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7) 下载，并用同页的 `SHA256SUMS.txt` 核对哈希：

| 下载 | 用途 |
| --- | --- |
| [dsh-environment-packer-0.7.7.tgz](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/dsh-environment-packer-0.7.7.tgz) | 插件安装包 |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/SHA256SUMS.txt) | 校验下载文件 |

保存工作并正常退出全部 DSH 实例后，通过 Desktop 的官方插件管理流程安装 TGZ；已配置 CLI 时也可以使用：

```text
dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
```

重启后，在 **设置 → 环境备份** 确认版本为 `0.7.7`。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。

## 备份与恢复

### 备份当前环境

1. 打开 **设置 → 环境备份 → 备份**，点击「创建完整环境备份（离线）」，选择保存位置并确认私人数据提示。
2. 等待独立冷备份助手接管，保存工作并正常退出全部 DSH 实例（包括托盘），回到助手确认继续。
3. 等待复制与逐文件校验完成，得到 `DSH-Backup-YYYYMMDD-HHMMSS` 文件夹。结果页可以直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复

1. 把备份文件夹复制到目标电脑（保持只读，不要修改里面的文件）。
2. 打开目标 DeepSeek Harness，把备份文件夹路径提供给 Agent。
3. 用自然语言说明需求，例如：

   > 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境，再按你的授权执行恢复，并在完成后启动 DSH 验证会话、插件与数据。历史 v0.7.6 在 DSH 0.2.x 生成的文件夹备份仍可由 Agent 读取；旧版 ZIP 环境备份不兼容，也不提供转换器。

## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop，目标宿主 **DSH 0.3.0-rc.4**。

- **备份包含**：选定 Profile 的插件与配置、`DSH_HOME` 用户数据（会话、存储、记忆、Skills、`AGENTS.md`、附件、市场记录、回滚快照、模型资源等）、已识别的工作区指令与 Skills、外部数据根、本地 `file:` 安装包、原生 Mnemon 运行时、未归类 Home 数据（放在惰性的 `data/inbox/`）。
- **不包含**：工作区工程源码、DSH 安装程序与运行时、缓存/日志/遥测、其他 Profile、Windows ACL/所有者/时间戳等元数据，以及已识别凭据文件与字段。
- **备份未加密**：文件夹可能包含私人会话、用户资料、插件数据与历史中粘贴过的敏感内容，请妥善保管，不要公开分享或上传到公共仓库。
- **覆盖有边界**："尽可能完整"不等于"绝对完整"。工作区自定义配置、缓存、未识别插件数据或读取失败的文件都可能不在备份内；`manifest.json`、`meta/coverage.json` 与 `checksums.sha256` 会如实记录收录范围、排除项、脱敏/原样保留项与缺口。SHA-256 校验通过只证明已收录文件的字节与生成时一致，不证明应备份的数据全部收录，也不保证恢复后业务数据必然可用。
- **恢复效果取决于实际环境**：恢复由 Agent 按你的授权执行，无法保证所有跨版本组合或第三方插件都可用；不兼容插件需要升级或重装，API Key 需要重新填写，SQLite/二进制等无法安全合并的数据应保留双方原件。旧版 v0.7.6 备份若在生成时已被旧过滤器误删文件，缺失的字节无法凭空补回。
- **目标 DSH 版本**：只声明实际验证过的 `0.3.0-rc.4`（`engines.dsh: "0.3.0-rc.4"`），不宣称支持未验证的宿主版本。

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](docs/ui-design.md)
- **维护**：[兼容性与验收边界](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](docs/BUILD-TEST.md)
- **版本**：[更新记录](CHANGELOG.md) · [v0.7.7 发行说明](docs/RELEASE-0.7.7.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
