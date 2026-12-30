<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/logo-light.svg" alt="DSH Environment Packer" width="240">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.5"><img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/badges/version.svg" alt="version 0.8.5" width="112"></a>
  <a href="https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.5"><img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/badges/host.svg" alt="host DSH 0.4.0-rc.1" width="166"></a>
  <a href="docs/BACKUP-FORMAT.md"><img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/badges/format.svg" alt="format dsh-environment-backup/1" width="130"></a>
  <a href="#支持范围与重要提醒"><img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/badges/platform.svg" alt="Windows x64" width="150"></a>
  <a href="LICENSE"><img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/badges/license.svg" alt="license MIT" width="106"></a>
</p>

[设计理念](#设计理念备份与恢复分离) · [工作方式](#工作方式) · [备份文件夹](#备份文件夹结构) · [核心能力](#核心能力) · [自然语言恢复](#自然语言恢复示例) · [真实界面](#真实界面) · [下载与安装](#下载与安装) · [使用步骤](#使用步骤) · [支持范围](#支持范围与重要提醒) · [文档与反馈](#文档与反馈) · [English](README.en.md)

# DSH Environment Packer

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/hero-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/hero-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/hero-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/hero-zh-light.svg" alt="DSH Environment Packer 品牌横幅：密封归档与 Agent 自然语言恢复的职责边界" width="100%">
  </picture>
</p>

### 尽可能完整地备份，按你的意愿恢复。

面向 DSH（DeepSeek Harness）的**离线环境备份插件**。它把当前环境保存为一个可读、可校验的结构化文件夹——Profile、用户资料、历史会话、工作区关联、Agent 指令、插件与配置、本地安装包、记忆与 Skills——让目标环境中的 AI Agent 能依据你的自然语言要求完成恢复。

> [!IMPORTANT]
> **Packer 只负责备份；恢复由目标 DSH 中的 Agent 通过自然语言指令完成。**
> 本插件不提供恢复 CLI、内置恢复引擎、一键恢复按钮、数据合并或自动回滚服务。你不需要学习或运行任何 Packer 专用恢复命令。


## 设计理念：备份与恢复分离

**为什么不让备份工具顺便把恢复也做了？** 因为每一次恢复面对的环境都不同：

- 不同机器的路径、盘符和已有工作区不同；
- 源环境与目标环境的 DSH 版本、插件版本和配置格式可能不同；
- 目标环境往往已有自己的会话、记忆、模型配置和凭据，不能机械覆盖；
- 用户真正想要的是"只恢复这几个会话""保留当前模型配置""旧插件先停用"这类具体意图，而不是一套固定流程。

把这些判断交给具备文件操作能力的 AI Agent，比在备份工具里写死一套恢复逻辑更可靠，也更符合实际。Packer 专注把备份做完整、做可读、做可验证，并提供清晰的恢复指南与索引；**自然语言恢复是唯一正式支持的恢复方式，不是传统程序化恢复之外的附加选项**。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/separation-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/separation-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/separation-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/separation-zh-light.svg" alt="备份与恢复分离示意：Packer 负责离线冷备份，目标 Agent 负责自然语言恢复" width="100%">
  </picture>
</p>


## 工作方式

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-flow-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-flow-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-flow-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-flow-zh-light.svg" alt="离线冷备份六阶段流水线：只读预检、明确授权、退出 DSH、扫描与脱敏、复制与索引、校验与提交" width="100%">
  </picture>
</p>

1. 在插件页 **设置 → 环境备份** 点击「创建备份」，预检在毫秒内完成路径/安全/空间检查与目录级会话计数（预计大小与文件数留待正式备份统计），阅读备份前须知并勾选明确授权。设置页自动跟随 DSH 当前主题与皮肤。
2. 独立备份助手确认你已保存工作并正常退出全部 DSH 实例（包括托盘），在进程静默后开始冷备份。
3. 扫描与凭据保护 → 流式复制原始格式文件 → 生成数据专用 README、`docs/` 与 `index/` → 逐文件 SHA-256 重读复核 → 临时目录重命名提交。
4. 完成后打开备份文件夹或复制恢复指令。目标已存在即明确失败（`TARGET_EXISTS`），从不覆盖；未完成目录不会被发布为有效备份。

```text
当前 DSH 环境                    目标 DSH 环境
  Profile · 用户资料 · 会话  ──[Packer]──▶  DSH-Backup-YYYYMMDD-HHMMSS/  ──[Agent + 自然语言]──▶  按你的意愿可用
  工作区 · 插件 · 配置 · 记忆       离线冷备份       README · manifest · checksums · docs · index · data · meta
```


## 备份文件夹结构

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-folder-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-folder-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-folder-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/backup-folder-zh-light.svg" alt="备份文件夹结构：根 README、manifest.json、checksums.sha256、docs、index、data 与 meta" width="100%">
  </picture>
</p>

备份格式 `dsh-environment-backup/1`（v0.7.6–v0.8.5 兼容），保持原始文件格式，人和 Agent 都可以直接阅读：

```text
DSH-Backup-YYYYMMDD-HHMMSS/
├── README.md                      # 扫描生成的数据专用入口：版本、计数口径、缺口分级、插件兼容表、恢复要点
├── manifest.json                  # 备份事实、源 DSH 版本、覆盖完整性 coverage.complete
├── checksums.sha256               # 逐文件 SHA-256 记录
├── docs/01-restore.md … 05-limits.md
├── index/
│   ├── plugins.json               # 声明级兼容性、源启用状态（inSourceBundles / sourceActivation）、运行时缺口
│   ├── sessions.json              # DSH 保存的会话标题、归属、归档/固定状态与事件数
│   ├── workspaces.json            # 工作区归属、归档/固定 ID（修正 UUID 键误报）
│   ├── relationships.json         # 关联范围提示（计数/目录/样本），不表示应默认恢复
│   └── verification.json          # 恢复后验证断言，含 not-bundled-not-enabled
├── data/                          # 原始格式环境数据（未归类 Home 数据放在惰性 data/inbox/）
└── meta/coverage.json             # 收录范围、排除项、脱敏/原样保留项与缺口
```


## 核心能力

- **慢速存储可靠性修复（v0.8.5）**：正式备份取消 30 分钟总时长硬超时，改为按真实进度续期的无活动兜底；区分慢速磁盘 I/O、进程查询通信超时与真实任务卡死，慢盘持续复制/校验或短暂进程查询超时时不再误杀正常任务；保留写入进程重启、任务锁丢失与用户取消等安全阻断。预检查仍保持 v0.8.4 的毫秒级轻量只读实现。
- **性能与主题修复（v0.8.4）**：设置页取消独立主题体系与「切换主题」按钮，统一跟随 DSH 当前主题及第三方皮肤（如 Claude Style）实时变化；备份前预检不再提前执行全量盘点或哈希校验，仅做毫秒级路径/安全/空间检查与目录级会话计数，不占用全局操作锁，打开页面立即可用。
- **统一备份体验（v0.8.1）**：插件页面与独立备份助手，支持实时任务进度、最近 5 次历史备份记录与克制的动效语言；正式备份容量、文件数与分类明细以正式备份生成的 `manifest.json` 为准。
- **历史记录有界保留（v0.8.2）**：仅保留最近 5 次备份记录（成功、失败、取消均计入），超出时安全淘汰最早记录；「记录与帮助」同步显示最近 5 次记录，实际备份文件夹不受影响。
- **完整环境备份**：保存选定 Profile 的插件与配置、`DSH_HOME` 用户数据、历史 Session、工作区指令与 Skills、外部记忆/技能/Agent 数据、本地 `file:` 安装包与原生 Mnemon 运行时。备份文件夹保持原始文件格式，Agent 和人都可以直接阅读。
- **数据专用入口与增强索引（v0.8.0）**：根 `README.md` 由扫描结果生成，一页给出版本、计数口径、缺口分级、插件兼容表与恢复要点；`index/plugins.json` 给出声明级兼容性、源启用状态（`inSourceBundles` / `sourceActivation`）与运行时缺口；`index/sessions.json` 给出会话标题（只取 DSH 保存的标题）、归属、归档与固定状态及事件数；`index/workspaces.json` 修正 UUID 键误报并给出归档/固定 ID；新增 `index/relationships.json`（关联范围：计数/目录/样本）与 `index/verification.json`（恢复后验证断言，含 `not-bundled-not-enabled`），并保留 `docs/01-restore.md` 到 `05-limits.md`。
- **逐文件完整性校验**：所有文件都记录 SHA-256，写入完成后重新读取并逐一比对；任何缺失、篡改或半成品都会明确失败。
- **覆盖完整性审计**：区分"已收录文件字节完整"与"应备份内容是否齐全"。声明插件的运行时入口/导出文件缺失会产生关键缺口（`manifest.coverage.complete=false`），不会把校验通过当作备份完整；排除项、跳过项、读取失败与缺失运行时都会记录并提示。
- **精确的凭据保护**：识别并排除真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥/密钥库等，含 `.bak`、`.bak-*`、`.bak.*` 副本），并对 JSON/YAML 配置中的密钥字段做结构化清空；`node_modules` 中的程序文件与 Markdown 记忆文档不会因文件名包含 `token`/`secret` 等词而被误删。路径式字段名（如 `auth/token`、`env/OPENAI_API_KEY`）按路径段匹配；`@scope/name` 形式的包名键只在确认的 lockfile（`pnpm-lock.yaml`、`package-lock.json` 等，含 `.bak`）或 `package.json` 依赖声明中、且值为依赖版本/说明符或嵌套依赖映射时保留，通用配置中的同名键照常清空。可解析配置 ≤64 MiB 脱敏，更大的配置流式扫描后排除或记为 opaque。**不保存 API Key**，目标环境需重新填写。
- **Session 与工作区关联**：索引记录磁盘 `projectKey`、会话头 `cwd` 与期望目录名，适配 DSH 0.3 的 WorkspaceId 工作区登记格式，让路径迁移导致的"会话消失"可见、可处理。
- **冷备份安全边界**：独立冷备份助手、进程检测、任务锁、读租约、中断处理与逐文件校验机制保持不变；旧式确认弹窗已移除，由备份准备页的明确授权与后端 `authorized` 双重约束；**不新增恢复按钮或恢复命令**。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/integrity-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/integrity-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/integrity-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/integrity-zh-light.svg" alt="两道校验与精确凭据保护：区分字节完整性与覆盖完整性" width="100%">
  </picture>
</p>


## 自然语言恢复示例

把备份文件夹路径交给目标 DSH 中的 Agent，然后直接说明需求：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/agent-restore-zh-mobile-dark.svg">
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/agent-restore-zh-dark.svg">
    <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/agent-restore-zh-mobile-light.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/diagrams/agent-restore-zh-light.svg" alt="Agent 自然语言恢复五步流程：校验、比对差异、确认决定、按授权恢复、启动验证" width="100%">
  </picture>
</p>

**完整恢复**

> 请读取这个 DSH 环境备份文件夹，并根据本机实际环境把整套环境恢复到目标 DSH。遇到无法确定的事项，请暂停并询问我。

**选择性恢复**

> 只恢复备份里的会话 `session-abc` 和写作预设，其他会话和插件先不要动；记忆文档只恢复 `writing-notes.md`。

**跨版本恢复**

> 这是旧版 DSH 0.2.2-rc.5 上生成的备份，现在要恢复到 DSH 0.3.0-rc.4。请恢复用户数据、历史会话、工作区登记和兼容的插件；不兼容的旧插件保留文件和配置但不要启用，并告诉我哪些需要升级。

**保留现有数据**

> 把备份里的历史会话合并进当前工作区，但保留我现有的会话、记忆文档、`.credentials.yaml` 和当前模型配置（包括现有 API Key）；备份中已清空的密钥不要写回来。

Agent 会先校验 `checksums.sha256`、读取 `manifest.json` 与覆盖缺口、判断源/目标版本差异，再集中确认少数真正影响结果的问题，执行恢复并启动 DSH 验证。恢复的完整流程、判断点和注意事项见 [Agent 恢复指南](docs/AGENT-RECOVERY.md)。


## 真实界面

| 设置页 · Claude Style 皮肤（含快速预检结果） | 设置页 · 宿主深色主题 |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-plugin-0.8.4-claude.png" width="440" alt="Packer v0.8.4 设置页在 Claude Style 皮肤下的实际运行界面"> | <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-plugin-0.8.4-dark.png" width="440" alt="Packer v0.8.4 设置页在宿主深色主题下的实际运行界面"> |

上图来自 **v0.8.4 在 DSH 0.4.0-rc.1 真实宿主中的隔离运行截图**（无真实用户数据；v0.8.5 未改设置页布局、预检与主题，截图仍代表当前界面）。另见：[宿主浅色主题截图](https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-plugin-0.8.4-light.png)。独立离线备份助手在 DSH 完全退出后独立运行，保留原有界面与主题切换（[v0.8.1 助手界面参考](https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-assistant-0.8.1.png)）。

## 下载与安装

正式版本 **v0.8.5** 面向 Windows x64 的 DSH Desktop，目标宿主为 **DSH 0.4.0-rc.1**（`engines.dsh: "0.4.0-rc.1"`）。发行资产见 [v0.8.5 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.5)：

| 资产 | 用途 |
| --- | --- |
| [`dsh-environment-packer-0.8.5.tgz`](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.5/dsh-environment-packer-0.8.5.tgz) | 插件安装包 |
| [`SHA256SUMS.txt`](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.5/SHA256SUMS.txt) | 校验下载文件 |

`tgz` 的 SHA-256 请对照同版本 Release 的 `SHA256SUMS.txt` 核对（Windows 可用 `certutil -hashfile <tgz路径> SHA256` 计算）。

保存工作并正常退出全部 DSH 实例后，通过 Desktop 的官方插件管理流程安装 TGZ；已配置 CLI 时也可以使用：

```text
dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
```

重启或重新加载插件后，在 **设置 → 环境备份** 确认版本为 `0.8.5`。上一版本可从 [v0.8.4 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.4) 获取。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。


## 使用步骤

### 备份当前环境

1. 打开 **设置 → 环境备份**，点击「创建备份」。
2. 如需更换保存位置可点击「选择文件夹」；预检立即完成路径、可写性、冲突与可用空间检查并给出会话数（预计大小与文件数由正式备份统计）。阅读备份前须知并勾选明确授权后，点击「启动备份助手」。
3. 根据独立备份助手的提示，保存工作并正常退出全部 DSH 实例（包括托盘），确认后等待文件复制及完整性校验完成。
4. 完成后可直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复

1. 把备份文件夹复制到目标电脑（保持只读，不要修改里面的文件）。
2. 打开目标 DeepSeek Harness，把备份文件夹路径提供给 Agent。
3. 用自然语言说明需求，例如：

   > 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境，再按你的授权执行恢复，并在完成后启动 DSH 验证会话、插件与数据。备份根目录的数据专用 `README.md`、`index/relationships.json` 与 `index/verification.json` 用于确认选择性恢复范围和恢复后验证项；历史 v0.7.6 / v0.7.7 文件夹备份仍可由 Agent 读取；旧版 ZIP 环境备份不兼容，也不提供转换器。


## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop，目标宿主 **DSH 0.4.0-rc.1**。

- **备份包含**：选定 Profile 的插件与配置、`DSH_HOME` 用户数据（会话、存储、记忆、Skills、`AGENTS.md`、附件、市场记录、回滚快照、模型资源等）、已识别的工作区指令与 Skills（含工作区 `.dsh/` 数据）、外部数据根、本地 `file:` 安装包、原生 Mnemon 运行时、未归类 Home 数据（放在惰性的 `data/inbox/`）。
- **不包含**：工作区工程源码、DSH 安装程序与运行时、缓存/日志/遥测、其他 Profile、Windows ACL/所有者/时间戳等元数据、已识别凭据文件与字段（含 `.bak` 副本），以及工作区根目录下 `.dsh/` 之外的 `.dsh*` 兄弟目录（仅以非关键缺口披露）。
- **备份未加密**：文件夹可能包含私人会话、用户资料、插件数据与历史中粘贴过的敏感内容，请妥善保管，不要公开分享或上传到公共仓库。
- **覆盖有边界**："尽可能完整"不等于"绝对完整"。工作区自定义配置、缓存、未识别插件数据或读取失败的文件都可能不在备份内；`manifest.json`、`meta/coverage.json` 与 `checksums.sha256` 会如实记录收录范围、排除项、脱敏/原样保留项与缺口。SHA-256 校验通过只证明已收录文件的字节与生成时一致，不证明应备份的数据全部收录，也不保证恢复后业务数据必然可用。
- **恢复效果取决于实际环境**：恢复由 Agent 按你的授权执行，无法保证所有跨版本组合或第三方插件都可用；不兼容插件需要升级或重装，API Key 需要重新填写，SQLite/二进制等无法安全合并的数据应保留双方原件。旧版 v0.7.6 备份若在生成时已被旧过滤器误删文件，缺失的字节无法凭空补回。
- **目标 DSH 版本**：只声明实际验证过的 `0.4.0-rc.1`（`engines.dsh: "0.4.0-rc.1"`），不宣称支持未验证的宿主版本。
- **本地源包审计提示**：通过 `file:` 安装的本地 TGZ 若包含名为 `credentials.*` 的程序文件（例如本插件自身的 `assets/credentials.cjs`），备份的静态审计可能记录 `tar-entry-sensitive` 提示。该提示不影响安装、备份写入或恢复，将在后续版本改进。
- **已知限制**：在真实 20 插件环境中，导航层（数据专用 README、增强索引与关系/验证索引）合计约 67.8KB → 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%——以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径。现有研究不保证所有 Agent 或恢复任务均获得性能提升；插件兼容性只是声明级检查（`engines.dsh` / DSH peer 范围对照源 DSH 版本），不是运行时 API 保证，也不代表目标 DSH 版本兼容，`enginesNode` 需在目标侧核对；`relationships.json` 是启发式关联范围提示，不表示应默认恢复；凭据保护只覆盖已识别凭据文件/副本与 JSON/YAML 配置字段，不承诺任意会话正文、附件、二进制或第三方私有数据中绝不存在敏感字符串。


<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/divider-dark.svg">
    <img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/.github/brand/brand/divider-light.svg" alt="" width="100%">
  </picture>
</p>

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/ui-design.md)
- **维护**：[兼容性与验收边界](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/BUILD-TEST.md)
- **版本**：[更新记录](CHANGELOG.md) · [v0.8.5 发行说明](docs/RELEASE-0.8.5.md) · [v0.8.4 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.4.md) · [v0.8.3 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.3.md) · [v0.8.2 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.2.md) · [v0.8.1 发行说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.1.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
