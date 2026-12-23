# DSH Environment Packer

**尽可能完整地备份，按你的意愿恢复。**

[![版本 0.8.2](https://img.shields.io/badge/version-0.8.2-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases)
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

- **统一备份体验（v0.8.1）**：全新的插件页面与独立备份助手，支持备份前环境预检、预计备份范围与容量展示、实时任务进度、历史备份记录及浅色／深色主题，让备份过程更加直观、流畅。
- **历史记录有界保留（v0.8.2）**：仅保留最近 5 次备份记录（成功、失败、取消均计入），超出时安全淘汰最早记录；「记录与帮助」同步显示最近 5 次记录，实际备份文件夹不受影响。
- **完整环境备份**：保存选定 Profile 的插件与配置、`DSH_HOME` 用户数据、历史 Session、工作区指令与 Skills、外部记忆/技能/Agent 数据、本地 `file:` 安装包与原生 Mnemon 运行时。备份文件夹保持原始文件格式，Agent 和人都可以直接阅读。
- **数据专用入口与增强索引（v0.8.0）**：每个备份的根 `README.md` 由扫描结果生成，一页给出版本、计数口径、缺口分级、插件兼容表与恢复要点；`index/plugins.json` 给出声明级兼容性、源启用状态（`inSourceBundles` / `sourceActivation`）与运行时缺口；`index/sessions.json` 给出会话标题（只取 DSH 保存的标题）、归属、归档与固定状态及事件数；`index/workspaces.json` 修正 UUID 键误报并给出归档/固定 ID；新增 `index/relationships.json`（关联范围：计数/目录/样本）与 `index/verification.json`（恢复后验证断言，含 `not-bundled-not-enabled`），并保留 `docs/01-restore.md` 到 `05-limits.md`。
- **逐文件完整性校验**：所有文件都记录 SHA-256，写入完成后重新读取并逐一比对；任何缺失、篡改或半成品都会明确失败。
- **覆盖完整性审计**：区分"已收录文件字节完整"与"应备份内容是否齐全"。声明插件的运行时入口/导出文件缺失会产生关键缺口（`manifest.coverage.complete=false`），不会把校验通过当作备份完整；排除项、跳过项、读取失败与缺失运行时都会记录并提示。
- **精确的凭据保护**：识别并排除真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥/密钥库等，含 `.bak`、`.bak-*`、`.bak.*` 副本），并对 JSON/YAML 配置中的密钥字段做结构化清空；`node_modules` 中的程序文件与 Markdown 记忆文档不会因文件名包含 `token`/`secret` 等词而被误删。路径式字段名（如 `auth/token`、`env/OPENAI_API_KEY`）按路径段匹配；`@scope/name` 形式的包名键只在确认的 lockfile（`pnpm-lock.yaml`、`package-lock.json` 等，含 `.bak`）或 `package.json` 依赖声明中、且值为依赖版本/说明符或嵌套依赖映射时保留，通用配置中的同名键照常清空。可解析配置 ≤64 MiB 脱敏，更大的配置流式扫描后排除或记为 opaque。**不保存 API Key**，目标环境需重新填写。
- **Session 与工作区关联**：索引记录磁盘 `projectKey`、会话头 `cwd` 与期望目录名，适配 DSH 0.3 的 WorkspaceId 工作区登记格式，让路径迁移导致的"会话消失"可见、可处理。
- **冷备份安全边界**：独立冷备份助手、进程检测、任务锁、读租约、中断处理与逐文件校验机制保持不变；旧式确认弹窗已移除，由备份准备页的明确授权与后端 `authorized` 双重约束；不新增恢复按钮或恢复命令。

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

<img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-plugin-0.8.1.png" width="800" alt="Packer v0.8.1 插件页面：备份首页">
<img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-assistant-0.8.1.png" width="800" alt="Packer v0.8.1 独立备份助手：完成与恢复说明">

截图来自 v0.8.1 在 DSH 0.3.0-rc.4 中的实际运行界面（使用演示环境与脱敏路径）。

## 下载与安装

正式版本 **v0.8.2** 面向 Windows x64 的 DSH Desktop，目标宿主为 **DSH 0.3.0-rc.4**。发行资产位于 [v0.8.2 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.2)：

| 下载 | 用途 |
| --- | --- |
| [dsh-environment-packer-0.8.2.tgz](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.2/dsh-environment-packer-0.8.2.tgz) | 插件安装包 |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.2/SHA256SUMS.txt) | 校验下载文件 |

保存工作并正常退出全部 DSH 实例后，通过 Desktop 的官方插件管理流程安装 TGZ；已配置 CLI 时也可以使用：

```text
dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
```

重启后，在 **设置 → 环境备份** 确认版本为 `0.8.2`。上一版本可从 [v0.8.1 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.1) 获取。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。

## 备份与恢复

### 备份当前环境

1. 打开 **设置 → 环境备份**，点击「创建备份」。
2. 选择保存位置，查看预计备份范围与预检结果；阅读备份前须知并勾选明确授权后，点击「启动备份助手」。
3. 根据独立备份助手的提示，保存工作并正常退出全部 DSH 实例（包括托盘），确认后等待文件复制及完整性校验完成。
4. 完成后可直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复

1. 把备份文件夹复制到目标电脑（保持只读，不要修改里面的文件）。
2. 打开目标 DeepSeek Harness，把备份文件夹路径提供给 Agent。
3. 用自然语言说明需求，例如：

   > 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境，再按你的授权执行恢复，并在完成后启动 DSH 验证会话、插件与数据。备份根目录的数据专用 `README.md`、`index/relationships.json` 与 `index/verification.json` 用于确认选择性恢复范围和恢复后验证项；历史 v0.7.6 / v0.7.7 文件夹备份仍可由 Agent 读取；旧版 ZIP 环境备份不兼容，也不提供转换器。

## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop，目标宿主 **DSH 0.3.0-rc.4**。

- **备份包含**：选定 Profile 的插件与配置、`DSH_HOME` 用户数据（会话、存储、记忆、Skills、`AGENTS.md`、附件、市场记录、回滚快照、模型资源等）、已识别的工作区指令与 Skills（含工作区 `.dsh/` 数据）、外部数据根、本地 `file:` 安装包、原生 Mnemon 运行时、未归类 Home 数据（放在惰性的 `data/inbox/`）。
- **不包含**：工作区工程源码、DSH 安装程序与运行时、缓存/日志/遥测、其他 Profile、Windows ACL/所有者/时间戳等元数据、已识别凭据文件与字段（含 `.bak` 副本），以及工作区根目录下 `.dsh/` 之外的 `.dsh*` 兄弟目录（仅以非关键缺口披露）。
- **备份未加密**：文件夹可能包含私人会话、用户资料、插件数据与历史中粘贴过的敏感内容，请妥善保管，不要公开分享或上传到公共仓库。
- **覆盖有边界**："尽可能完整"不等于"绝对完整"。工作区自定义配置、缓存、未识别插件数据或读取失败的文件都可能不在备份内；`manifest.json`、`meta/coverage.json` 与 `checksums.sha256` 会如实记录收录范围、排除项、脱敏/原样保留项与缺口。SHA-256 校验通过只证明已收录文件的字节与生成时一致，不证明应备份的数据全部收录，也不保证恢复后业务数据必然可用。
- **恢复效果取决于实际环境**：恢复由 Agent 按你的授权执行，无法保证所有跨版本组合或第三方插件都可用；不兼容插件需要升级或重装，API Key 需要重新填写，SQLite/二进制等无法安全合并的数据应保留双方原件。旧版 v0.7.6 备份若在生成时已被旧过滤器误删文件，缺失的字节无法凭空补回。
- **目标 DSH 版本**：只声明实际验证过的 `0.3.0-rc.4`（`engines.dsh: "0.3.0-rc.4"`），不宣称支持未验证的宿主版本。
- **本地源包审计提示**：通过 `file:` 安装的本地 TGZ 若包含名为 `credentials.*` 的程序文件（例如本插件自身的 `assets/credentials.cjs`），备份的静态审计可能记录 `tar-entry-sensitive` 提示。该提示不影响安装、备份写入或恢复，将在后续版本改进。
- **已知限制**：在真实 20 插件环境中，导航层（数据专用 README、增强索引与关系/验证索引）合计约 67.8KB → 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%——以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径。现有研究不保证所有 Agent 或恢复任务均获得性能提升；插件兼容性只是声明级检查（`engines.dsh` / DSH peer 范围对照源 DSH 版本），不是运行时 API 保证，也不代表目标 DSH 版本兼容，`enginesNode` 需在目标侧核对；`relationships.json` 是启发式关联范围提示，不表示应默认恢复；凭据保护只覆盖已识别凭据文件/副本与 JSON/YAML 配置字段，不承诺任意会话正文、附件、二进制或第三方私有数据中绝不存在敏感字符串。

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/ui-design.md)
- **维护**：[兼容性与验收边界](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/BUILD-TEST.md)
- **版本**：[更新记录](CHANGELOG.md) · [v0.8.2 发行说明](docs/RELEASE-0.8.2.md) · [v0.8.1 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.1.md) · [v0.8.0 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.0.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
