# v0.7.7 — DSH 0.3.0-rc.4、真实事故缺陷修复与产品边界纠偏

> **同版本发行纠偏（透明记录）**
>
> v0.7.7 曾于 2026-12-20 短暂发布过一个范围错误的候选：未经授权新增原生恢复 CLI、恢复引擎、数据合并与回滚执行体系。现已按作者要求**同版本纠偏重发**，完整撤销未授权恢复执行功能，仅保留宿主兼容修复与备份缺陷修复。
>
> - 旧错误候选 TGZ：240,703 字节，SHA-256 `1ff70d50945e54d15bf80949db3cd46aca106b194c4e39419772fef72b227d3c`（已撤回）。
> - 纠偏后 TGZ：`dsh-environment-packer-0.7.7.tgz`，**220,871 字节**，SHA-256 `a10daf0e227bc0478653e63690d5b211ed49f82c37c535c1af6eb17135407098`（与 Release 页 `SHA256SUMS.txt` 一致）。
> - 旧 Release/Tag 已撤回并基于纠偏提交重建；v0.7.6 及更早版本不变。

## 中文

### 永久产品定位

**Packer 负责备份，Agent 通过自然语言指令负责恢复。** 自然语言恢复是唯一正式支持的恢复方式；Packer 不提供恢复 CLI、恢复引擎、数据合并/回滚执行系统或一键恢复按钮。

### 主要变化

- **目标宿主 DSH 0.3.0-rc.4**：声明 `engines.dsh: "0.3.0-rc.4"`（仅实际验证的精确版本）；修复 `exports` 缺少 `./package.json` 导致客户端设置页不被发现的问题，并适配 `DSH_HOME` 规范化、`sameOrigin`（拒绝 DNS rebinding，接受同端口回环别名）、`webServer` 替换重注册与安装版本解析。
- **修复真实灾难恢复暴露的缺陷**：
  - 凭据过滤不再误删 `node_modules` 程序文件（`assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs` 等）和 `.md` 记忆文档；真实凭据存储即使位于 `node_modules` 下仍排除；Packer 自身可完整备份并恢复加载。
  - Mnemon 原生运行时优先从 Profile 配置的 `cliPath` 收录；缺失时明确报告并给出重装说明。
  - 新增覆盖完整性审计：插件入口/导出文件缺失会成为关键缺口，`manifest.coverage.complete=false`，不再把字节校验通过当作覆盖完整。
  - 凭据脱敏支持带引号键、单行流式映射与 ≤64 MiB 配置；更大的配置流式扫描后排除或记为 opaque，均记录在 `meta/coverage.json`；脱敏后重新解析校验。
- **恢复材料完善（仅文档）**：`docs/AGENT-RECOVERY.md` 与备份内恢复指南指导 Agent 校验完整性与缺口、识别版本差异、保护目标现有数据、处理同名/结构化数据冲突、保留目标凭据/模型配置、处理不兼容插件与缺失运行时、恢复前保护与恢复后实际验证。
- **撤销未授权功能**：删除 `lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js`、恢复专用测试及界面/文档/打包中的恢复 CLI 内容；历史记录保留在 `evidence/v0.7.7/history/`。
- 设置页仅更新版本与帮助说明，保持冻结布局，不新增恢复按钮或命令。

### 使用方法

备份：**设置 → 环境备份 → 创建完整环境备份（离线）**，按助手提示正常退出 DSH。

恢复：把备份文件夹路径交给目标 DSH 中的 Agent，用自然语言描述需求，例如：

> 请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。

完整恢复、选择性恢复、跨版本恢复、保留当前模型配置/凭据/目标独有数据等要求都用自然语言表达。

### 重要变更

- v0.7.7 **不兼容**旧版 ZIP 环境备份；v0.7.6 文件夹备份（`dsh-environment-backup/1`）可由恢复 Agent 直接读取。
- **API Key 需要重新配置**；恢复时由 Agent 按你的要求保留目标已有凭据与模型配置。
- **工作区工程文件需单独准备**。
- 文件名含 `token`/`cookie` 等关键词的程序与文档不再被误删；真实凭据存储仍排除。

### 已知边界

- 仅按 `engines.dsh`/DSH peer 范围预判插件兼容；运行时 API 不兼容需升级插件本身。
- 恢复由 Agent 按自然语言与用户授权执行；无法安全合并的数据（如 SQLite/二进制）应保留双方原件并报告，Packer 不自动合并。
- 历史会话正文、第三方私有库、附件可能含用户曾粘贴的敏感内容；只排除已识别凭据文件与字段。
- 仅支持 Windows x64。

### 验证

- 回归：`v077-compat-test`、`v077-backup-integrity-test`、`v077-scope-test`、`v077-release-consistency-test`、`credentials-test`、`folder-backup-test` 等通过。
- 独立 Agent 自然语言恢复：同版本（v0.7.7 备份 → DSH 0.3.0-rc.4）、历史跨版本（v0.7.6 在 0.2.2-rc.5 合成备份 → 0.3.0-rc.4）、选择性恢复与保留非空目标数据；恢复后启动真实沙箱宿主验证 Packer 路由/客户端、兼容插件、会话读取与不兼容插件处理。证据见仓库 `evidence/v0.7.7/`。

## English

> **Same-version release correction (transparent record)**
>
> v0.7.7 briefly published a wrongly scoped candidate on 2026-12-20 that had added an unauthorized native restore CLI, restore engine, merge and rollback execution system. It was withdrawn and re-released as the same version after removing all unauthorized restore functionality and keeping only host-compatibility and backup-defect fixes.
>
> - Superseded incorrect candidate TGZ: 240,703 bytes, SHA-256 `1ff70d50945e54d15bf80949db3cd46aca106b194c4e39419772fef72b227d3c` (withdrawn).
> - Corrected TGZ: `dsh-environment-packer-0.7.7.tgz`, **220,871 bytes**, SHA-256 `a10daf0e227bc0478653e63690d5b211ed49f82c37c535c1af6eb17135407098` (matches `SHA256SUMS.txt` on the release page).
> - The old release/tag were withdrawn and rebuilt from the correction commit; v0.7.6 and earlier are unchanged.

### Permanent product specification

**Packer backs up; an Agent restores through natural-language instructions.** Natural-language restore is the only officially supported restore method. Packer provides no restore CLI, restore engine, merge/rollback execution system or one-click restore button.

### What changed

- **Target host DSH 0.3.0-rc.4**: declares `engines.dsh: "0.3.0-rc.4"` (the exact validated version); adds `./package.json` to `exports` so the 0.3 client loader discovers the settings client module, and aligns `DSH_HOME` normalization, `sameOrigin` (blocking DNS rebinding, accepting same-port loopback aliases), `webServer` replacement re-registration and installed-version resolution.
- **Fixes from the real disaster recovery**:
  - Credential filtering no longer drops `node_modules` program files (`assets/credentials.cjs`, `lib/webdav-secret.js`, `token.mjs`, etc.) or `.md` memory documents; real credential stores remain excluded even inside `node_modules`; Packer can back up and restore itself completely.
  - Mnemon's native runtime is captured from the Profile's configured `cliPath` when available; otherwise a non-critical gap with reinstall guidance is reported.
  - Coverage audit: a declared plugin missing a runtime entry/export file becomes a critical gap with `manifest.coverage.complete=false`, so byte verification is never reported as complete coverage.
  - Credential redaction covers quoted keys, single-line flow mappings and configs up to 64 MiB; larger configs are stream-scanned then excluded or recorded opaque in `meta/coverage.json`; redacted docs are re-parsed.
- **Recovery material (documentation only)**: `docs/AGENT-RECOVERY.md` and the guides inside each backup tell the restoring Agent how to verify checksums and coverage gaps, identify version differences, protect existing target data, handle same-name/structured-data conflicts, keep target credentials/model configuration, handle incompatible plugins and missing runtimes, and verify after restoring.
- **Removed unauthorized functionality**: deleted `lib/restore.js`, `bin/restore.mjs`, `lib/semver-lite.js`, restore-only tests and restore CLI references in UI/docs/packaging; history kept under `evidence/v0.7.7/history/`.
- The settings page only updates version/help text and keeps the frozen layout; no restore button or command is added.

### How to use

Back up through **Settings → Environment Backup → Create full environment backup (offline)** and normally quit DSH as instructed.

Restore: give the backup folder path to the Agent in the target DSH and describe the request in natural language, for example:

> Read this DSH environment backup folder and restore it according to this machine's actual environment. If anything is uncertain, pause and ask me.

Full, selective, cross-version, preserve-current-model/credentials/target-only-data requirements are all expressed in natural language.

### Important

- v0.7.7 is **not compatible** with old ZIP environment backups; v0.7.6 folder backups (`dsh-environment-backup/1`) are read directly by the restoring Agent.
- **API keys must be re-entered**; the Agent keeps existing target credentials and model configuration as you instruct.
- **Workspace project files must be prepared separately.**
- Program files and docs whose names contain `token`/`cookie` keywords are no longer dropped; real credential stores remain excluded.

### Known limits

- Plugin compatibility is preflighted only through `engines.dsh` / DSH peer ranges; runtime API incompatibilities require upgrading the plugin itself.
- Restore is executed by the Agent under natural-language authorization; data that cannot be merged safely (e.g. SQLite/binary) should keep both originals and be reported; Packer does not merge automatically.
- Historical session bodies, third-party plugin databases and attachments may contain sensitive content pasted earlier; only recognized credential files and fields are excluded.
- Windows x64 only.

### Verification

- Regression: `v077-compat-test`, `v077-backup-integrity-test`, `v077-scope-test`, `v077-release-consistency-test`, `credentials-test`, `folder-backup-test`, etc. pass.
- Independent Agent natural-language restore: same version (v0.7.7 backup → DSH 0.3.0-rc.4), historical cross-version (v0.7.6 synthetic backup on 0.2.2-rc.5 → 0.3.0-rc.4), and selective restore preserving non-empty target data; after restoring, a real sandbox host verifies the Packer route/client, compatible plugin, session reads and incompatible-plugin handling. Evidence in `evidence/v0.7.7/`.
