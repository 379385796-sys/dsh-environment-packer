# DSH Environment Packer v0.7.7 · 事故分析、修复与验收对应表

日期：2026-12-20 · 基线：GitHub `379385796-sys/dsh-environment-packer` `v0.7.6`（`0133770`）

## 1. 真实恢复报告逐项闭环

| # | 真实事故现象 / 风险 | 根因（已确认） | v0.7.7 修复 | 回归测试 / 验收 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 1 | `dshmarket/lib/webdav-secret.js`、`dsh-environment-packer/assets/credentials.cjs`、`markdown-it/lib/token.mjs`、chromium-bidi/puppeteer-core/mysql2/dsh-cost-meter 程序文件被排除 | `assets/credentials.cjs:isCredentialFile` 对任意路径的文件名做关键词匹配，未区分 `node_modules` 程序代码与凭据存储 | `isCredentialFile` 对 `node_modules` 路径、代码/文档/媒体扩展名直接放行；关键词只用于配置/数据扩展名；真实凭据存储仍排除 | `test/credentials-test.mjs`（程序文件/文档保留 + 真实凭据存储排除）；`test/v077-backup-integrity-test.mjs` 断言这些文件均进入备份 | 通过 |
| 2 | 正常 Mnemon 记忆文档 `dsh-auth-cookie-guard-…md` 被排除 | 同上，`.md` 文档名含 `cookie` 命中关键词 | `.md`/`.markdown` 等文档扩展名永不按文件名关键词排除；字段级脱敏仍作用于 JSON/YAML | `test/v077-backup-integrity-test.mjs` 断言该文档进入备份且 `token` 字段被清空 | 通过 |
| 3 | Packer 自身因缺少 `assets/credentials.cjs` 无法加载 | 同 #1；且旧备份只校验“已写入文件字节”，无法发现应收录的运行时文件缺失 | 凭据过滤修复 + 插件运行时覆盖审计：检查声明插件的 `package.json`/入口/`exports`/`dsh.bundle.patch`，缺失记 `PLUGIN_RUNTIME_FILE_MISSING` 关键缺口并令 `coverage.complete=false` | `test/v077-backup-integrity-test.mjs`（Packer 资产保留、损坏入口缺口）；`test/restore-host-test.mjs` 真实宿主安装/备份/恢复 Packer 0.7.7 并通过 `defaults` 与客户端 boot 条目验证 | 通过 |
| 4 | 22 个插件依赖物化但部分运行时文件缺失 | 凭据误排除 + 缺少入口完整性检查 | 同 #1/#3；备份 `coverage.audit` 记录捕获/排除/跳过/插件数；恢复保留不兼容插件文件并在报告列出 | 同 #3；宿主测试旧插件文件保留但未启用 | 通过 |
| 5 | 5 个配置字段清空，但需要确认脱敏不破坏结构、不覆盖目标有效值 | 行式 YAML 脱敏未验证解析结果；恢复无合并逻辑 | 脱敏后 YAML/JSON 重新解析校验，失败即中止（`CREDENTIAL_REDACTION_INVALID`）；恢复时目标优先，备份空密钥字段不覆盖目标已有密钥 | `test/folder-backup-test.mjs`、`test/credentials-test.mjs`、`test/restore-test.mjs`（`apiKey: target-real-key` 保留） | 通过 |
| 6 | 备份未收录 Mnemon 原生运行时（`data/packages/native-mnemon/mnemon.exe`） | 扫描只查 `%APPDATA%/npm` 全局安装，忽略 Profile 配置的 `cliPath`（实际外部数据根运行时） | 优先收录配置 `cliPath` 指向的 `mnemon.exe`（`source: configured-cli-path`），回退官方 npm 平台包；找不到时输出带重装说明的 `MNEMON_RUNTIME_NOT_CAPTURED` 与 `MNEMON_RUNTIME_SOURCE_MISSING` | `test/v077-backup-integrity-test.mjs`：有配置时收录并校验工具索引；无配置/路径缺失时明确缺口 | 通过 |
| 7 | 9 个旧插件在 0.3.0-rc.4 被拒绝或导入失败，用户手动停用 | 跨宿主大版本，旧插件 `engines.dsh`/DSH peer 不满足；另有第三方 API 移除（`dsh-better-sidebar` 引用 `@deepseek-ai/dsh-session/surface`） | 恢复按官方 0.3.0 规则预检 `engines.dsh`/DSH peer；不兼容插件不加入 `dsh.profile.bundles`，文件/依赖/补丁条目保留在 `disabled-plugins.*`，报告升级要求；不修改第三方 engines、不创建豁免 | `test/restore-test.mjs`（engines 旧范围与 peer 旧范围插件被禁用且文件/配置保留）；`test/restore-host-test.mjs`（旧插件含会抛错的 `index.js`，宿主启动未导入、`dump-config` 不含该行） | 通过 |
| 8 | 第三方插件自身 API 不兼容（`dsh-better-sidebar` 引用已移除导出） | 第三方插件缺陷，不在 Packer 范围内 | 不修复、不绕过宿主检查；文档明确边界；恢复不会因这类插件阻断整个环境（由宿主跳过/报错） | 文档 `docs/COMPATIBILITY.md`；宿主测试验证不兼容插件不阻断启动 | 边界确认 |
| 9 | 非空目标环境的数据合并安全性未证明；SQLite 等结构化数据 | v0.7.6 只有手工 Agent 恢复流程，无受控合并实现 | 新恢复引擎：缺失复制、相同跳过、不同文件保留目标原件 + 备份副本到 `conflicts/`；`.db/.sqlite` 等不做文件级合并；`workspace.json`/`package.json`/`cordis.patch.yml` 结构化合并（目标优先） | `test/restore-test.mjs` 场景 3/8：目标独有文件、SQLite 冲突、插件包版本冲突、同名文件冲突副本、目标密钥保留、工作区/归档并集 | 通过 |
| 10 | 会话、工作区、归档登记正确恢复；工作区路径变化 | `workspace.json` 在 DSH 0.3 以 WorkspaceId 为键（记录内 `path`）；v0.7.6 索引与旧文档误把键当路径 | 索引/文档适配 WorkspaceId；恢复按 ID/路径合并 `workspace` 行、`sessionIds`、`workspaceIds`、`archivedSessionIds`、`pinnedSessionIds`、`defaultWorkspaceId`；`--workspace-map` 同步改写会话 header `cwd`、`working-directory/change`、projectKey 目录以及 Profile 补丁中的映射路径 | `test/session-index-test.mjs`；`test/restore-test.mjs` 场景 3/4（目标/备份工作区合并、归档并集、路径映射会话重写、旧正文路径不改写）；`test/restore-host-test.mjs` 宿主 `listSessions`/`readSession` 实际列出并打开恢复会话 | 通过 |
| 11 | 模型配置、自定义预设按恢复策略处理 | 旧流程无统一策略 | `package.json`/`cordis.patch.yml` 目标值优先、备份独有字段补齐；目标已有模型/预设配置不被覆盖；空密钥不覆盖目标密钥；冲突逐项报告 | `test/restore-test.mjs` 场景 3（`model: target-model`、`apiKey: target-real-key` 保留，`apiBase` 补齐） | 通过 |
| 12 | 恢复失败/中断进一步破坏目标；恢复前保护/回滚 | 旧流程依赖一次性脚本，无事务日志与通用回滚 | 写入前逐文件快照到 `snapshot/`；写前追加 `ops.ndjson`；失败逆序恢复快照、删除新建文件/空目录并清理临时文件；崩溃后下次运行或 `--recover` 自动回滚；独占占用/类型冲突安全失败 | `test/restore-test.mjs` 场景 6（注入失败后目标字节一致）、7（进程强杀后自动回滚再恢复）、9（独占锁 `TARGET_FILE_LOCKED`、目录类型冲突）、10（磁盘空间不足预检 `TARGET_VOLUME_FULL`）、11（重解析点 `REPARSE_REFUSED`、目标位于备份内、恶意备份路径）、12（不写入目标 junction 包目录）、13（回滚失败阻断新恢复、`--recover` 失败非 0、修复后重试成功）；文档 `docs/BACKUP-FORMAT.md` | 通过 |
| 13 | 备份文件损坏/缺失 | 校验覆盖与恢复入口未衔接 | 恢复前重新校验全部 checksums、缺失/多余文件与清单计数；任何不一致在触碰目标前失败 | `test/restore-test.mjs` 场景 5（篡改/删除均拒绝，目标不变） | 通过 |
| 14 | Packer 自动恢复链路未验证；目标已有自动化风险 | v0.7.6 没有恢复程序 | 新增 `bin/restore.mjs`（默认只读预演、`--apply` 写入、`--json`、`--recover`、`--workspace-map`、`--include-inbox`），目标静默检查（`TARGET_DSH_RUNNING`）；报告 `restore-report.json`；文档与设置页帮助说明 | `test/restore-host-test.mjs`：安装 TGZ → 备份 → 预演 → `--apply` → 真实沙箱宿主启动 → 路由/客户端/插件/会话验证；`bin/restore.mjs` 用法与退出码 | 通过 |
| 15 | 正式 DSH 环境误操作风险 | 进程检测把所有 `DeepSeek Harness.exe` 当写入者，隔离测试与正式 DSH 冲突 | 进程检测按目标安装 exe/引用目标根/默认 home 判定；同安装仍保守阻塞；不同安装且无关的正式 DSH 不阻塞；测试全程使用复制的 0.3.0-rc.4 安装、独立 `DSH_HOME`/Profile/端口/用户目录 | `test/restore-host-test.mjs` 在正式 DSH 运行期间执行，并断言无关 DSH PID 不在 `writers`；开发过程未向正式 `DSH_HOME` 写入或停止正式进程 | 通过 |
| 16 | 客户端设置页在 0.3.0 不出现（开发中确认的兼容缺陷） | `exports` 缺 `./package.json`，0.3.0 `dsh-client-modules` 无法定位包清单 | 增加 `"./package.json": "./package.json"` | `test/v077-compat-test.mjs`（Node 解析）；`test/restore-host-test.mjs`（真实宿主页面 boot 条目包含 `dsh-environment-packer` 且客户端 JS 资源 200） | 通过 |
| 17 | `DSH_HOME` 空白/`~`、`sameOrigin` 别名、`webServer` 替换、非 Desktop 版本读取 | 旧实现与 0.3.0 官方语义不一致 | 按官方语义修复；见 `CHANGELOG 0.7.7` / `docs/RELEASE-0.7.7.md` | `test/v077-compat-test.mjs` 5 组断言；宿主测试 `defaults.dshVersion=0.3.0-rc.4` | 通过 |

## 1b. 独立审查问题闭环（v0.7.7 发布前）

独立 Reviewer（两份审查：`.research/REVIEW-v077.md`、`REVIEW-v077-second.md`，均已处理）发现并在发布前修复：

- **发行产物与源码一致**：新增 `test/v077-release-consistency-test.mjs`，对 `dist/dsh-environment-packer-0.7.7.tgz` 逐文件与工作树哈希比对并核对 `SHA256SUMS.txt`；源码冻结后重建 TGZ 并重跑全部测试与宿主测试。
- **同源校验 DNS rebinding**：`sameOrigin` 以 `getOrigin()` 为信任锚，仅允许绑定 host 或同端口回环别名（`localhost`/`127.*`/`[::1]`），拒绝 `Origin` 与 `Host` 同为 `evil.example` 的 rebinding 请求；补充负例。
- **回滚失败不再被忽略**：`recoverInterruptedRuns` 重试 `rollback-failed` 事务；回滚未完成时新恢复以 `RESTORE_RECOVERY_INCOMPLETE` 拒绝写入；`--recover` 失败返回非 0，解除占用/权限后可重试成功。
- **凭据边界加固**：可解析配置脱敏上限 4 MiB→64 MiB（5 MiB JSON 实测脱敏）；>64 MiB 流式扫描敏感赋值，命中排除并记录，未命中 opaque 记录；支持带引号键与单行流式映射；修正扩展名白名单正则空分支；`node_modules` 下精确凭据存储（`.env`/私钥/`.credentials.*`/`auth.json`/`secrets.json` 等）仍排除。
- **容量预检计入快照与冲突副本**；`.packer-restore` 运行目录私有 ACL；目标恢复文件为链接包目录时不写入。
- **CLI 可用性**：`--backup` 相对路径可用；`--apply`/`--recover` 需要 `--app-root` 或 `--runtime`（或显式 `--force`）并解析正确的源 Profile 名；文本摘要显示警告、跳过项、未恢复外部根/原生工具与外部写入路径，不再无条件打印“恢复完成并已逐文件校验”。
- **SemVer 语义**：与 DSH 0.3 内置 semver 7.8.6（includePrerelease）差分 351 组检查 0 不一致（含部分版本、连字符范围、通配、空备选）；并校正 `^1.2`/`0.3 - 0.4`/`1 - 1` 等边界。
- **文档与脱敏**：更新大配置/严格校验/警告语义；文档与 evidence 中本机私有路径与用户名已脱敏。

## 2. 已确认缺陷 vs 产品边界

- **已确认并修复**：#1–#7、#9–#17。
- **第三方兼容问题**：#8（`dsh-better-sidebar` 等运行时 API 变化）；由插件升级解决，Packer 不修改第三方引擎/不绕过宿主检查。
- **产品既定边界**：API Key 不进入备份，目标需重新填写；工作区工程源码不收录；旧 ZIP 不兼容；无法安全合并的冲突不自动猜测；`data/inbox` 默认不恢复；`engines`/peer 预检不能替代运行时 API 兼容性验证。
- **尚待验证风险**：超大真实环境（数十万文件）恢复耗时与空间、网络盘/重解析点目标、跨其他 DSH 版本组合、第三方私有数据库业务可读性、跨平台。详见 `docs/COMPATIBILITY.md`。

## 3. 安全与隔离记录

- 正式 DSH 环境（用户目录下 `.dsh`、外部数据根与正式 DSH 进程）未被修改、停止或重启；开发/测试/备份/恢复均在 `<repo>`、`<test-root>`、`<sandbox-app-root>` 等独立目录与隔离 `DSH_HOME`/Profile/端口中进行。
- 测试使用的 0.3.0-rc.4 安装来自官方安装目录的只读复制（`<sandbox-app-root>`），不含或复制任何正式用户数据。
- 备份/恢复测试全部使用合成数据与假凭据（`sk-test-...-FAKE`）。
