# DSH Environment Packer

**环境备份 · 把当前 DSH 环境存成一个文件夹，交给新环境里的 Agent 恢复。**

[![版本 0.7.6](https://img.shields.io/badge/version-0.7.6-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.6)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[下载 v0.7.6](#下载与安装) · [快速上手](#备份与恢复) · [完整文档](#文档与反馈) · [English](README.en.md)

Packer 只做一件事：**在你熟悉的环境里，把 DSH 环境完整、准确地存下来**。恢复交给目标环境里的 Agent——它更了解本机的路径、版本和数据差异，不需要任何恢复程序，也不需要提前安装本插件。

v0.7.6 取消了独立恢复器和 ZIP 环境归档：备份是一个结构化文件夹，`README.md`、`index/*.json` 和 `docs/*.md` 让 Agent 直接读懂它，而不是先解压再猜。

## 为你的环境保留什么

- **完整环境备份**：当前 Profile、用户资料、历史 Session、工作区关联、Agent 指令、插件与依赖、本地安装包、记忆与 Skills。
- **Agent 可直接读取**：统一入口文档 + 结构化索引 + 原始文件，按需读取，不必把整个备份塞进上下文。
- **Session 与工作区关联清晰可查**：会话目录名、会话头 `cwd`、工作区登记表三者的对应关系写入索引，路径变化时 Agent 有据可依。
- **不保存 API Key**：采集阶段排除凭据文件、清空配置中的密钥字段，其余 provider/model/baseURL/参数保留。
- **成熟机制不变**：助手接管、进程检测、任务锁、中断处理、异常清理、逐文件完整性校验。
- **旧容量上限取消**：不再有单文件 128 MiB、总载荷 2 GiB、60,000 条目的归档限制。

## 看看界面

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer v0.7.6 的独立冷备份助手成功页：真实备份文件夹路径、文件数与逐文件校验结论">

截图来自隔离测试环境中的真实界面，不含私人会话、路径或密钥。设置页截图会在真实宿主验收完成后补上；未完成的验收项见 [兼容性与验收边界](docs/COMPATIBILITY.md)。

## 下载与安装

从 [v0.7.6 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.6) 下载并用同页校验清单核对 SHA-256：

| 下载 | 用途 |
| --- | --- |
| [插件 TGZ](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.6/dsh-environment-packer-0.7.6.tgz) | 安装到 DSH |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.6/SHA256SUMS.txt) | 核对下载文件 |

保存工作并正常退出全部 DSH 实例后，通过 Desktop 官方插件管理流程安装 TGZ。已配置 CLI 时可用：

```text
dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
```

重新启动后，在 **设置 → 环境备份** 确认版本为 0.7.6。从 0.7.5 升级沿用原 pnpm store 即可；插件版本升级与「不兼容旧 ZIP 环境备份」是两件事，见 [升级与回退](docs/UPGRADE-ROLLBACK.md)。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。

## 备份与恢复

### 在当前环境备份

1. 在 **设置 → 环境备份 → 备份** 点击「创建完整环境备份（离线）」，选择保存位置，确认私人数据提示。
2. 等独立助手接管，保存工作并正常退出全部 DSH 实例（包括托盘），回到助手确认继续。
3. 等待复制与校验完成，得到一个 `DSH-Backup-YYYYMMDD-HHMMSS` 文件夹。结果页可以直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复

1. 把备份文件夹复制到目标电脑。
2. 打开 DeepSeek Harness，把文件夹路径提供给 Agent。
3. 发送：

   > 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境，集中询问真正影响结果的少数问题（工作区映射、同名数据、插件重装方式），然后恢复并实际验证。API Key 需要你重新配置。

Agent 侧的完整流程与判断点见 [Agent 恢复指南](docs/AGENT-RECOVERY.md)；备份文件夹结构见 [备份格式](docs/BACKUP-FORMAT.md)。

## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop。

- **备份范围**：当前 Profile 全树（不含 `.pnpm` 虚拟库）、`DSH_HOME` 用户数据、已识别的工作区指令与 Skills、插件文件、本地 `file:` 安装包、原生工具。工作区工程源码不收录。
- **需另行准备**：DSH 安装程序、工作区工程文件、外部模型资源。
- **不保存**：API Key 与已识别凭据。历史会话正文、第三方插件私有库仍可能含用户曾粘贴的敏感内容——备份只排除已识别的凭据文件与字段，请妥善保管。

> **备份可能包含私人会话、用户资料及插件数据，请勿公开分享。**

逐文件 SHA-256 校验证明「文件字节与生成时一致」，不证明来源可信，也不等于业务已可用。恢复效果取决于目标 Agent、DSH 版本与数据兼容性。详见 [兼容性与验收边界](docs/COMPATIBILITY.md)。

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](docs/ui-design.md)
- **维护**：[兼容范围](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](docs/BUILD-TEST.md)
- **版本**：[CHANGELOG](CHANGELOG.md) · [v0.7.6 说明](docs/RELEASE-0.7.6.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
