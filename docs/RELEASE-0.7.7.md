# v0.7.7 — DSH 0.3.0-rc.4、真实事故缺陷修复与安全恢复

**发布日期：** 2026-12-20

## 本轮目标与真实事故依据

v0.7.7 基于一份真实灾难恢复报告：Packer v0.7.6 在 DSH 0.2.2-rc.5 生成的备份，被恢复到另一台机器（或新宿主）的 DSH 0.3.0-rc.4。25,670 个文件 SHA-256 全部通过，但恢复后暴露了：

- 凭据过滤误排除正常程序文件与记忆文档（`dshmarket/lib/webdav-secret.js`、`dsh-environment-packer/assets/credentials.cjs`、`markdown-it/lib/token.mjs`、chromium-bidi/puppeteer-core/mysql2/dsh-cost-meter 部分文件、正常 Mnemon 记忆文档）；
- Packer 自身因缺少 `assets/credentials.cjs` 无法加载；
- Mnemon 原生运行时未被收录；
- 旧插件兼容性、非空目标合并、恢复前保护、失败处理与自动恢复链路尚未验证。

本轮同时完成 DSH 0.3.0-rc.4 兼容适配。**正式 DSH 环境在开发、测试、发行全过程未被写入、停止或重启**；所有测试使用独立复制的 0.3.0-rc.4 安装、独立 `DSH_HOME`/Profile/端口与合成数据。

## 修复内容

### 1. DSH 0.3.0-rc.4 兼容

| 问题 | 修复 |
| --- | --- |
| 客户端设置页不加载 | `package.json#exports` 增加 `"./package.json": "./package.json"`（0.3.0 `dsh-client-modules` 通过包清单定位客户端行）；真实宿主页面 boot 条目已出现 `dsh-environment-packer` |
| 宿主兼容声明 | 增加 `"engines": { "dsh": ">=0.3.0-rc.4 <0.4.0-0" }`；不添加 DSH peerDependencies |
| `DSH_HOME` 空白/`~` 行为 | `index.js` 按官方 `resolveDshHome` 语义解析：空白视为未设置、支持 `~`/`~/`/`~\`、最终 `path.resolve` |
| `sameOrigin` 在 `localhost` 别名误拒 | 比较 Origin authority 与请求 Host，无 Host 时回退 `getOrigin()` |
| `webServer` 服务替换后路由丢失 | 记录注册所在实例；实例变化时释放旧路由并重新注册 |
| 非 Desktop 无法读取版本 | `lib/collect-version.js` 增加 `resolveDshVersion()`：依次尝试显式根、`DSH_DESKTOP_ROOT`、`dirname(execPath)/resources/app.asar`、argv 中内嵌的 `app.asar` 路径 |
| 进程检测误把无关 DSH 当写入者 | 同安装 exe 仍保守阻塞；不同安装仅在命令行引用目标根或目标是默认 home 时阻塞；无关正式 DSH 不阻塞隔离备份/恢复 |
| 工作区登记结构 | `index/workspaces.json` 适配 DSH 0.3 `workspace.json`（`tables.workspaces` 以 WorkspaceId 为键，记录含 `path/title/sessionIds/createdAt/updatedAt`） |
| 设置迁移知识 | 文档说明 0.3 设置位于 Profile/Home `cordis.patch.yml`，`settings.yaml.imported` 为遗留 |

### 2. 凭据过滤（非临时白名单）

- 文件级排除只针对配置/数据区域的凭据存储（`.credentials.yaml/.yml/.json`、`.env*`、`auth.json`、cookies、私钥、`*.json/yml/ini/txt` 等中的 secret/token/password/cookie 关键词）。
- `node_modules` 内均视为程序文件，不按文件名关键词排除；代码/文档/媒体/二进制扩展名（`.js/.cjs/.mjs/.ts/.md/.png/...`）不按关键词排除。
- 仍排除真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等，即使位于 `node_modules` 下）；JSON/YAML 密钥字段仍清空并支持带引号键与单行流式映射；可解析配置 ≤64 MiB 内存脱敏，超过 64 MiB 流式扫描后排除含密钥文件或记为 opaque；脱敏后的 YAML 重新解析，无效即失败（`CREDENTIAL_REDACTION_INVALID`）。
- 所有排除/脱敏/opaque 都写入 `manifest.coverage` 与 `meta/coverage.json`（含 `complete`/`audit` 摘要）。

### 3. 覆盖完整性

- Plugin runtime audit：检查声明的每个插件 `package.json`、`main`/`module`/`icon`/`dsh.bundle.patch`/`exports` 目标（含 `locale/*.json` 通配）；缺失产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING`，`coverage.complete=false`。
- Mnemon 原生运行时优先从 Profile 配置的 `cliPath` 收录（`source: configured-cli-path`），回退官方 npm 平台包；缺失报告带重装说明。
- Manifest/coverage 增加 `coverage.complete`、`coverage.audit`（捕获/写入/排除/脱敏/跳过/插件数）；设置页对关键缺口显示警示。

### 4. 安全恢复引擎与 CLI

`lib/restore.js` + `bin/restore.mjs`：

- **先验证再写入**：重算备份全部 checksums，缺失/篡改/多余文件、清单计数不一致均在触碰目标前失败。
- **预演默认**：不带 `--apply` 只读分析并输出 JSON/摘要；`--apply` 要求确认与目标静默，CLI 还会检查目标环境无运行中 DSH（`TARGET_DSH_RUNNING`）。
- **非空目标合并**：
  - 缺失文件复制；相同文件跳过；不同文件保留目标原件，备份副本保存到 `.packer-restore/<run>/conflicts/`，逐项报告。
  - `package.json` 合并依赖与 bundles（目标已有版本/字段优先），只添加目标缺失且与目标 DSH 版本兼容的 bundle。
  - `cordis.patch.yml` 按 `id` 合并：目标已有配置优先，补充备份独有字段；备份中因脱敏为空的密钥字段不覆盖目标已有密钥；不兼容插件的条目移入 `disabled-plugins.yml`。
  - `workspace.json`：WorkspaceId 键合并；同路径工作区合并 `sessionIds`，保留目标标题/时间；新增工作区加入 `workspaceIds`；归档/固定集合取并集；`defaultWorkspaceId` 优先目标有效值。
  - 所有其他文件（含 SQLite/`.db`/二进制）不做字段或文件级合并：冲突时保留双方。
  - 外部 memory/skills/agents 根、工作区指令与 skills 按根与映射恢复；`data/inbox/` 默认不恢复。
  - `--workspace-map 旧=新`：工作区登记路径、会话 header `cwd`、`working-directory/change` 事件同步改写，并把会话文件移动到新 `projectKey` 目录；历史消息正文不改写。
- **插件跨版本兼容**：按官方 0.3.0 规则（有 `engines.dsh` 则仅看它，否则看 `@deepseek-ai/dsh*` peer；`workspace:*` 等映射目标版本；includePrerelease 语义）判定；不兼容插件文件与依赖仍复制保留，但不启用，报告 `requirements/reason/upgradeRequired`；不修改第三方 engines、不创建豁免。
- **事务与回滚**：写入前按“写入字节 + 预计快照字节 + 冲突副本字节”检查目标卷可用空间（不足返回 `TARGET_VOLUME_FULL`）；每次写入前将目标原文件快照到 `snapshot/` 并设置私有 ACL，逐项追加 `ops.ndjson`；失败按逆序恢复快照、删除新建文件与空目录并清理临时文件；进程强杀后下次恢复（或 `--recover`）自动回滚未完成事务；回滚失败标记 `rollback-failed` 并在解除占用/权限后通过 `--recover` 重试，期间新的恢复以 `RESTORE_RECOVERY_INCOMPLETE` 拒绝写入；重解析点、目标位于备份内与恶意备份路径被拒绝；目标链接包目录（pnpm junction）不写入，保留目标并报告冲突。
- **写入后验证**：重读写入文件比对 SHA-256；JSON/YAML 解析校验；恢复的会话头/日志通过 `decodeSession`；会话列表/打开由真实宿主验证。
- **报告**：`restore-report.json` 包含计数、冲突、不兼容插件、快照、验证结果、运行目录；不包含任何密钥值。

### 5. 未改动 / 保持的边界

- 备份文件夹格式仍为 `dsh-environment-backup/1`，与 v0.7.6 相同；不兼容旧 ZIP。
- 没有新增设置页恢复按钮；恢复 CLI 在 DSH 退出后运行，避免改写运行中宿主的数据。
- 没有引入新的第三方依赖；`lib/semver-lite.js` 为自写子集。

## 验证与证据

见仓库 `evidence/v0.7.7/`（测试结果、SHA-256 与发行校验）与各测试文件：

- `test/v077-compat-test.mjs`（5 组兼容性守卫，含 DNS rebinding 与 semver 边界）
- `test/v077-backup-integrity-test.mjs`（凭据误伤、Mnemon、插件入口缺口、覆盖完整性、>64 MiB 配置）
- `test/v077-release-consistency-test.mjs`（TGZ 文件与工作树逐文件哈希、SHA256SUMS、清单字段）
- `test/credentials-test.mjs`（含程序文件/文档误伤边界、带引号/流式 YAML、大文件扫描）
- `test/restore-test.mjs`（13 场景：同版本、历史跨版本、非空合并与冲突、路径映射、损坏备份、失败回滚、崩溃恢复、冲突副本、文件占用/类型冲突、磁盘空间预检、重解析点/路径越界、目标链接包保护、回滚失败阻断与重试）
- `test/restore-host-test.mjs`（真实隔离 DSH 0.3.0-rc.4 全链路）
- 既有备份/会话/兼容/PS1 编码/清单测试通过；`lib/semver-lite.js` 与 DSH 0.3 内置 semver 7.8.6 差分 351 项 0 不一致。

## 已知边界

见 `docs/COMPATIBILITY.md`。重点：只按 engines/peer 预判插件兼容，运行时 API 不兼容仍需升级插件；冲突不自动猜测；API Key 仍需重新配置；仅 Windows x64。
