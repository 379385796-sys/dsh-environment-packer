# v0.8.0 — Agent 可读性升级（数据专用入口、索引补全、关系与验证契约）

> 本版本是 v0.7.7 的向后兼容增量升级：仍是 `dsh-environment-backup/1` 结构化文件夹，Packer 只负责备份，恢复由目标 Agent 按自然语言指令完成。没有新增恢复 CLI、恢复引擎、数据合并或回滚执行系统。

## 目标

第一阶段独立研究观察到：v0.7.7 的备份完整性、凭据保护与校验可靠，但 Agent 需要跨多份通用文档与原始文件自行拼出插件兼容性、会话标题/归属、归档/固定状态与恢复后验证项。v0.8.0 聚焦 Agent 导航层与备份事实准确性，不改原始数据格式、不改变“只备份”的产品边界。

## 主要变化

- **数据专用根入口 `README.md`**：由扫描结果生成，一页给出源 DSH 版本、计数口径、缺口分级、插件兼容性表、工作区/会话异常、下一步阅读顺序与恢复验证要点；保持 <6000 字符，插件/工作区过多时自动收敛为摘要并指向索引。
- **`index/plugins.json` 补全**：每个声明插件新增 `enginesDsh`、`dshPeers`、`disabledInSourceConfig`、`configPresent`、`configKeys`、`compatibility`（`testedAgainst` / `verdict` / `evidence` / `checks`；规则与 DSH 0.3 宿主一致：npm semver 含 prerelease、`engines.dsh` 优先、`workspace:^/~/*` 视为运行时、空/非法范围按不满足；明确声明级范围）、`enginesNode`、`declaredDshCompatibility`、`bundleEntryIds`、`configEntryIds`、`inSourceBundles`、`sourceActivation`、`runtimeGap`、`unresolvedPatchEntries`、`localTgz`；新增 `testedAgainst` 与 `compatibilitySummary`。`configFiles` 不再把本地 `.tgz` 当配置文件。
- **`index/workspaces.json` 修正与补全**：修正 v0.7.7 “key 是规范化路径”的过时说明；新增 `keyKind`（`workspace-id` / `path`），UUID 键的 `pathMatchesKey`/`pathDiffersFromKey` 为 `null`（不适用），不再产生虚假路径异常；新增完整 `archivedSessionIds` / `pinnedSessionIds` 数组与 `pathExistsAtSource`。
- **`index/sessions.json` 补全**：新增 `title` / `titleSource`（projcache v7 或旧版顶层 title → header → `none`；只取 DSH 保存的标题，不使用首条用户消息生成标题）、`workspaceId` / `workspaceTitle`、`archived` / `pinned`、`eventCount`、`updatedAt`；原有 `projectKey` / `expectedProjectKey` / `projectKeyMatchesCwd` 字段语义不变，仅大小写不同的 Windows 路径记为匹配并标记 `projectKeyCaseOnlyDifference`。
- **新增 `index/relationships.json`**：会话↔工作区、会话关联文件（projcache / attachments / rewind-snapshots）、工作区 config/data 文件、插件↔storages/config、本地 tgz；大目录以 `*Count`/`*Dir`/`relatedDirs` 汇总并保留最多 12 个样本。用于明确选择性恢复范围，不表示自动恢复。
- **新增 `index/verification.json`**：机器可读的恢复后验证断言（checksums、恢复文件、会话解码与事件数、工作区登记、插件加载/禁用/缺运行时、目标凭据与独有数据保护）、目标侧同名冲突候选 `targetChecks` 与 `scopeHints`。Packer 不执行验证，只提供断言。
- **计数口径统一**：`manifest.counts` 新增 `checksumEntries`（`files + 1`，含 manifest.json）与 `totalFiles`（`files + 2`）及 `note`；`manifest.gapsSummary` 汇总关键/非关键缺口；`manifest.entryPoints` / `agentInterface` 指向新索引。
- **修复本地包审计误报**：`lib/local-package.js` 正确处理 npm-pack 归档的 `package/` 目录条目，不再把正常本地 tgz 标为 `tar-entry-path-unsafe` / `tar-entry-outside-package`；真实路径穿越、绝对路径、包外条目仍被拒绝。
- **新增 `lib/compat.js` + `vendor/semver.mjs`**：范围求值使用 vendored node-semver 7.8.5（MIT，`vendor/semver.LICENSE`）并启用 `includePrerelease`，只用于备份时计算声明级兼容性事实。
- **真实环境加固（Phase III）**：`index/relationships.json` 大目录以计数/目录+样本汇总；`unresolvedPatchEntries` 披露配置引用但未安装的插件（如 `dsh-mnemon`）；`.bak-*` 配置副本参与脱敏/排除；未发布的通配导出不再误报关键缺口；`readProjcache` 路径段校验；带 BOM 的 JSON 配置可解析；工作区 `.dsh/` 数据收录且 `.dsh*` 兄弟目录以非关键缺口披露。
- **发布前硬化（Phase III-B 与最终安全收尾）**：
  - **插件 bundle patch 路径边界**：`dsh.bundle.patch` 属于不可信插件元数据，只读取插件包目录内的普通 `.yml/.yaml` 文件（≤4 MiB）；`..` 穿越、绝对路径、包外路径、符号链接一律忽略，绝不读取插件目录之外的文件。依赖包名按 npm 包名格式校验，非法名称使备份失败（`DECLARED_DEPENDENCY_NAME_INVALID`）。
  - **凭据副本与字段匹配（最终规则）**：普通 `.bak` 与 `.bak-<时间>`/`.bak.<后缀>` 副本同等处理（`.credentials.yaml.bak` 整文件排除，`cordis.patch.yml.bak` 按 YAML 脱敏并校验结构）；移除按 `@`/`/`/`\` 的宽泛豁免，路径式字段名（`auth/token`、`env/OPENAI_API_KEY`、`providers/openai/apiKey`）按段匹配；`@scope/name` 形式的 npm 包名键的豁免不再取决于值外观，而是只在确认的 lockfile（`pnpm-lock.yaml`、`package-lock.json` 等，含 `.bak`）或 `package.json` 依赖声明中、且标量值为依赖版本/说明符（或嵌套依赖映射）时保留；通用配置中 `@evil/token` 的短口令、带注释标量、多行块标量都会清空。流式大配置扫描与普通脱敏使用同一上下文规则，并修复 YAML 换行 key 漏匹配。
  - **插件启用状态显式化**：`index/plugins.json` 新增 `inSourceBundles` 与 `sourceActivation`（`enabled` / `disabled` / `not-bundled` / `unknown`），`compatibilitySummary` 新增 `enabledInSource` / `notInBundles` / `bundlesKnown`；`index/verification.json` 的 `plugins-active` 增加 `sourceState`，已安装但不在 `dsh.profile.bundles` 的插件期望值为 `installed-not-enabled` 并新增 `not-bundled-not-enabled` 检查；README/恢复指南明确不得默认启用源环境未启用的插件。
  - **README 表格准确性**：semver 证据中的 `>=`/`<` 以 Markdown 实体保留，不再被清洗成失真字符串；插件表“源状态”列区分启用（在 bundles）、源配置 disabled、已安装未启用（不在 bundles）。
  - **提交错误归类与重试**：仅当目标目录确实存在时才报 `TARGET_EXISTS`；Windows 上瞬时 `EPERM/EACCES/EBUSY/ENOTEMPTY` 重命名失败重试 5 次（250–1000ms 退避），仍失败以 `TARGET_COMMIT_FAILED` 失败，不再误报为目标已存在。
  - **测试**：新增 `v080-hardening-test` 覆盖上述问题、非法包名与缺失 bundles 回退；`credentials-test` 覆盖 scoped 包名键、`.bak` 副本、lockfile/package.json 依赖上下文与流式扫描一致性；`v077-release-consistency-test`、`v075-regression-manifest` 同步更新。

## 已知限制与发布说明（务必阅读）

- 本版本改善了备份信息质量、字段准确性与 Agent 理解效率。在真实 20 插件环境中，导航层（README + 索引 + 文档）合计约 67.8KB → 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%：以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径；现有研究**不保证所有 Agent 或恢复任务均获得性能提升**。
- `checksums.sha256` 全部通过只证明已写入文件的字节与生成时一致，**不等于**所有环境数据均被完整收录（工作区工程源码、工作区 `.dsh*` 兄弟目录、运行时缓存、工作区未收录数据等见 `docs/05-limits.md`），也不等于恢复成功。
- 插件兼容性仅是**声明级**检查（`engines.dsh` / DSH peer 范围对照源 DSH 版本），不是运行时 API 兼容保证，也不代表目标 DSH 版本兼容；目标版本需按 `enginesDsh` / `dshPeers` 重新判断，`enginesNode` 需在目标侧核对，并在启动宿主后验证运行时 API。
- `index/relationships.json` 是启发式关联提示（采样上限 12，计数/目录为全量），不是完整性声明；关联文件是否恢复由用户决定，不得默认恢复。
- 工作区 `.dsh/` 数据会被收录；工作区根目录下除 `AGENTS.md`、`.dsh/`、`.agents/skills/` 之外的其他 `.dsh*` 条目不会自动收录，只以非关键缺口披露。
- 凭据保护覆盖已识别的凭据文件/副本与 JSON/YAML 配置字段，**不承诺**任意会话正文、附件、二进制或第三方私有数据中绝不存在敏感字符串；它也不是通用密钥扫描器。依赖声明/lockfile 上下文内的包名键按依赖语义信任：若有人故意把凭据伪装成合法依赖版本说明符放在这些结构中，不会被识别。超过 64 MiB 的配置不做改写，流式扫描命中则整文件排除，否则原样复制并记为 `opaque`；跨 chunk 边界的引号标量/包名键按保守方向判定。
- 恢复由目标 Agent 执行：必须遵守用户授权范围、保护目标环境现有数据，不得静默覆盖或默认启用源环境未启用的插件/不兼容插件。
- **验证边界**：Phase III 的真实 DSH 0.3.0-rc.4 宿主安装、页面/路由加载与真实 20 插件环境备份（25,170 文件 / 732,021,073 字节 / 25,171 行校验全部通过 / 20 插件安装文件 0 缺失 / 1 个非关键缺口 / 真实密钥扫描 0 命中）**使用的是 Phase III 候选安装包**（255,026 字节，SHA-256 `90cd4997469940849deb29a772337f8ddd89d79a006c3a8cd9dc3c50083f3e09`），之后该环境已还原；**最终候选未重新在真实宿主中安装或重跑真实环境备份**，其验收来自隔离环境回归与打包一致性检查。冷备份助手的完整人工点击链路未执行，只做了组件/视图/任务锁/租约测试。
- **文档更新**：备份内 `README.md`、`docs/01–05`、`index/*` 说明同步到 v0.8.0；仓库 `docs/AGENT-RECOVERY.md`、`docs/BACKUP-FORMAT.md`、`docs/COMPATIBILITY.md`、`README.md`/`README.en.md`、`CHANGELOG.md`、`DESIGN.md` 记录新字段与边界。

## 兼容性

- 格式仍为 `dsh-environment-backup/1`；`data/`、`checksums.sha256`、`manifest.json`、`meta/coverage.json` 与既有索引字段保持兼容，新增字段均为附加信息。
- 历史 v0.7.6 / v0.7.7 备份无需转换，仍可由 Agent 直接读取；v0.8.0 备份也可被按旧字段读取的 Agent 使用（旧字段未删除、未改义）。
- 仍只声明已验证宿主 `DSH 0.3.0-rc.4`；不兼容 v0.7.5 及更早 ZIP 备份。
- 不新增恢复 CLI/引擎/合并/回滚；凭据策略、覆盖审计、冷备份流程、UI 冻结布局与产品边界不变。

## 验证

- 新增 `v080-compat-test`（semver 范围与声明级兼容判定）、`v080-agent-layer-test`（真实备份生成、README/索引/关系/验证契约/本地包审计误报回归）、`v080-hardening-test`（bundle patch 路径边界、`.bak` 凭据副本与字段匹配、插件启用状态与验证契约、非法包名/缺失 bundles、整备份模拟密钥零命中扫描）。
- 最终候选隔离回归：Node 测试 18 项（含容量测试：62,128 文件 / 约 2.18 GiB / 819.8s）与 PowerShell 助手 UI 测试 6 项全部通过；发行 TGZ 与工作树逐文件一致，`v077-scope-test` 确认仍为只备份、无恢复 CLI/引擎残留。
- 独立 Agent 对照（20 个真实插件、脱敏夹具）：v0.7.7 两次均因默认 semver 预发布规则误判 `dsh-chat-import` 不兼容得 10/12，v0.8.0 两次均 12/12，工具调用 19/29 次 vs 35/47 次；导航层由 67.8KB 增至 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%，以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径。该结果来自单模型、合成夹具实验，存在方差，不构成对所有 Agent 或恢复任务的效率保证。
- Phase II 隔离环境中的独立 Agent 自然语言恢复验证（同版本、跨版本、选择性恢复与非空目标保留）检查通过；Phase III 真实宿主结论及其候选边界见上文“验证边界”。
