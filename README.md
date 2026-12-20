# DSH Environment Packer

**环境备份 · 把当前 DSH 环境存成一个文件夹，交给新环境里的 Agent 恢复。**

[![版本 0.7.7](https://img.shields.io/badge/version-0.7.7-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[下载 v0.7.7](#下载与安装) · [快速上手](#备份与恢复) · [完整文档](#文档与反馈) · [English](README.en.md)

Packer 只做一件事：**在你熟悉的环境里，把 DSH 环境完整、准确地存下来**。恢复交给目标环境里的 Agent——它更了解本机的路径、版本和数据差异，不需要任何恢复程序，也不需要提前安装本插件。

## 永久产品规范：自然语言恢复

> **Packer 负责备份，Agent 通过自然语言指令负责恢复。**
>
> 用户只需向具备相应操作能力的 Agent 提供备份位置，并用自然语言描述恢复需求。Agent 读取备份资产、`manifest.json`、`checksums.sha256`、`index/`、`meta/coverage.json` 与恢复指南，根据作者意图制定方案，在授权范围内执行恢复及验证。
>
> 自然语言恢复是 Packer **唯一正式支持**的恢复方式，不是辅助功能，也不是传统程序化恢复之外的可选方案。禁止新增 Packer 原生恢复 CLI、内置恢复执行引擎、数据合并及回滚执行系统、一键恢复按钮、自动恢复服务或任何与自然语言恢复并行的产品级恢复机制；不得要求用户学习或调用 Packer 专用恢复命令。详见 [AGENTS.md](AGENTS.md)。
>
> v0.7.7 曾一度错误扩大职责，已在同版本发行纠偏中完整撤销；本次纠偏与安装包哈希变化见 [发行说明](docs/RELEASE-0.7.7.md)。

v0.7.7 的目标宿主是 **DSH 0.3.0-rc.4**（`engines.dsh: "0.3.0-rc.4"`，只声明实际验证过的版本），并可安全读取 v0.7.6 在 DSH 0.2.x 生成的历史备份。旧版 ZIP 环境备份仍不兼容。

## 为你的环境保留什么

- **完整环境备份**：当前 Profile、用户资料、历史 Session、工作区关联、Agent 指令、插件与依赖、本地安装包、记忆与 Skills。
- **Agent 可直接读取**：统一入口文档 + 结构化索引 + 原始文件；备份文件夹保持只读。
- **覆盖完整性**：声明插件的入口/导出文件缺失会记为关键缺口，`manifest.coverage.complete=false`，不再把"字节校验通过"误报成"覆盖完整"；缺失、排除、跳过与不完整的备份均有明确警告。
- **精确凭据保护**：只排除配置/数据区里的凭据文件并清空 JSON/YAML 密钥字段；`node_modules` 程序文件与 `.md` 记忆文档不再因文件名关键词被误删。真实凭据存储即使位于 `node_modules` 下仍排除；可解析配置 ≤64 MiB 脱敏，更大的配置流式扫描后排除或记为 opaque。不保存 API Key。
- **Mnemon 原生运行时**：优先从 Profile 配置的 `cliPath` 收录；缺失时明确报告需重装。
- **Session 与工作区关联**：索引记录磁盘 `projectKey`、header `cwd` 与期望目录名；适配 DSH 0.3 的 WorkspaceId 登记格式。
- **成熟机制不变**：独立冷备份助手、进程检测（按安装/目标范围隔离无关 DSH 实例）、任务锁、读租约、中断处理、逐文件 SHA-256 校验。
- **备份格式不变**：`dsh-environment-backup/1` 结构化文件夹，与 v0.7.6 相同；原有备份 UI、配置与操作方式保持。

## 看看界面

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer 独立冷备份助手成功页：真实备份文件夹路径、文件数与逐文件校验结论">

截图来自 v0.7.6 隔离测试环境；v0.7.7 保持同一布局与交互，仅更新版本、恢复方式说明与覆盖缺口提示。

## 下载与安装

从 [v0.7.7 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7) 下载并用同页校验清单核对 SHA-256：

| 下载 | 用途 |
| --- | --- |
| [插件 TGZ](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/dsh-environment-packer-0.7.7.tgz) | 安装到 DSH |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/SHA256SUMS.txt) | 核对下载文件 |

保存工作并正常退出全部 DSH 实例后，通过 Desktop 官方插件管理流程安装 TGZ。已配置 CLI 时可用：

```text
dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
```

重新启动后，在 **设置 → 环境备份** 确认版本为 0.7.7。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。

## 备份与恢复

### 在当前环境备份

1. 在 **设置 → 环境备份 → 备份** 点击「创建完整环境备份（离线）」，选择保存位置，确认私人数据提示。
2. 等独立助手接管，保存工作并正常退出全部 DSH 实例（包括托盘），回到助手确认继续。
3. 等待复制与校验完成，得到一个 `DSH-Backup-YYYYMMDD-HHMMSS` 文件夹。结果页可以直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复（唯一方式：自然语言 + Agent）

1. 把备份文件夹复制到目标电脑。
2. 打开 DeepSeek Harness，把文件夹路径提供给 Agent。
3. 用自然语言描述需求，例如：

   > 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境（校验 `checksums.sha256`、读 `manifest.json` 与覆盖缺口、识别源/目标 DSH 版本差异），集中询问真正影响结果的少数问题，再按你的授权执行恢复并实际验证。完整恢复、选择性恢复、跨版本恢复、保留现有数据等个性化要求都用自然语言表达；**Packer 不提供恢复命令**。

Agent 侧的完整流程与判断点见 [Agent 恢复指南](docs/AGENT-RECOVERY.md)；备份文件夹结构见 [备份格式](docs/BACKUP-FORMAT.md)。

## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop，目标 DSH `0.3.0-rc.4`。

- **备份范围**：当前 Profile 全树（不含 `.pnpm` 虚拟库）、`DSH_HOME` 用户数据、已识别的工作区指令与 Skills、插件文件、本地 `file:` 安装包、原生 Mnemon 运行时。工作区工程源码不收录。
- **需另行准备**：DSH 安装程序、工作区工程文件、外部模型资源。
- **不保存**：API Key 与已识别凭据。历史会话正文、第三方插件私有库仍可能含用户曾粘贴的敏感内容，请妥善保管。
- **恢复边界**：恢复执行、冲突处理、目标环境保护及验证由恢复 Agent 按自然语言授权负责；不兼容插件、缺失运行时与第三方 API 不兼容需升级对应插件；API Key 需重新填写；历史 v0.7.6 备份若原本已被旧过滤误删文件，无法凭空补回缺失字节。

> **备份可能包含私人会话、用户资料及插件数据，请勿公开分享。**

逐文件 SHA-256 校验证明「文件字节与生成时一致」；覆盖审计证明「声明范围内未发现关键覆盖缺口」，但都不证明来源可信，也不等于目标版本业务数据必然可解析。详见 [兼容性与验收边界](docs/COMPATIBILITY.md)。

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](docs/ui-design.md)
- **维护**：[兼容范围](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](docs/BUILD-TEST.md)
- **版本**：[CHANGELOG](CHANGELOG.md) · [v0.7.7 说明](docs/RELEASE-0.7.7.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
