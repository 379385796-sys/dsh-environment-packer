# DSH Environment Packer

**环境备份 · 把当前 DSH 环境存成一个文件夹，交给新环境恢复；v0.7.7 同时提供安全恢复命令行。**

[![版本 0.7.7](https://img.shields.io/badge/version-0.7.7-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[下载 v0.7.7](#下载与安装) · [快速上手](#备份与恢复) · [完整文档](#文档与反馈) · [English](README.en.md)

Packer 把当前 DSH 环境保存为结构化文件夹（Profile、用户数据、历史会话、工作区关联、插件与依赖、记忆与 Skills），任何 Agent 都能直接读取。v0.7.7 的目标宿主是 **DSH 0.3.0-rc.4**，并新增**退出 DSH 后运行的安全恢复命令行**：恢复前快照、非空目标安全合并、冲突保留双方原件、不兼容插件隔离保留、失败/中断自动回滚。它也能安全读取并恢复 v0.7.6 在 DSH 0.2.x 生成的历史备份。

## 为你的环境保留什么

- **完整环境备份**：当前 Profile、用户资料、历史 Session、工作区关联、Agent 指令、插件与依赖、本地安装包、记忆与 Skills。
- **Agent 可直接读取**：统一入口文档 + 结构化索引 + 原始文件；备份文件夹保持只读。
- **覆盖完整性检查**：声明插件的入口/导出文件缺失会记为关键缺口，不再把“字节校验通过”误报成“覆盖完整”。
- **精确凭据过滤**：只排除配置/数据区里的凭据文件并清空 JSON/YAML 密钥字段；`node_modules` 程序文件与 `.md` 记忆文档不再因文件名关键词被误删。不保存 API Key。
- **安全恢复命令行**：`node bin/restore.mjs` 默认只读预演；写入前保存快照并把每次变更记入事务日志；失败或崩溃可回滚/自动恢复。
- **跨版本插件兼容性**：按目标 DSH 版本检查 `engines.dsh` / DSH peer 范围；不兼容插件文件、依赖与配置全部保留但不启用，并报告升级要求。
- **Session 与工作区关联**：按 DSH 0.3 格式合并 `workspace.json`（WorkspaceId 键）与会话；显式路径映射时同步改写会话 header `cwd`/目录事件与 projectKey 目录。
- **成熟机制不变**：独立冷备份助手、进程检测（按安装/目标范围隔离无关 DSH 实例）、任务锁、读租约、中断处理、逐文件 SHA-256 校验。

## 看看界面

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer 独立冷备份助手成功页（v0.7.6 界面，v0.7.7 保持同一布局与交互）">

截图来自 v0.7.6 隔离测试环境；v0.7.7 保持相同的设置页与独立助手布局，仅更新版本、安全恢复说明与覆盖缺口提示。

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

重新启动后，在 **设置 → 环境备份** 确认版本为 0.7.7。目标宿主为 DSH `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.4 <0.4.0-0`）。

Market 条目：[DSH Market 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml)。

## 备份与恢复

### 在当前环境备份

1. 在 **设置 → 环境备份 → 备份** 点击「创建完整环境备份（离线）」，选择保存位置，确认私人数据提示。
2. 等独立助手接管，保存工作并正常退出全部 DSH 实例（包括托盘），回到助手确认继续。
3. 等待复制与校验完成，得到一个 `DSH-Backup-YYYYMMDD-HHMMSS` 文件夹。结果页可以直接「打开备份文件夹」或「复制恢复指令」。

### 在新环境恢复

**方式一：Packer 安全恢复命令行（推荐，v0.7.7 新增）**

完全退出目标 DSH 后，用 Packer 包内的 CLI（需 Node.js 22+ 执行环境）只读预演，再执行恢复：

```text
node bin/restore.mjs --backup "<备份文件夹>" --home "<目标 DSH_HOME>" --app-root "<DSH 安装目录>"
node bin/restore.mjs --backup "<备份文件夹>" --home "<目标 DSH_HOME>" --app-root "<DSH 安装目录>" --apply
```

- 预演不会写入任何文件；`--apply` 会先检查目标环境没有正在运行的 DSH。
- 目标已有且内容不同的文件不会被覆盖：目标原件保留，备份原件复制到 `<DSH_HOME>/.packer-restore/<run>/conflicts/` 并在报告/JSON 中列出。
- `package.json`、`cordis.patch.yml`、`workspace.json` 结构化合并，目标已有值优先；旧备份中为空的密钥字段不会覆盖目标已有密钥。
- 不兼容当前 DSH 版本的插件不加入 `dsh.profile.bundles`，其文件、依赖与补丁配置分别保留，并写入 `disabled-plugins.json` / `disabled-plugins.yml`。
- 每次写入前保存到 `snapshot/`，失败自动回滚；进程被强杀后再次运行会自动回滚未完成事务。
- 路径变化时用 `--workspace-map "旧路径=新路径"`（可重复）；恢复报告在 `<DSH_HOME>/.packer-restore/<run>/restore-report.json`。
- `data/inbox/` 默认不恢复；`--include-inbox` 仅写入惰性保留区。

**方式二：交给目标 DSH 中的 Agent**

把备份文件夹路径提供给 Agent，发送：

> 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

Agent 会先只读检查备份与目标环境，集中询问真正影响结果的少数问题（工作区映射、同名数据、插件重装方式），然后恢复并实际验证。API Key 需要你重新配置。

Agent 侧的完整流程与判断点见 [Agent 恢复指南](docs/AGENT-RECOVERY.md)；备份文件夹结构见 [备份格式](docs/BACKUP-FORMAT.md)。

## 支持范围与重要提醒

当前面向 **Windows x64** 的 DSH Desktop，目标 DSH `0.3.0-rc.4`。

- **备份范围**：当前 Profile 全树（不含 `.pnpm` 虚拟库）、`DSH_HOME` 用户数据、已识别的工作区指令与 Skills、插件文件、本地 `file:` 安装包、原生 Mnemon 运行时（优先取 Profile 配置的 `cliPath`）。工作区工程源码不收录。
- **需另行准备**：DSH 安装程序、工作区工程文件、外部模型资源。
- **不保存**：API Key 与已识别凭据。历史会话正文、第三方插件私有库仍可能含用户曾粘贴的敏感内容——备份只排除已识别的凭据文件与字段，请妥善保管。
- **恢复边界**：无法安全自动合并的数据只保留原件并报告冲突；不兼容插件不会被修改 engines 或强制加载；第三方插件自身的 API 不兼容需升级插件解决；API Key 需重新填写。

> **备份可能包含私人会话、用户资料及插件数据，请勿公开分享。**

逐文件 SHA-256 校验证明「文件字节与生成时一致」；覆盖审计证明「按声明范围应收录的运行时文件未遗漏」，但都不证明来源可信，也不等于业务数据在目标版本必然可解析。详见 [兼容性与验收边界](docs/COMPATIBILITY.md)。

## 文档与反馈

- **使用**：[Agent 恢复指南](docs/AGENT-RECOVERY.md) · [备份格式](docs/BACKUP-FORMAT.md) · [界面说明](docs/ui-design.md)
- **维护**：[兼容范围](docs/COMPATIBILITY.md) · [升级与回退](docs/UPGRADE-ROLLBACK.md) · [卸载与清理](docs/CLEANUP.md) · [构建与测试](docs/BUILD-TEST.md)
- **版本**：[CHANGELOG](CHANGELOG.md) · [v0.7.7 说明](docs/RELEASE-0.7.7.md) · [全部 Releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **问题与建议**：[提交 Issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

采用 [MIT License](LICENSE)。反馈时请勿附上备份文件夹内容、凭据或未脱敏日志。
