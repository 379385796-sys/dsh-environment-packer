# v0.7.7 纠偏后评估（备份缺陷 → 根因 → 修复 → 测试 → 验收）

日期：2026-12-20（同版本纠偏后）
范围：仅备份侧修复与 DSH 0.3.0-rc.4 兼容；恢复执行功能已全部撤销，恢复由独立 Agent 按自然语言完成。

## 1. 真实灾难恢复报告中的问题归类

| # | 事故现象 | 归类 | 根因 | v0.7.7 修复 | 验证 | 结果 |
|---|---|---|---|---|---|---|
| 1 | `dshmarket/lib/webdav-secret.js`、`dsh-environment-packer/assets/credentials.cjs`、`markdown-it/lib/token.mjs`、chromium-bidi / puppeteer-core / mysql2 / dsh-cost-meter 部分程序文件被排除 | Packer 缺陷 | 凭据过滤对任意路径的文件名关键词做整文件排除（`CREDENTIAL_PATTERN`） | `assets/credentials.cjs` 仅在配置/数据扩展名区域按文件名识别凭据存储；`node_modules` 程序文件、代码/文档/媒体/二进制扩展名及未知扩展名数据不因关键词误删；真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、`secrets.json`、`id_rsa` 等）及 `node_modules` 内的私钥/密钥库扩展名（`.pem`/`.key`/`.p12`/`.pfx`/`.jks`/`.keystore`，公开证书 `public/cert/ca/chain/root` 前缀除外）仍排除 | `test/credentials-test.mjs`（含 node_modules 内 `private-key.pem`、`server.key`、`client.p12` 排除与 `public.pem`/`ca-cert.pem` 保留）、`test/v077-backup-integrity-test.mjs`（含上述真实文件路径与合成凭据正/反向断言） | 通过 |
| 2 | Packer 自身因缺少 `assets/credentials.cjs` 无法加载 | Packer 缺陷（#1 的后果） | 同上 | 同上；`test/v077-backup-integrity-test.mjs` 以 Packer 安装树为夹具断言其 `assets/credentials.cjs`、`client.js`、`index.js`、`icon.svg`、`locale/*.json` 全部收录 | 备份夹具 / 真实沙箱宿主 | 通过 |
| 3 | 正常 Mnemon 记忆 `.md` 文档被排除 | Packer 缺陷 | 文件名含 `token`/`cookie` 等关键词即整文件排除，未区分文档与凭据 | `.md` 等文档扩展名不按关键词排除；仅精确凭据文件名与配置扩展名规则命中 | `test/credentials-test.mjs`、`test/v077-backup-integrity-test.mjs` | 通过 |
| 4 | Mnemon 原生运行时未收录 | Packer 缺陷（覆盖遗漏） | 只查 `%APPDATA%/npm/node_modules/@mnemon-dev/mnemon` 全局目录，忽略 Profile 配置的 `cliPath` 与其他真实安装位置 | 扫描优先从 `layout.mnemonCliPaths`（Profile `cordis.patch.yml` 配置）收录并计算 SHA-256、校验来源；回退官方 npm 平台包；缺失写 `MNEMON_RUNTIME_NOT_CAPTURED`（附重装说明） | `test/v077-backup-integrity-test.mjs`（cliPath 路径与缺失缺口）；自然语言恢复夹具 Backup A 检查 | 通过 |
| 5 | 25,670 条 SHA-256 全通过但备份覆盖有缺口 | 机制缺陷（验收语义） | SHA-256 只覆盖已写入文件；v0.7.6 无插件运行时入口审计，`coverage` 无完整结论 | `assets/backup-scan.cjs` 增加插件运行时审计（`package.json`、`main`/`module`/`dsh.bundle.patch`/`exports` 目标含通配；顶层 `icon` 为展示元数据，不参与关键缺口判定，仅当经 `exports` 导出时检查）；缺失产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING` 并令 `manifest.coverage.complete=false`；`meta/coverage.json` 同步 `complete`/`audit`，`coverage.audit` 的排除/脱敏/opaque/writtenFiles 在写入后按最终 `credentials` 结果回填；UI 对关键缺口警示 | `test/v077-backup-integrity-test.mjs`（含 `audit` 计数与 `manifest.credentials`/`meta/coverage.json` 一致性断言）、`test/folder-backup-test.mjs`、`test/v077-scope-test.mjs` | 通过 |
| 6 | 凭据脱敏可能破坏配置结构 / 回写空密钥 | 风险（需验证） | JSON/YAML 行式脱敏后不再解析校验；合并目标配置时可能用空值覆盖有效值 | 脱敏后重新解析 JSON/YAML，失败即中止（`CREDENTIAL_REDACTION_INVALID`）；脱敏覆盖带引号键、单行流式映射、≤64 MiB 配置；>64 MiB 先流式扫描：命中则排除，未命中记 opaque；全部记录在 `meta/coverage.json`。目标已有凭据保留由恢复 Agent 按指南执行 | `test/credentials-test.mjs`、`test/v077-backup-integrity-test.mjs`；自然语言恢复场景 C（保留目标 apiKey/.credentials.yaml） | 通过 |
| 7 | 旧 v0.7.6 备份跨版本恢复到 DSH 0.3.0-rc.4 | 产品能力（原有设计） | v0.7.6 备份格式未变；缺新字段需容错；DSH 0.3 设置迁移到 `cordis.patch.yml`、`workspace.json` 以 WorkspaceId 为键 | 备份索引/文档适配 0.3 数据模型；v0.7.7 读取旧备份按旧格式容错；恢复指南说明版本差异与插件兼容判断。恢复执行由 Agent 完成 | 自然语言恢复场景 B（真实 v0.7.6 基线写出合成历史备份，独立 Agent 恢复到 0.3.0-rc.4） | 见第 4 节 |
| 8 | 跨宿主版本不兼容插件需要人工处理 | 第三方兼容 / 产品边界 | 旧插件 `engines.dsh` 不接受 0.3；个别运行时 API 被移除 | Packer 只提供 `index/plugins.json` 与版本事实；恢复指南要求 Agent 保留文件与配置但不启用、不修改第三方 `engines`、不创建豁免，并报告升级要求 | 自然语言恢复场景 A/B/C（不兼容插件未加载、文件保留） | 见第 4 节 |
| 9 | 非空目标合并安全性、SQLite 文件级合并 | 恢复 Agent 职责（原指南已提但不足） | v0.7.6 没有恢复执行；原有指南缺少结构化合并且无引擎 | 不新增恢复执行功能；重写 `docs/AGENT-RECOVERY.md` 与备份内 `01-restore.md`~`05-limits.md`：保留目标独有数据、同名不同内容不静默覆盖、SQLite/二进制不做文件级合并、`workspace.json` 按 ID 并集、`package.json`/`cordis.patch.yml` 目标优先、空密钥不覆盖目标值、恢复前 `.pre-restore` 保护 | 自然语言恢复场景 C（独立 Agent 按指南完成合并并保留目标数据/凭据/配置） | 见第 4 节 |
| 10 | 客户端设置页在 0.3.0 不出现 | Packer 兼容缺陷（开发中确认） | `exports` 缺 `./package.json`，0.3.0 `dsh-client-modules` 无法定位包清单 | 增加 `"./package.json": "./package.json"` | `test/v077-compat-test.mjs`；真实沙箱宿主页面 boot 条目（自然语言恢复后复验） | 通过 |
| 11 | 真实事故中的恢复执行本身 | 产品边界（非缺陷） | 原产品设计即由 Agent 自然语言恢复，且事故报告证明该方式有效（25,670 校验、26 会话、22 依赖、工作区合并、按用户意图保留模型配置等） | 撤销初始 v0.7.7 擅自新增的恢复 CLI/引擎/合并/回滚；恢复永久产品规范写入 `AGENTS.md`、README、恢复指南 | `test/v077-scope-test.mjs`、`test/v077-release-consistency-test.mjs`、独立审查 | 通过 |

### 独立审查发现并已修复（同版本纠偏内）

独立 Reviewer 对首个纠偏提交 `e964391` 给出 CHANGES_REQUESTED；以下问题已修复并重新回归：

1. `manifest.coverage.audit` 的 `excludedCredentialFiles`/`redactedConfigFiles`/`opaqueConfigFiles` 原先取自写入前为空的 inventory 数组，且 `meta/coverage.json` 写出早于 `writtenFiles` 赋值。已改为写入循环结束后按最终 `credentials` 回填并在 `meta/coverage.json` 写出前确定，二者完全一致；`writtenFiles` 等于 `manifest.counts.files`；测试增加数值/一致性断言。
2. `node_modules` 内的私钥/密钥库文件（`.pem`/`.key`/`.p12`/`.pfx`/`.jks`/`.keystore`，公开证书前缀除外）恢复排除，保持与文档"私钥即使位于 node_modules 下仍排除"一致；`test/credentials-test.mjs` 增加 `node_modules/pkg/private-key.pem`、`server.key`、`certs/client.p12` 排除与 `public.pem`/`ca-cert.pem`/`cert.pem` 保留断言。
3. 覆盖审计文档移除"顶层 `icon` 缺失产生关键缺口"的夸大表述：顶层 `icon` 是展示元数据，不参与关键缺口判定；仅当通过 `exports` 显式导出图标路径时检查。
4. 其他审查建议：恢复验证增加真实宿主页面客户端 boot 条目与客户端 bundle 200 的实测记录；恢复证据明确 `checksumEntries` 与 `contentBytes` 口径、记录目标不应出现源合成假密钥；恢复指南修正 DSH 0.3 不兼容插件停用措辞（行插件 `cordis.patch.yml` 设 `disabled: true`，bundle 层才从 `dsh.profile.bundles` 移除）。

### 不属于 Packer 缺陷的项
- 第三方插件运行时 API 不兼容（宿主移除导出子路径）与 `engines.dsh` 范围过窄：由插件升级解决；Packer 不修改第三方清单。
- 工作区工程源码、DSH 安装程序、缓存/日志/遥测、其他 Profile 不在备份范围（既定边界，已在 `manifest.limits` 与文档声明）。
- 旧 v0.7.6 备份中已被旧过滤器删掉的字节无法由 v0.7.7 补回（只能重装备份或重新生成）。

## 2. 已撤销的未授权功能

- 删除 `lib/restore.js`（恢复引擎/合并/事务/回滚）、`bin/restore.mjs`（恢复 CLI）、`lib/semver-lite.js`（仅被恢复兼容判断使用）、`test/restore-test.mjs`、`test/restore-host-test.mjs`。
- 清理 `package.json`（description、`files`）、`client.js` 帮助文案、locale 描述、`lib/backup-docs.js`、README/README.en、DESIGN、CHANGELOG、docs 全套与打包校验中的恢复 CLI/`--apply`/`--force`/`.packer-restore` 内容。
- `assets/backup-scan.cjs` 移除新增的 `.packer-restore` 忽略项，恢复 v0.7.6 行为。
- 纠偏前证据（旧 ASSESS、regression、semver 差分、v076 跨版本恢复记录）归档在 `evidence/v0.7.7/history/`；旧 Release/Tag/Commit/资产身份记录在 `RELEASE-IDENTITY-initial.json`。

## 3. 保留的合法修复

- DSH 0.3.0-rc.4 兼容：`engines.dsh: "0.3.0-rc.4"`、`exports./package.json`、`DSH_HOME` 规范化、`sameOrigin`（含 DNS rebinding 防护与回环别名）、`webServer` 实例替换重注册、`resolveDshVersion()`、进程检测按安装/目标范围化、`workspace.json`（WorkspaceId 键）索引适配。
- 凭据过滤根因修复 + 结构化脱敏 + 记录；Packer 自身可完整备份。
- Mnemon `cliPath` 运行时收录与缺失缺口。
- 插件运行时覆盖率审计、`coverage.complete`/`audit`、关键缺口 UI 警示。
- 历史备份格式读取兼容；原有备份 UI/冷备份助手/任务锁/读租约/中断处理不变。
- 恢复指南与永久产品规范文档（仅文档）。

## 4. 独立 Agent 自然语言恢复验证

未参与开发的独立 Agent 只读取备份文件夹、其中恢复指南与自然语言指令，在隔离 DSH 0.3.0-rc.4 沙箱（官方安装的独立副本 + 独立 `DSH_HOME`/Profile/端口）完成恢复；没有任何 Packer 恢复 CLI。随后由主 Agent 独立启动沙箱宿主复核。完整记录：`evidence/v0.7.7/nl-restore-scenarios.json`、`nl-restore-verification.json`。

| 场景 | 备份与目标 | 独立 Agent 结果 | 独立宿主复核 |
|---|---|---|---|
| A 同版本完整恢复 | v0.7.7 在合成 DSH 0.3.0-rc.4 生成 `A-DSH-Backup-v077`（104 文件，`coverage.complete=true`，`gaps=[]`）→ 全新 `targetA`（0.3.0-rc.4，`targetweb`） | 校验全部 SHA-256；恢复插件、配置、会话、工作区、memory、skills、storages；不兼容 `packer-old-plugin` 保留文件/配置但移出 bundles；`.pre-restore` 快照 | `/plugins/dsh-environment-packer/defaults` 200（0.7.7 / 0.3.0-rc.4）；`/plugins/packer-smoke` 200（marker=source-smoke、model=source-model、apiKey 为空）；`session-host1`、`session-skip2` 均列出且可读；无 `INCOMPATIBLE_OLD_PLUGIN_IMPORTED`；源合成假密钥 0 命中 |
| B 历史备份跨版本恢复 | 只读 v0.7.6 基线在合成 DSH 0.2.2-rc.5 生成 `B2-DSH-Backup-v076`（25 文件，无 `coverage.complete` 字段）→ 全新 `targetB2`（0.3.0-rc.4） | 按旧格式读取；恢复用户数据/会话/工作区登记/兼容 `plugin-good`（路由插件）；`plugin-old` 保留文件、依赖与配置但 `disabled`；说明旧备份内 `docs/03` 与实际 WorkspaceId 键的差异并按实际数据处理 | `/plugins/legacy-good` 200（label=legacy-good、apiKey 为空）；`session-v076` 列出并可读；`plugin-old` 未加载且配置仍在；工作区 `w-legacy` 正确；源合成假密钥 0 命中 |
| C 选择性恢复 + 非空目标 | 同 `A-DSH-Backup-v077` → 预置目标数据的 `targetC2`（目标会话/记忆/AGENTS.md/有效 `.credentials.yaml`/目标模型配置与 apiKey） | 仅恢复 `session-host1`（未恢复 `session-skip2`）、预设/统计/内存文档；合并同路径工作区 `sessionIds` 并保留目标标题/会话；保留目标 AGENTS.md（备份副本另存冲突记录）、目标记忆、目标凭据；保留目标 smoke 配置 marker/model/apiKey 并合并备份预设；`packer-old-plugin` 保留不启用 | `/plugins/dsh-environment-packer/defaults` 200；`/plugins/packer-smoke` 200 且 `marker=target-smoke-KEEP`、`model=target-current-model-KEEP`、`apiKey=sk-target-fake-KEEP-DO-NOT-CHANGE` 未被覆盖；会话为 `session-host1` + `session-target-only`（无 `session-skip2`）且均可读；目标文件/凭据保留；源合成假密钥 0 命中 |

补充说明：
- 场景 C 首次使用 `targetC` 夹具时，夹具中的 `.credentials.yaml` 误写成嵌套映射；DSH 0.3.0-rc.4 的 `dsh-credentials-local` 只接受 `version: 1` + `refs` 映射，因此真实宿主启动被夹具自身阻塞（与 Packer 无关）。Agent 正确原样保留了该凭据文件并临时用隔离凭据路径完成验证。随后把夹具改为合法的 DSH 0.3 凭据文档并新建 `targetC2`，由新的独立 Agent 重新完成全部恢复与验证。此为测试夹具问题，不是 Packer 缺陷。
- 宿主启动时会自行向目标 `.credentials.yaml` 追加运行时授权记录；这是 DSH 行为。目标原有凭据条目始终保留，源备份中的假密钥未出现在任何目标。
- 恢复场景验证期间，两份备份文件夹的全部 checksums 保持不变（A 104/104、B2 25/25）。

## 5. 安全边界

- 正式 `<formal-DSH_HOME>`、`<external-DSH-data-root>` 与正式 DSH 进程未被读取、写入、停止或重启；所有测试与恢复验证使用 `<repo>`、`<test-root>`、`<nl-test-root>`、`<sandbox-app-root>`（独立复制的 0.3.0-rc.4 安装）与合成数据。
- 未修改全局 Git/npm/pnpm/代理/证书配置；未执行清理任务。
