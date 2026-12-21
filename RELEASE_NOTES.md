# v0.8.0 — 面向 Agent 的环境备份可读性与恢复可靠性升级

发布日期：2026-12-21  
宿主：DSH 0.3.0-rc.4（Windows x64）  
备份格式：`dsh-environment-backup/1`（与 v0.7.6 / v0.7.7 兼容）  
发行资产：`dsh-environment-packer-0.8.0.tgz`，**269,843 字节**，SHA-256 `3dd002418b5c2fe54d4aae3c6b0811447138d7f8b1330c4b25a5d5544f5a3a42`；同页 `SHA256SUMS.txt` 与之匹配。

> **产品边界不变：Packer 只负责备份；理解、恢复、迁移、部署和验证由目标环境中的 Agent 按用户的自然语言指令完成。**
> v0.8.0 没有新增恢复 CLI、恢复引擎、数据合并或回滚执行系统，也没有一键恢复按钮。备份文件夹仍是 `dsh-environment-backup/1` 结构化文件夹，原始数据、界面布局、冷备份助手与既有操作方式保持不变。

> **发行资产哈希说明（透明记录）**
> 最终审查通过的候选安装包为 265,401 字节、SHA-256 `dda2ae1e100467f371ad99401d84f53e0ae6a5e51eb8191be2d505c85446a7d1`。正式发行前，按发行要求对包内的 `README.md`、`README.en.md` 与 `docs/` 发行文档进行了版本号、下载地址、兼容性与已知限制的适配，导致安装包内 9 个文档文件变化并重新打包；**源代码、测试、依赖与 `package.json` 未变**，新旧包逐文件比对仅这 9 个文档不同。正式发行资产为 **269,843 字节**、SHA-256 `3dd002418b5c2fe54d4aae3c6b0811447138d7f8b1330c4b25a5d5544f5a3a42`，包内仍为 69 个普通文件、7 个目录。旧候选保留用于审计追溯，不再用于安装。

---

## 1. 版本目标与核心价值

v0.7.7 已经提供了可靠的备份“底座”：结构化文件夹、原始格式保留、逐文件 SHA-256、覆盖缺口审计、精确凭据排除与恢复指南。第一阶段独立研究发现，强 Agent 能理解 v0.7.7 备份，但需要跨多份通用文档与原始文件自行拼出插件兼容性、会话标题与归属、归档/固定状态、关联文件范围与恢复后验证项，读取路径长、工具调用多，并且容易在 semver 预发布规则等细节上出错。

v0.8.0 的目标是**只升级 Agent 导航层与备份事实的准确性**：

- 让备份自带一份**数据专用的一页入口**，Agent 读完即可定向；
- 把 **插件兼容性、源启用状态、会话标题/归属/归档固定、关联范围、恢复验证断言**直接写入结构化索引，减少在原始文件之间跳转；
- 把**凭据保护与路径安全**的边界收紧到最终审查要求；
- 保持**向后兼容**：不改变 `data/`、既有字段含义、备份 UI、冷备份流程与产品边界。

核心价值是让恢复 Agent 拿到更准确、更完整、更易定位的事实，并把“哪些插件不应默认启用”“恢复后要验证什么”写成显式契约；**它不替用户做决定，也不执行恢复。**

## 2. 数据专用 README 与 Agent 导航层

- **数据专用根入口 `README.md`**：由扫描结果生成，一页给出源 DSH 版本、计数口径、缺口分级、声明插件兼容性与源状态表、工作区/会话异常提示、下一步阅读顺序与恢复验证要点；保持 6000 字符以内，插件或工作区过多时自动收敛为摘要并指向 `index/`。
- **增强索引**：
  - `index/summary.json`：域摘要与关键事实；
  - `index/plugins.json`：声明依赖、安装版本、engines/peer、兼容性判定、源启用状态、运行时缺口、本地安装包与未声明 patch 条目；
  - `index/workspaces.json`：工作区登记、根目录、键类型、归档/固定 ID 与源路径存在性；
  - `index/sessions.json`：每会话一行，含路径、`projectKey`、`cwd`、标题与来源、归属工作区、归档/固定、事件数与更新时间；
  - `index/relationships.json`（新增）：关联范围；
  - `index/verification.json`（新增）：恢复后验证断言。
- **计数口径统一**：`manifest.counts` 新增 `checksumEntries`（`files + 1`，含 `manifest.json`）与 `totalFiles`（`files + 2`）及说明；新增 `gapsSummary`、`entryPoints.verification` / `entryPoints.relationships` 与 `agentInterface`。
- 既有 `docs/01-restore.md`–`05-limits.md` 与原始文件保持不变；新增字段均为附加信息，旧字段未删除、未改义。

## 3. 插件兼容性、源启用状态与运行时缺口

- **声明级兼容性**：每个插件新增 `enginesDsh`、`enginesNode`、`dshPeers`、`declaredDshCompatibility` 与 `compatibility`（`testedAgainst` / `verdict` / `evidence` / `checks`），并新增 `compatibilitySummary`。范围求值使用内置的 vendored node-semver 7.8.5（MIT，`vendor/semver.mjs` 与 `vendor/semver.LICENSE`），规则与 DSH 0.3 宿主一致：
  - `includePrerelease: true`；
  - 存在 `engines.dsh` 时由其单独决定，DSH peer 仅作声明参考；
  - `workspace:^` / `workspace:~` / `workspace:*` 视为运行时版本；
  - 空范围或非法范围按不满足处理。
- **源启用状态显式化**：新增 `inSourceBundles`（包是否出现在源 `dsh.profile.bundles`，列表不可读时为 `null`）与 `sourceActivation`（`enabled` / `disabled` / `not-bundled` / `unknown`）；`compatibilitySummary` 增加 `enabledInSource` / `notInBundles` / `bundlesKnown`。预设内嵌条目不再被误报为全局 disabled。
- **运行时缺口与悬空引用**：`runtimeGap` 记录声明插件的运行时文件缺失；`unresolvedPatchEntries` 披露配置引用了但未安装的插件（例如真实环境中的 `dsh-mnemon`）；`bundleEntryIds` / `configEntryIds` / `localTgz` 给出入口与本地包位置。
- **不默认启用源未启用插件**：恢复指南与备份内 README 明确，`not-bundled`（已安装但不在 `dsh.profile.bundles`）或源 `disabled` 的插件只保留文件/配置，不得默认加入 bundles 或启用，除非用户明确要求并确认兼容。真实环境修复还包括：包已声明但未发布的通配导出（如 `./src/*`）不再误报关键缺口；Packer 自身“已安装未启用”状态如实呈现。
- 兼容性结论只描述**源 DSH 版本上的声明级事实**，不是运行时 API 兼容保证，也不代表目标 DSH 版本兼容；目标版本需按 `enginesDsh` / `dshPeers` 重新判断，`enginesNode` 需在目标侧核对，并在启动宿主后验证运行时 API。

## 4. 会话标题、工作区、归档与固定状态

- **会话标题**：`index/sessions.json` 新增 `title` / `titleSource`，只取 DSH 保存的标题（`session_projcache` v7 的 `record.rows.title.val`，或旧版顶层 `title` → header → `none`）；**不再使用首条用户消息生成标题**，避免把私人正文带入导航层。
- **归属与状态**：新增 `workspaceId` / `workspaceTitle`、`archived` / `pinned`、`eventCount`、`updatedAt`；原有 `projectKey` / `expectedProjectKey` / `projectKeyMatchesCwd` 语义不变。
- **Windows 大小写路径**：仅大小写不同的 `projectKey` 记为匹配并标记 `projectKeyCaseOnlyDifference`，不再产生虚假“会话丢失”告警。
- **工作区索引**：修正 v0.7.7 “key 是规范化路径”的过时说明；新增 `keyKind`（`workspace-id` / `path`），UUID 键的 `pathMatchesKey` / `pathDiffersFromKey` 为 `null`（不适用），不再误报路径异常；新增完整 `archivedSessionIds` / `pinnedSessionIds` 数组与 `pathExistsAtSource`。
- **路径安全**：`readProjcache` 校验会话 ID 为单一路径段，阻止越界读取。

## 5. `relationships.json` 与选择性恢复范围

- 新增 `index/relationships.json`，汇总：
  - 会话 ↔ 工作区；
  - 会话关联文件（projcache、attachments、rewind-snapshots）；
  - 工作区 config/data 文件；
  - 插件 ↔ storages / config / Home 数据（词元启发式匹配）；
  - 本地 tgz。
- 大目录以 `*Count` / `*Dir` / `relatedDirs` 汇总，并保留最多 12 个文件样本；计数与目录为全量，样本不是完整列表。
- `scopeHints` 与恢复指南明确：关联文件是**可选范围提示**，不是完整性声明，也不表示自动恢复；是否恢复由用户决定。v0.8.0 让选择性恢复范围“可见”，但不替用户选择。

## 6. `verification.json` 与恢复验证契约

- 新增 `index/verification.json`，给出机器可读的恢复后验证断言：
  - 备份校验与恢复文件完整性（`checksums`、恢复文件比对）；
  - 会话可解码、事件数与工作区登记；
  - 插件状态（`plugins-active` 每项带 `sourceState` 与 `expected`）；
  - 运行时缺失提示、目标凭据与目标独有数据保护。
- `expected` 按源状态与兼容性推导：`disabled` → `disabled`；不兼容 → `absent-or-disabled`；`not-bundled` → `installed-not-enabled`；缺运行时 → `runtime-missing`；`unknown` → `verify-on-target`；其余兼容且源启用 → `load`。新增独立检查 `not-bundled-not-enabled`。
- 目标侧同名冲突候选 `targetChecks` 与 `scopeHints` 帮助 Agent 在动手前集中询问用户。
- **Packer 只提供断言，不执行恢复或验证。** 这些断言描述“恢复后应核对什么”，`expected` 不是启用命令；`checksums.sha256` 全部通过只证明已写入字节与生成时一致，不等于恢复成功，也不等于所有环境数据已收录。

## 7. 凭据保护、路径安全及其他可靠性修复

### 凭据保护（最终规则）

- **副本同等处理**：`.bak`、`.bak-<时间>`、`.bak.<后缀>` 副本与原名同等识别；`.credentials.yaml.bak` 等整文件排除，`cordis.patch.yml.bak` 按 YAML 脱敏并再次解析校验。
- **字段名按路径段匹配**：`auth/token`、`env/OPENAI_API_KEY`、`providers/openai/apiKey`、`apiKey\win` 等按段匹配并清空；移除 `@` / `/` / `\` 的宽泛豁免。
- **scoped 包名键上下文判定**：`@scope/name` 形式的包名键不再按“值像不像凭据”豁免；只有确认的 lockfile（`pnpm-lock.yaml`、`pnpm-lock.yml`、`package-lock.json`、`npm-shrinkwrap.json`，含 `.bak` 副本）或 `package.json` 的依赖声明子树中，且值为合法依赖版本/说明符（或嵌套依赖映射）时才保留。普通配置中的 `@evil/token` 无论值为短口令、带注释标量还是多行块标量都会清空；lockfile 中的非说明符标量/块标量同样清空。`@types/node` 等普通包名不再被误脱敏。
- **流式大配置一致**：>64 MiB 的配置不做改写；流式扫描修正 YAML 换行 key 漏匹配，并与普通脱敏使用同一 lockfile/`package.json` 依赖上下文规则；命中则整文件排除（`large-config-with-secret`），否则原样复制并记 `opaque`（`large-config-not-redacted`）。
- 真实凭据存储即使位于 `node_modules` 下仍排除；`node_modules` 程序文件与 Markdown 记忆文档不会因文件名关键词被误删。整备份模拟密钥零命中扫描已纳入回归。
- 边界：这不是通用密钥扫描器，不扫描会话正文、附件或二进制；依赖声明/lockfile 结构中的包名键按依赖语义信任，若有人故意把凭据伪装成合法依赖版本说明符放在这些结构中，不会被识别。

### 路径与元数据安全

- **插件 bundle patch 路径边界**：`dsh.bundle.patch` 按不可信插件元数据处理，只读取插件包目录内的普通 `.yml` / `.yaml` 文件（≤4 MiB、非符号链接、`realpath` 仍位于包目录内）；`..` 穿越、绝对路径、盘符路径、包外路径、非 YAML 与超大文件一律忽略。
- 依赖包名按 npm 包名格式校验，非法名称使备份失败（`DECLARED_DEPENDENCY_NAME_INVALID`），防止 `node_modules/<name>` 路径穿越。
- 索引生成的其余读取入口复核（`readProjcache` 单路径段，其余使用固定路径）。

### 其他可靠性修复

- **提交阶段错误归类与重试**：仅当目标目录确实存在时才报 `TARGET_EXISTS`；Windows 上瞬时 `EPERM`/`EACCES`/`EBUSY`/`ENOTEMPTY` 重命名失败重试 5 次（250–1000ms 退避），仍失败以 `TARGET_COMMIT_FAILED` 失败，不再误报为目标已存在。
- 修复 TGZ 打包 mtime 使用毫秒而非 Unix 秒的问题（解包不再显示 2860 年 / tar 警告）。
- 带 BOM 的 JSON 配置可正常解析；本地 npm-pack 归档的 `package/` 目录项不再被误报为 tar 路径穿越；`configFiles` 不再把本地 `.tgz` 当配置文件；README 表格保留 semver `>=`/`<` 实体。

## 8. 研究成果、真实环境验证与回归测试

### 第一阶段独立研究

- 在 8 次完整试验中，强 Agent 对 v0.7.7 备份的 12 个关键问题均答对（12/12），两次隔离恢复通过 29/29 项检查，说明备份“底座”没有结构性缺陷。
- 瓶颈在导航层：索引缺少插件兼容性、会话标题/归属、归档/固定等任务事实，Agent 需要多跳读取原始文件；不同入口方案的实验显示结构化事实能减少读取与工具调用，但方差较大。v0.8.0 据此选择“数据专用入口 + 增强索引 + 关系/验证契约”，而非重写备份格式。

### 隔离对照实验（单模型、合成夹具，注意方差）

- Phase II 隔离实验中，强 Agent 两版本准确率均为 12/12；v0.8.0 的估算读取字节约为 v0.7.7 的 27%–36%（−64% 至 −73%），弱 Agent 关键事实覆盖约由 8/12 提升到 11/12；隔离环境中的独立 Agent 自然语言恢复验证通过 30/30 项检查。
- Phase III 使用 20 个真实插件（脱敏夹具）对照：v0.7.7 两次均把 `dsh-chat-import` 误判为不兼容（默认 semver 预发布规则与 DSH 宿主不一致），得分 10/12；v0.8.0 两次均 12/12，工具调用 19/29 次 vs 35/47 次。真实环境中导航层由 67.8KB 增至 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%——以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径；现有研究**不保证所有 Agent 或恢复任务均获得性能提升**。
- 以上为单模型、合成夹具/脱敏夹具上的实验观察，工具调用与耗时存在明显方差，不构成对所有 Agent 或真实恢复耗时的保证。

### Phase III 真实宿主与真实环境测试（对象为 Phase III 候选，不是最终候选）

- **真实宿主**：在 DSH 0.3.0-rc.4 真实 Desktop 中临时安装 Phase III 候选（255,026 字节，SHA-256 `90cd4997469940849deb29a772337f8ddd89d79a006c3a8cd9dc3c50083f3e09`）并加入 bundles：`/plugins/dsh-environment-packer/defaults` 返回 `version: "0.8.0"`、`dshVersion: "0.3.0-rc.4"`，页面显示“环境备份 v0.8.0 / 运行中”，启动日志无报错。
- **真实多插件备份**：真实环境含 20 个声明插件、25 个会话。生成 25,170 文件 / 732,021,073 字节备份，25,171 行校验全部通过，`coverage.complete=true`，20 个插件安装文件 0 缺失；1 个非关键缺口（工作区 `.dsh-memory` / `.dsh-meow` / `.dsh-restore-*` 兄弟目录未捕获，已披露）；凭据 2 文件排除、2 文件脱敏、0 opaque，真实密钥值扫描 0 命中。
- **环境还原**：测试后恢复 Packer 0.7.6 及原 Profile 配置/锁文件，文件哈希与基线一致，其他 145 个依赖 0 差异；本机正式 DSH 环境未被本次发行任务操作。
- **最终候选未重跑真实宿主**：上述真实宿主测试使用的是 Phase III 候选；之后通过 Phase III-B 硬化与 Final Security Patch 形成的最终候选（含本次正式发行资产）**没有重新在真实宿主安装或重跑真实环境备份**，其验收来自隔离环境测试、代码审查与打包一致性检查。

### 最终候选隔离回归与发行资产验证

- Node 回归 18 项全部通过，包括 `folder-backup-test`、`credentials-test`、`session-index-test`、`ui-overview-test`、`client-bundle-test`、`cold-retention-test`、`tgz-test`、`v074-inode-precision`、`v074-ps1-encoding`、`v075-regression-manifest`、`v077-compat-test`、`v077-backup-integrity-test`、`v077-scope-test`、`v077-release-consistency-test`、`v080-compat-test`、`v080-agent-layer-test`、`v080-hardening-test` 与容量测试（62,128 文件 / 2,338,776,010 字节 ≈ 2.18 GiB / 单文件 136,314,880 字节 / 819.8s，隔离 NVMe 根）。
- PowerShell 助手 UI 回归 6 项全部通过（`cold-view`、`appearance-controls`、`cold-paint-log`、`final-layout`、`result-state`、`v070-motion`）。
- `v080-hardening-test` 对整备份目录扫描模拟密钥 0 命中；`v077-scope-test` 确认仍为只备份、无恢复 CLI/引擎残留；`v077-release-consistency-test` 确认正式 TGZ 与工作树逐文件一致。
- **未执行的验证**：冷备份助手完整人工点击链路未执行（无可靠隔离的原生对话框 Sandbox；组件、视图、任务锁与租约测试通过）；最终候选未重新在本机正式 DSH 环境安装（正式环境在本阶段禁止操作）。

## 9. 支持环境、备份格式兼容性及已知限制

### 支持环境

- Windows x64 DSH Desktop；只声明实际验证过的宿主 **DSH 0.3.0-rc.4**（`engines.dsh: "0.3.0-rc.4"`），不宣称支持未验证的宿主版本。
- 不要求 DSH 0.2.x 运行 Packer v0.8.0。

### 备份格式兼容性

- 仍为 `dsh-environment-backup/1` 结构化文件夹；`data/`、`checksums.sha256`、`manifest.json`、`meta/coverage.json` 与既有索引字段保持兼容，新增字段均为向后兼容的附加信息。
- 历史 v0.7.6 / v0.7.7 备份无需转换，仍可由恢复 Agent 直接读取；v0.8.0 备份也可被按旧字段读取的 Agent 使用。
- 不兼容 v0.7.5 及更早的 ZIP 环境备份，不提供转换器。
- 不新增恢复 CLI / 引擎 / 数据合并 / 回滚；凭据策略、覆盖审计、冷备份流程、UI 冻结布局与产品边界不变。

### 已知限制

- 在真实 20 插件环境中，导航层（数据专用 README、增强索引、关系/验证索引与文档）合计约 67.8KB → 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%：以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径；现有研究不保证所有 Agent 或恢复任务均获得性能提升。
- 插件兼容性只是声明级检查（`engines.dsh` / DSH peer 范围对照源 DSH 版本），不是运行时 API 兼容保证，也不代表目标 DSH 版本兼容；`enginesNode` 需在目标侧核对。
- `checksums.sha256` 通过只证明已写入文件的字节与生成时一致，**不等于**所有环境数据均被完整收录，也不等于恢复成功。
- `relationships.json` 是启发式关联提示（样本最多 12，计数/目录全量），不是完整性声明；关联文件是否恢复由用户决定。
- 工作区 `.dsh/` 数据会收录；工作区根目录下 `.dsh/` 之外的 `.dsh*` 兄弟目录不会自动收录，只以非关键缺口披露。
- 凭据保护只覆盖已识别的凭据文件/副本与 JSON/YAML 配置字段，不承诺任意会话正文、附件、二进制或第三方私有数据中绝不存在敏感字符串；锁文件/`package.json` 依赖结构内的包名键按依赖语义信任；>64 MiB 配置不做改写，流式扫描按保守方向判定。
- 恢复由目标 Agent 执行，必须遵守用户授权范围、保护目标环境现有数据，不得静默覆盖或默认启用源环境未启用的插件/不兼容插件。SQLite/二进制等无法安全合并的数据应保留双方原件。
- 最终候选未重新通过真实宿主安装或完整人工冷备份交互测试，详见第 8 节。

## 10. 下载、安装与升级方式

从 [v0.8.0 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.0) 下载：

| 下载 | 用途 |
| --- | --- |
| [dsh-environment-packer-0.8.0.tgz](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.0/dsh-environment-packer-0.8.0.tgz) | 插件安装包（269,843 字节） |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.0/SHA256SUMS.txt) | 校验下载文件 |

校验哈希：

```powershell
Get-FileHash .\dsh-environment-packer-0.8.0.tgz -Algorithm SHA256
# 应为 3DD002418B5C2FE54D4AAE3C6B0811447138D7F8B1330C4B25A5D5544F5A3A42
```

安装（保存工作并正常退出全部 DSH 实例，包括托盘）：

1. 通过 Desktop 的官方插件管理流程安装 TGZ；已配置 CLI 时也可以：

   ```text
   dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
   ```

2. 重启 DSH，在 **设置 → 环境备份** 确认版本为 `0.8.0`。

升级说明：

- 从 v0.7.6 或 v0.7.7 升级不需要转换或删除已有备份；升级只替换插件载荷，不修改已有备份文件夹、`.packer-cold` 任务记录、Profile 数据或其他插件配置。
- 回退：正常退出 DSH 后重新安装保留的 v0.7.7 TGZ 即可；v0.8.0 生成的备份仍可被按旧字段读取的 Agent 使用。
- 恢复方式没有变化：把备份文件夹路径交给目标环境中的 Agent，并用自然语言说明恢复需求；Packer 不提供恢复命令。
