# v0.7.7 — DSH 0.3.0-rc.4、真实事故缺陷修复与产品边界纠偏

**发布日期：** 2026-12-20

> **同版本发行纠偏说明（透明记录）**
>
> 本版本曾于同日短暂发布过一个范围错误的候选：它未经作者授权新增了原生恢复 CLI、恢复引擎、数据合并与回滚执行体系，偏离了「Packer 只负责备份、恢复通过自然语言由 Agent 完成」的产品定位。作者随即要求纠偏。本次**同版本（v0.7.7）**重新发行完整撤销了这些未授权功能，仅保留宿主兼容修复与备份缺陷修复，并重写恢复指南。
>
> - 旧错误候选的 TGZ：240,703 字节，SHA-256 `1ff70d50945e54d15bf80949db3cd46aca106b194c4e39419772fef72b227d3c`（已撤回，不再作为发行资产）。
> - 纠偏后的 TGZ 与 `SHA256SUMS.txt` 一同重新上传到唯一的 v0.7.7 Release；新的 SHA-256 以 Release 页面的 `SHA256SUMS.txt` 为准。旧候选的 Commit、Tag 对象与资产身份记录保存在仓库 `evidence/v0.7.7/RELEASE-IDENTITY-initial.json`（保留在 Git 历史中，不改写历史、不 force push）。
> - v0.7.6 及更早版本不受影响。

## 永久产品定位

**Packer 负责备份，Agent 通过自然语言指令负责恢复。** 自然语言恢复是 Packer 唯一正式支持的恢复方式。本版本不提供恢复 CLI、恢复执行引擎、数据合并/回滚执行系统、一键恢复按钮或自动恢复服务；恢复所需的路径适配、冲突处理、目标保护和验证由恢复 Agent 在用户授权下完成。此纪律已写入 `AGENTS.md`、`README.md`、`README.en.md` 与 `docs/AGENT-RECOVERY.md`（以及每个备份内的恢复指南）。

## 本轮目标与真实事故依据

基于作者桌面的真实灾难恢复报告：Packer v0.7.6 在 DSH 0.2.2-rc.5 生成的备份被恢复至 DSH 0.3.0-rc.4。25,670 个文件 SHA-256 全部通过，但暴露了备份侧缺陷：

- 凭据过滤误排除正常程序文件与记忆文档（`dshmarket/lib/webdav-secret.js`、`dsh-environment-packer/assets/credentials.cjs`、`markdown-it/lib/token.mjs`、chromium-bidi/puppeteer-core/mysql2/dsh-cost-meter 部分程序文件、正常 Mnemon 记忆文档）；
- Packer 自身因缺少 `assets/credentials.cjs` 无法加载；
- Mnemon 原生运行时未被收录；
- SHA-256 全通过被误读为"备份完整"，而插件运行时文件与原生运行时存在覆盖缺口；
- 恢复 Agent 所需的宿主 0.3 数据模型（设置迁移、WorkspaceId 登记、客户端加载）说明不足。

研发、测试、恢复验证全程使用独立复制的 DSH 0.3.0-rc.4 安装、独立 `DSH_HOME`/Profile/端口与合成数据；**作者正式 DSH 环境未被写入、停止或重启**。

## 实际修复

### 1. DSH 0.3.0-rc.4 兼容

| 问题 | 修复 |
| --- | --- |
| 客户端设置页不加载 | `package.json#exports` 增加 `"./package.json": "./package.json"`（0.3.0 `dsh-client-modules` 通过包清单定位客户端行）；真实宿主页面 boot 条目已出现 `dsh-environment-packer` |
| 宿主兼容声明 | `"engines": { "dsh": "0.3.0-rc.4" }`（只声明实际验证的精确版本）；不添加 DSH peerDependencies |
| `DSH_HOME` 空白/`~` 行为 | `index.js` 按官方 `resolveDshHome` 语义解析：空白视为未设置、支持 `~`/`~/`/`~\`、最终 `path.resolve` |
| `sameOrigin` 在 `localhost` 别名误拒 | 仅信任与绑定地址一致的 Origin，或同端口的回环别名（`localhost` / `127.x` / `[::1]`）；Origin 与 Host 都必须一致，拒绝 DNS rebinding |
| `webServer` 服务替换后路由丢失 | 记录注册所在实例；实例变化时释放旧路由并重新注册 |
| 非 Desktop 无法读取版本 | `lib/collect-version.js` 增加 `resolveDshVersion()`：依次尝试显式根、`DSH_DESKTOP_ROOT`、`dirname(execPath)/resources/app.asar`、argv 中内嵌的 `app.asar` 路径 |
| 进程检测误把无关 DSH 当写入者 | 同安装 exe 仍保守阻塞；不同安装仅在命令行引用目标根或目标是默认 home 时阻塞；无关正式 DSH 不阻塞隔离备份 |
| 工作区登记结构 | `index/workspaces.json` 适配 DSH 0.3 `workspace.json`（`tables.workspaces` 以 WorkspaceId 为键，记录含 `path/title/sessionIds/createdAt/updatedAt`） |
| 设置迁移知识 | 备份文档说明 0.3 设置位于 Profile/Home `cordis.patch.yml`，`settings.yaml.imported` 为遗留 |

### 2. 凭据过滤（根因修复，非临时白名单）

- 文件级排除只针对配置/数据区域的凭据存储（`.credentials.yaml/.yml/.json`、`.env*`、`auth.json`、cookies、私钥、`*.json/yml/ini/txt` 等中的 secret/token/password/cookie 关键词）。
- `node_modules` 内程序文件与代码/文档/媒体/二进制扩展名（`.js/.cjs/.mjs/.ts/.md/.png/...`）不按文件名关键词排除；未知扩展名的普通数据也不因关键词被误删。
- 真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除。
- JSON/YAML 密钥字段清空支持带引号键与单行流式映射；可解析配置 ≤64 MiB 内存脱敏，超过 64 MiB 流式扫描——命中则排除并记 `large-config-with-secret`，未命中则原样保留并记 `large-config-not-redacted`；解析失败且疑似含密钥则排除，否则记为 `unparseable-config`。脱敏后的 YAML/JSON 重新解析，无效即中止（`CREDENTIAL_REDACTION_INVALID`）。
- 所有排除/脱敏/opaque 写入 `manifest.coverage` 与 `meta/coverage.json`（含 `complete`/`audit` 摘要）。

### 3. 覆盖完整性

- 插件运行时审计：检查声明插件的 `package.json`、`main`/`module`/`dsh.bundle.patch`/`exports` 目标（含 `locale/*.json` 通配；顶层 `icon` 展示元数据不参与关键缺口判定，仅当通过 `exports` 导出图标时检查）；缺失产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING`，`coverage.complete=false`。
- Mnemon 原生运行时优先从 Profile 配置的 `cliPath` 收录（`source: configured-cli-path`），回退官方 npm 平台包；缺失报告 `MNEMON_RUNTIME_NOT_CAPTURED` 及重装说明。
- `manifest.json` / `meta/coverage.json` 增加 `coverage.complete`、`coverage.audit`；设置页对关键缺口显示警示，不再把字节校验通过当作覆盖完整。

### 4. 恢复材料（仅文档与元数据）

- 重写仓库 `docs/AGENT-RECOVERY.md` 与备份内 `docs/01-restore.md`–`05-limits.md`：如何验证 checksums 与覆盖缺口、识别源/目标宿主版本差异、保护目标现有数据、处理同名/结构化数据冲突（SQLite 不做文件级合并）、保留目标凭据/模型配置与作者指定内容、处理不兼容插件与缺失运行时、恢复前保护与恢复后实际验证。
- 备份 `README.md` 与索引继续提供源/目标版本、目录结构、索引与缺口清单。**这些是给恢复 Agent 阅读的指导，不是 Packer 的执行功能。**

### 5. 已撤销的未授权功能

- 删除 `lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js` 及恢复专用测试（`test/restore-test.mjs`、`test/restore-host-test.mjs`）。
- 移除设置页帮助中的恢复 CLI 文案、文档/README/CHANGELOG/证据中的恢复 CLI 与 `--apply`/`--force` 说明、`package.json#files` 及打包校验中的恢复文件。
- 保留 `evidence/v0.7.7/history/` 中的纠偏前记录作为历史证据；不清理任何历史开发目录。

## 验证与证据

详见仓库 `evidence/v0.7.7/`（回归结果、发行校验、独立 Agent 自然语言恢复记录）与测试文件：

- `test/v077-compat-test.mjs`（0.3.0 兼容：exports/DSH_HOME/sameOrigin/webServer/版本解析）
- `test/v077-backup-integrity-test.mjs`（凭据误伤、Mnemon、插件入口缺口、覆盖完整性、大配置）
- `test/v077-scope-test.mjs`（产品边界：只备份、无恢复执行残留、永久规范写入文档）
- `test/v077-release-consistency-test.mjs`（TGZ 与工作树逐文件哈希、字段、`SHA256SUMS`）
- `test/credentials-test.mjs`、`test/folder-backup-test.mjs`、`test/session-index-test.mjs`、`test/client-bundle-test.mjs` 等既有回归。
- **独立 Agent 自然语言恢复**：未参与开发的独立 Agent 只读备份与指南，在隔离 Sandbox 完成同版本恢复、v0.7.6 历史备份跨版本恢复、选择性恢复与保留非空目标数据；随后启动真实 DSH 0.3.0-rc.4 沙箱宿主验证 Packer 路由/客户端、兼容插件、会话读取、不兼容插件处理与目标数据保留。

## 已知边界

见 `docs/COMPATIBILITY.md`。重点：只按 engines/peer 预判插件兼容，运行时 API 不兼容仍需升级插件；API Key 需重新配置；历史 v0.7.6 备份若原本已被旧过滤误删文件无法凭空补回；恢复由 Agent 按自然语言与用户授权执行，Packer 不保证自动合并；仅 Windows x64。
