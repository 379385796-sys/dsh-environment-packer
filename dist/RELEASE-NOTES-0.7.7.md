# v0.7.7 — 适配 DSH 0.3.0-rc.4，修复真实事故缺陷并新增安全恢复

> 当前版本说明。历史版本的 Release Notes 保留在 [docs/history/](docs/history/) 与 [Releases](https://github.com/379385796-sys/dsh-environment-packer/releases) 中。

## 中文

### 主要变化

- **目标宿主 DSH 0.3.0-rc.4**：声明 `engines.dsh: >=0.3.0-rc.4 <0.4.0-0`；修复 `exports` 缺少 `./package.json` 导致客户端设置页不被发现的问题，并适配 `DSH_HOME` 规范化、`sameOrigin`、`webServer` 替换与安装版本解析。
- **修复真实灾难恢复暴露的缺陷**：
  - 凭据过滤不再误删 `node_modules` 程序文件（`assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs` 等）和 `.md` 记忆文档；Packer 自身可完整备份并恢复加载。
  - Mnemon 原生运行时优先从 Profile 配置的 `cliPath` 收录；缺失时明确报告并给出重装说明。
  - 新增覆盖完整性审计：插件固定入口/导出文件缺失会成为关键缺口，`manifest.coverage.complete=false`，不再把字节校验通过当作覆盖完整。
- **新增安全恢复引擎与 CLI**：`node bin/restore.mjs --backup <文件夹> --home <DSH_HOME> --app-root <DSH 安装目录>`。默认只读预演，`--apply` 写入；恢复前快照 + 事务日志，失败自动回滚、崩溃后下次自动恢复；冲突保留双方原件，结构化合并 `package.json`/`cordis.patch.yml`/`workspace.json`；不兼容插件保留文件与配置但不启用；支持工作区路径映射与会话 cwd/projectKey 重写。
- **跨版本恢复**：可读取并恢复 v0.7.6 在 DSH 0.2.2-rc.5 生成的历史备份；不修改第三方插件 engines，不绕过宿主兼容检查。
- 设置页仅更新版本与帮助说明，保持冻结布局，不新增恢复按钮。

### 使用方法

备份：**设置 → 环境备份 → 创建完整环境备份（离线）**，按助手提示正常退出 DSH。

恢复（推荐，目标 DSH 已退出）：

```text
node bin/restore.mjs --backup "<备份文件夹>" --home "<目标 DSH_HOME>" --app-root "<DSH 安装目录>"
node bin/restore.mjs --backup "<备份文件夹>" --home "<目标 DSH_HOME>" --app-root "<DSH 安装目录>" --apply
```

也可以继续把备份文件夹路径交给目标 DSH 中的 Agent，按自然语言指令恢复。

### 重要变更

- v0.7.7 **不兼容**旧版 ZIP 环境备份，不提供转换器；v0.7.6 文件夹备份可直接由 v0.7.7 恢复。
- **API Key 需要重新配置**；目标环境已有密钥与凭据不会被空值覆盖。
- **工作区工程文件需单独准备**。
- 文件名含 `token`/`cookie` 等关键词的程序与文档不再被误删；真实凭据存储仍排除。

### 已知边界

- 仅按 `engines.dsh`/DSH peer 范围预判插件兼容；运行时 API 不兼容需升级插件本身。
- 冲突数据不会被自动猜测合并：目标原件保留，备份副本保存在 `.packer-restore/<run>/conflicts/`。
- 历史会话正文、第三方私有库、附件可能含用户曾粘贴的敏感内容；只排除已识别凭据文件与字段。
- 仅支持 Windows x64。

## English

### What changed

- **Target host DSH 0.3.0-rc.4**: declares `engines.dsh: >=0.3.0-rc.4 <0.4.0-0`; adds `./package.json` to `exports` so the 0.3 client loader discovers the settings client module, and aligns `DSH_HOME` normalization, `sameOrigin`, `webServer` replacement and installed-version resolution.
- **Fixes from the real disaster recovery**:
  - Credential filtering no longer drops `node_modules` program files (`assets/credentials.cjs`, `lib/webdav-secret.js`, `token.mjs`, etc.) or `.md` memory documents; Packer can back up and restore itself completely.
  - Mnemon's native runtime is captured from the Profile's configured `cliPath` when available; otherwise a non-critical gap with reinstall guidance is reported.
  - Coverage audit: a declared plugin missing a runtime entry/export file becomes a critical gap with `manifest.coverage.complete=false`, so byte verification is never reported as complete coverage.
- **Safe restore engine and CLI**: `node bin/restore.mjs --backup <folder> --home <DSH_HOME> --app-root <DSH install root>`. Read-only dry run by default, `--apply` to write; pre-restore snapshot and transaction journal, automatic rollback on failure and recovery after crashes; conflicts keep both originals; structural merge of `package.json`/`cordis.patch.yml`/`workspace.json`; incompatible plugins keep files/config but are not enabled; `--workspace-map` rewrites session cwd/projectKey.
- **Cross-version restore**: reads and restores historical v0.7.6 backups created on DSH 0.2.2-rc.5; never rewrites third-party `engines` or bypasses host compatibility checks.
- The settings page only updates version/help text and keeps the frozen layout; no restore button is added.

### How to use

Back up through **Settings → Environment Backup → Create full environment backup (offline)** and normally quit DSH as instructed.

Restore (recommended, with target DSH closed):

```text
node bin/restore.mjs --backup "<backup folder>" --home "<target DSH_HOME>" --app-root "<DSH install root>"
node bin/restore.mjs --backup "<backup folder>" --home "<target DSH_HOME>" --app-root "<DSH install root>" --apply
```

Or give the backup folder to the Agent in the target DSH and ask it to restore.

### Important

- v0.7.7 is **not compatible** with old ZIP environment backups; v0.7.6 folder backups are restored directly by v0.7.7.
- **API keys must be re-entered**; existing target credentials and non-empty secret fields are never overwritten with empty values.
- **Workspace project files must be prepared separately.**
- Program files and docs whose names contain `token`/`cookie` keywords are no longer dropped; real credential stores remain excluded.

### Known limits

- Plugin compatibility is preflighted only through `engines.dsh` / DSH peer ranges; runtime API incompatibilities require upgrading the plugin itself.
- Conflicting data is not guessed: the target original stays and the backup copy is stored under `.packer-restore/<run>/conflicts/`.
- Historical session bodies, third-party plugin databases and attachments may contain sensitive content pasted earlier; only recognized credential files and fields are excluded.
- Windows x64 only.
