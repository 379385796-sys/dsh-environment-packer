# Changelog

## 0.7.7 — 2026-12-20

- **适配 DSH 0.3.0-rc.4**：`package.json` 增加 `engines.dsh: >=0.3.0-rc.4 <0.4.0-0`；`exports` 增加 `"./package.json"`，修复 0.3.0 客户端模块加载器无法识别 Packer 客户端行、设置页不出现的问题（真实宿主页面 boot 条目已实测出现）。`DSH_HOME` 解析按官方 `resolveDshHome` 处理空白/`~`；`sameOrigin` 改为比较 Origin 与请求 Host，兼容 `localhost` 别名；`webServer` 服务替换后重新注册路由；安装版本解析支持 Desktop、argv 内嵌 `app.asar` 与非 Desktop 运行时。
- **修复真实灾难恢复暴露的凭据过滤误伤**：`assets/credentials.cjs` 仅在配置/数据区域按文件名识别凭据存储；`node_modules` 内程序文件（`assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs`、cookies/token 相关模块）与 `.md` 记忆文档完整保留；真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除。JSON/YAML 密钥字段清空，支持带引号键与单行流式映射；可解析配置最高 64 MiB 内存脱敏，超过 64 MiB 先流式扫描——命中则排除并记 `large-config-with-secret`，未命中则原样保留并记 `large-config-not-redacted`；脱敏后的 YAML/JSON 重新解析校验，失败即中止。Packer 自身现在可被完整备份并恢复加载。
- **修复 Mnemon 原生运行时缺失**：扫描优先收录 Profile 配置的 `cliPath` 指向的运行时（回退官方 npm 平台包），记录 `source: configured-cli-path`；缺失时写入带重装说明的 `MNEMON_RUNTIME_NOT_CAPTURED` 缺口，不再静默报告完整。
- **新增覆盖完整性审计**：声明插件的 `main`/`module`/`exports`/图标/`dsh.bundle.patch` 入口文件缺失会产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING` 并令 `manifest.coverage.complete=false`（`coverage.audit` 汇总扫描/写入/凭据/跳过计数）；UI 对关键缺口显示明确警示。
- **新增安全恢复引擎与 CLI（`lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js`）**：默认只读预演；验证全部 checksums 后才写入；恢复前逐文件快照 + 事务日志（`ops.ndjson`），失败回滚、崩溃后下次运行自动回滚；回滚失败会保留 `rollback-failed` 状态并在失败解除前拒绝新的恢复写入（`RESTORE_RECOVERY_INCOMPLETE`），`--recover` 会重试直至完成；容量预检计入写入、快照与冲突副本的峰值字节；非空目标不覆盖不同内容文件，备份副本保存在 `.packer-restore/<run>/conflicts/` 并报告；`package.json`/`cordis.patch.yml`/`workspace.json` 结构化合并且目标优先，脱敏空密钥不覆盖目标已有密钥；SQLite/二进制不做文件级合并；不写入目标 junction 包目录；支持 `--workspace-map` 同步改写会话 header `cwd`、目录变更事件、projectKey 目录与 Profile 补丁中的映射路径；`data/inbox` 默认不恢复；目标 `.packer-restore` ACL 私有化；`--apply`/`--recover` 需要目标宿主可执行文件以做进程检查（或显式 `--force`），相对 `--backup` 可用；文本摘要显示警告、跳过项、未恢复根/工具与外部写入路径。`lib/semver-lite.js` 与 DSH 0.3 内置 semver 在 351 组范围/版本差分中一致（含 `includePrerelease`、部分版本、连字符、通配与空备选语义）。
- **跨版本插件兼容**：按 DSH 0.3.0 规则评估 `engines.dsh` / DSH peer 范围；不兼容或缺失插件不加入 `dsh.profile.bundles`，文件、依赖与补丁条目分别保留在 `disabled-plugins.json` / `disabled-plugins.yml` 并给出升级要求；不修改第三方 engines、不绕过宿主检查。兼容读取 v0.7.6 在 0.2.2-rc.5 生成的历史备份。
- **修正 DSH 0.3 `workspace.json` 认知**：`index/workspaces.json` 记录 WorkspaceId 键、`pathMatchesKey`、`createdAt/updatedAt`；备份文档与恢复指南更新 `settings.yaml.imported` 与工作区登记结构。
- **进程检测范围化**：同安装 exe 的进程仍保守阻塞；不同安装且不引用目标数据根、目标非默认 home 的无关 DSH 实例不再阻塞隔离备份/恢复（保留对正式 DSH 运行中测试的安全隔离）。
- **测试**：新增 `v077-compat-test`、`v077-backup-integrity-test`（含 >64 MiB 配置、带引号/流式 YAML）、`v077-release-consistency-test`（TGZ 与工作树逐文件哈希自检）、`restore-test`（13 场景：同版本、历史跨版本、非空目标冲突、路径映射、损坏备份、注入失败回滚、崩溃恢复、冲突副本、独占占用/类型冲突、磁盘空间预检、重解析点/路径越界、目标链接包保护、回滚失败阻断与重试）、`restore-host-test`（隔离 DSH 0.3.0-rc.4 安装 TGZ → 备份 → CLI 恢复 → 宿主重启 → Packer 路由/客户端 boot/烟雾插件/会话 `listSessions`/`readSession`/旧插件未加载/进程检测）；扩展 `credentials-test`。
- **文档与界面**：README/README.en、兼容性、恢复指南、备份格式、构建测试、升级回退、清理、来源说明更新到 v0.7.7；设置页版本与帮助补充安全恢复 CLI，保持 v0.7.6 冻结布局不新增恢复按钮。

## 0.7.6 — 2026-12-08

- **架构调整：Packer 只做备份，恢复交给 Agent。** 取消独立恢复器与 ZIP 环境归档，环境备份改为结构化文件夹 `DSH-Backup-YYYYMMDD-HHMMSS/`。目标 DSH 中的 Agent 读取 `README.md`、`manifest.json`、`docs/01–05` 与 `index/*.json`，按本机实际环境适配、必要时询问用户并实际验证。产品需求已在任务书中冻结。
- **新增文件夹写入器**：`lib/folder-backup.js` 以 1 MiB 分块流式复制，边复制边计算 SHA-256；生成文档与索引后，对临时目录**逐文件重新读取并比对哈希**，通过后才把目录重命名为最终名称。目标目录已存在即失败，从不覆盖；失败的临时目录被删除，不留半成品。
- **解除旧归档上限**：删除 128 MiB 单文件、2 GiB 总载荷、60,000 条目限制；`MAX_IN_MEMORY` 仅用于必须解码的会话文件。真实沙箱测试分别跨越了这三项上限。
- **不保存 API Key**：新增 `assets/credentials.cjs`，在采集层排除凭据文件（`.credentials.yaml/.yml/.json`、`.env*`、`auth.json`、cookies、私钥等），并对 JSON/YAML 中键名精确匹配 `apiKey|token|secret|password|authorization` 等且值为字符串的字段清空。`maxTokens`、`apiKeyEnv`、`tokenCount` 不误删；`token_total_history.json` 作为 DSH 自有计数文件保留。provider/model/baseURL/参数保持原样。
- **Session/Workspace 关联可读**：`index/sessions.json` 每行给出磁盘 `projectKey`、header `cwd`、按 cwd 重算的 `expectedProjectKey` 与 `projectKeyMatchesCwd`；`index/workspaces.json` 保留登记表原文与工作区根。移动工作区导致的失联从此可见，而不是要靠猜。
- **删除恢复侧实现**：`migration-engine/plan/host/runtime/cli/archive`、`recovery-assistant`、`restore-*`、`verify-private`、`dependency-contract`、`host-proof`、`browser-contract`、`provider-runtime`、`backup-coverage`、恢复 WPF 页/启动器/EXE、`migrate-assistant`、`legacy-proof`、`save-as` 及其构建流程；相应用例一并移除。技术知识保留在 `docs/AGENT-RECOVERY.md` 与每个备份文件夹的 `docs/` 中。
- **设置页按冻结设计重写**：三选项卡（备份 / 备份记录 / 使用帮助）、Profile 卡片、完整环境备份卡片、私人数据提示、如何使用备份（含复制恢复指令）、当前任务状态、备份记录页、成功页（真实路径、逐数据域状态、API Key 不备份、打开备份文件夹 / 复制恢复指令）。删除「任务与恢复」「帮助与诊断」旧信息架构与安全配置导出入口。
- **独立助手适配**：保存位置改为备份文件夹；成功页给出文件夹路径、文件数、会话数与逐文件校验结论，提供打开备份文件夹；恢复旧「ZIP 未加密」与归档上限文案；保留接管确认、进程检测、读租约、任务锁与中断处理。
- **新增接口**：`POST /open-folder` 只能打开本 Profile 任务记录里登记过、且仍然存在的备份目录；`GET /defaults` 返回建议位置与建议文件夹名。删除 `/create`、`/create-full`、`/pick-directory` 与旧 ZIP 保存对话框。
- **测试**：新增 `folder-backup-test`（结构、凭据排除、索引、校验、不覆盖、中断清理）、`credentials-test`（文件/字段策略与误删边界）、`session-index-test`（真/假 projectKey、未压缩会话、v3 无 cwd、字节不被改写）、`folder-capacity-test`（>128 MiB 单文件、>2 GiB 总量、>60,000 条目真实跨越）；重写 `ui-overview-test`、`client-bundle-test`、`result-state-test`、`final-layout-test`、`cold-view-test` 以覆盖新语义。

## 0.7.5 — 2026-11-17

- 恢复验证不再把「启动时没有插件打开该存储域」直接判成 `STORAGE_OWNER_UNAVAILABLE`。真实归档里 `archive_manager_favorites` 与 `token_total_history` 的属主在启动阶段本来就不会打开域（懒加载或插件未安装），而 `dsh_prompt` 的打开是插件 `apply()` 里的异步初始化，`loader.await()` 返回时可能还在进行中。现在先证明介质本身（文件存在、JSON 可解析、`unit.name/version` 与计划一致、逐表记录数与每条记录版本逐一核对），再区分「已由属主打开」「打开进行中」「仅归档可读」；只有介质真的缺失才保留 `STORAGE_OWNER_UNAVAILABLE`，损坏、身份不符和版本漂移分别报 `STORAGE_DATA_INVALID`、`STORAGE_UNIT_IDENTITY_MISMATCH`、`STORAGE_VERSION_UNSUPPORTED`。
- 修正存储域识别：此前把 `home-data/storages/**/*.json` 中任何带 `version`+`value` 的文件都当成域，`cost-meter/ledger.json.details-cache/*.json` 因此被误报成 `cost-meter` v2 关键域——一个永远不可能被打开的幻影域。现在只承认文档化的三种介质形态（顶层 `unit` 头、顶层 `{version,value}` 旧格式、带 `global.json` 的 per-record 目录）；插件私有缓存与账本仍全量入档，但不再参与关键域门禁。真实归档的域数量由「6 个（含 1 个幻影）」变为 7 个（5 个关键 + 2 个 `session_projcache*` 非关键）。
- `run-regressions.mjs` 的清单改为单一声明表（`test/regression-manifest.mjs`）：补登记 `cold-target-path-test.mjs`、`cold-retention-test.mjs`、`cold-migration-native.mjs`，并登记既有的 `appearance-controls-test.ps1`、`cold-paint-log-test.ps1`、`final-layout-test.ps1`；新增 `v075-regression-manifest.mjs` 证明「新增未登记文件」「登记文件消失」都会被拒绝。清单守卫或 DSH 未关闭导致的失败也会写出 `result.json`（`UNCLASSIFIED_TEST_ENTRY` / `MISSING_TEST_ENTRY` / `DSH_MUST_BE_CLOSED`），不再只打印日志。
- 浅色主题主按钮（`Accent` + 白字）实测对比度 4.33 未达 WCAG AA 4.5。主色由 `#4D6BFE` 调整为同色系 `#4664F0`（对比度 4.86，RGB 和 410 ≥ 220，仍是明确的蓝色而非深色块），冷备份助手与两个 WPF 助手同步；阈值未下调。深色主题保持原值。
- `restore-view-test.ps1` 不再依赖上一次私有验收留下的 `acceptance-state.json`：新增 `test/make-restore-fixture.mjs`，用产品自己的 `createPrivateBackup` 在本次测试的独立目录里生成格式 2 夹具（必须由 Desktop 运行时生成，ABI 才匹配），测试结束在 `finally` 中删除；显式 `DSH_PACKER_LEGACY_FIXTURE` 仍可覆盖。定位与清理都由测试自己负责，不读真实 Profile。
- 修复两个独立助手在 Windows PowerShell 5.1 上的真实启动缺陷：`ProcessStartInfo.EnvironmentVariables` 首次读取可能返回 `$null`，随后才实例化，导致点击「检查备份」/「开始恢复」时抛 `Cannot index into a null array`。`restore-assistant.ps1` 与 `migrate-assistant.ps1` 都改为先取一次、为空再取一次，然后只追加 `ELECTRON_RUN_AS_NODE`/`TEMP`/`TMP`，保留继承环境。
- native/probe 测试（`cold-native-test`、`cold-migration-native`、`host-probe-native`、`host-probe-cim`）在 DSH 完全正常退出后运行；未关闭时清单会以 `DSH_MUST_BE_CLOSED` 立即失败并写明原因，不靠延长超时掩盖。超时只按各测试真实工作量设定（冷备 10 分钟、probe 6 分钟、其余 4 分钟）。
- 不改变 recovery/2、/3、/4 归档格式、容量限制、事务、verify/commit 门禁与依赖契约；不放宽任何关键数据检查。

## 0.7.4 — 2026-11-17

- 修复 Windows/NTFS 上扫描阶段误报 `PACKAGE_LINK_CYCLE`、备份直接失败且不生成 ZIP：目录祖先去重原先用 Number 型 `dev:ino` 身份，NTFS 64 位文件编号超过 2^53 后 JS Number 不再精确，相邻的父子目录会被读成同一个编号。现由 `identityExact()`（bigint `lstat`）提供精确编号，只在祖先栈比较中使用；`identity()` 仍用于同一路径/同一句柄的前后比对。
- 本机实测的碰撞：`node_modules/d3-sankey/node_modules/internmap` 与其 `src` 子目录的文件编号只差 1（`…048750` / `…048751`），Number 形式同为 `9288674231748432`；全部被扫的 3988 个目录里 2038 个编号超过 2^53、8 组 Number 碰撞（17 个目录）。二者都是普通目录，不是联接点或符号链接。
- 安全语义与归档格式不变：真实循环（包根链接指回祖先）仍报 `PACKAGE_LINK_CYCLE`；包内链接仍 `SOURCE_LINK_REFUSED`；经重解析点到达的 Profile 仍 `REPARSE_REFUSED`；包根链接仍物化。recovery/2、/3、/4 格式、清单字段、verify/commit 门禁与容量限制均未改动。
- 新增定向测试 `v074-inode-precision.cjs`（7 checks，合成数据）：折叠编号不再误报、真循环仍拒、合法包链接仍物化、包内链接与链接根仍拒、整树目录枚举完整；同一测试在 0.7.3 上以 `PACKAGE_LINK_CYCLE` 失败，可长期充当回归护栏。详见 [v0.7.4 说明](docs/RELEASE-0.7.4.md)。
- `dsh-chat-import` 的会话扫描索引（`~/.dsh/dsh-chat-import/scan-cache.json`）不再被当作未知 Home 数据：它以 `scan-cache-v1` 标记（`version` 整数 + `bookmarks` 按来源格式分组且条目含 `entries[]`）证明归属，作为 `captured-plugin-data` 全量采集并记录 owner；真实备份因此不再出现 `HOME_ITEM_UNCLASSIFIED` critical、`recoveryBlocked` 归零。同名但无标记或标记损坏的目录仍进入 `pendingReview` 并保持阻断。
- 独立助手成功路径补上结果卡片重绘：此前轮询循环只在 worker 退出前渲染 `unknown`，`Complete-AssistantView` 的成功分支从不调用 `Update-PackerAssistantState`，导致 ZIP 已成功却停在第 4 步“完整性校验”、显示“结果未确认”。现在成功终态会用已确认的终态记录重绘整张卡片（阶段 5 点亮、结果卡片显示已完成）。
- 新增定向测试 `v074-chat-import-home.cjs`（8 checks，合成数据）：真实标记被归类并采集、无标记/版本错误/`bookmarks` 为数组/条目缺 `entries` 四种情形均仍阻断；未修复代码在同一测试上以断言失败告终。

## 0.7.3 — 2026-11-12

- 修复已知插件 Home 数据被误判：`.dsh-paper-reader`（`@ggboy123/dsh-paper-reader`）、`dsham-move-backup`（`@michengai/dsh-archive-manager`）与 `music`（按 `settings.roots` + `stats.version:2` 识别）现在作为 `captured-plugin-data` 采集，清单新增可选 `pluginHomes`，记录归属、证据、文件数与字节数；新备份不再因这三项报 `HOME_ITEM_UNCLASSIFIED`。
- 旧 /4 归档兼容：规划器把 `pendingReview` 中完整、内容标记匹配的已知插件数据解析为 `pluginData`，恢复到新 Home 的原路径；未识别、不完整或计数不符的条目仍留在 `pending-review/` 并保持阻断。
- 透明记录：计划新增 `coverageReview`，并列显示归档记录的阻断摘要、已归类插件数据与未解决项；不再为了“看起来能恢复”而改写归档自带的 `recoveryBlocked`。
- 安全检查保持：未知顶层目录仍为 `HOME_ITEM_UNCLASSIFIED` critical；插件数据采集失败记为 `PLUGIN_HOME_DATA_INCOMPLETE` critical；`pluginData` 目标必须严格等于 `<新Home>/<name>`，修复规划仍以 `canApply`、critical issue 与 `validatePlan` 共同把关。
- 插件数据不参与 live storage/database/skill 扫描，也不被 memory workspace-ID 重写；恢复后按 `data-only` 落盘。
- 新增定向测试 `v073-plugin-home.cjs`（9 checks，合成数据）；`audit-fix.cjs` 11 checks 保持通过。真实 1.05GB / 43,331 文件归档只读规划把 3 个 `HOME_ITEM_UNCLASSIFIED` 归零，未新增 issue；因归档中浏览器 peer 无法自证与 `react` 传递依赖缺失，仍保留 21 个 critical、`canApply=false`，不执行覆盖式恢复。详见 [v0.7.3 说明](docs/RELEASE-0.7.3.md)。
- 不改变 recovery/2、/3、/4 格式、verify/commit 门禁与既有安全限制。

## 0.7.2 — 2026-11-12

- 未知 Home 数据保全：白名单外的顶层目录不再只记录不采集，而是作为 `pendingReview` 惰性树采集到 `home-data/<name>/`，清单记录文件数、字节数与跳过项（链接/超大/特殊文件）。`needsReview` 与恢复阻断保持不变；恢复时映射到 `<state>/pending-review/<name>`，不写入新 Home、不激活为运行时状态。
- 覆盖标志一致：`completeWithinDeclaredScope` 计入 `needsReview` 条目，不再与 `coverage.summary.state` 相互矛盾；未分类目录仍报 `HOME_ITEM_UNCLASSIFIED` 并阻断 apply。
- 外部路径识别：`~/`、`%VAR%`、`$env:VAR` 先展开再判定，DSH Home 内路径不误报；相对路径单独报 `RELATIVE_PATH_UNDETERMINED`（非阻断）；键名扩展到 `storage/store/location/output/data/db`。
- 备份目标卷探测：写入 ZIP 前先探测可写性、ACL 与硬链接能力，明确报 `TARGET_VOLUME_NOT_WRITABLE`、`TARGET_VOLUME_NO_ACL`、`TARGET_VOLUME_NO_HARDLINK`，不再只给笼统的 `PRIVATE_ACL_FAILED`；原子提交方式不变。
- 不改变 recovery/2、/3、/4 格式与 verify/commit 门禁，旧 /4 归档（无 `pendingReview`）仍可读取。详见 [v0.7.2 说明](docs/RELEASE-0.7.2.md)。

## 0.7.1 — 2026-11-09

- 启动及每 24 小时静默清理满 10 天且已安全退役的冷备诊断与历史记录。复用任务锁，按文件句柄拒绝重解析点、硬链接与身份变化，保留不确定的现场和全部归档。详见 [v0.7.1 说明](docs/RELEASE-0.7.1.md)。

## 0.7.0 — 2026-11-08

- 精确区分浏览器解析器不可用、源码语法无法证明与其他读错误；仍以 HOST_BROWSER_PEER_UNPROVEN 严格拒绝，设置页仅展示白名单原因。
- 设置页与独立助手统一轻量 Motion：140ms 按钮反馈、180ms Tab/页面/状态过渡；保留三页结构、五步流程和真实任务计数，不制造百分比。
- 有限动画只局部重绘，不插值窗口尺寸；减少动态效果、高对比度、隐藏和释放时停止。修正完成步骤勾号对比度及 WPF 焦点边框引起的内容位移。
- 源码对标与许可证审阅见 [本版说明](docs/RELEASE-0.7.0.md)。recovery/2、/3、/4 的格式、严格依赖证明、事务和 verify/commit 门禁保持。
- 通过合成隔离完整恢复和 UI 定向验收；不扩展私人业务恢复、跨设备或真实 DPI 认证。

## 0.6.3 — 2026-11-07

[完整发布说明与历史记录](docs/RELEASE-0.6.3.md)

- **`plugins-local` 分类与保全**：确认为用户本地插件源码区，不是 DSH 运行时路径，也没有 Profile/配置引用。recovery/4 将其源码（排除 `node_modules` 安装产物）采集到 `home-data/plugins-local/`，清单新增可选 `sourceTrees`，记录文件数、字节数、排除项与 `complete`。旧 /4 归档无此字段仍可读取。
- **恢复映射与保真验证**：计划为每个源码树给出 `to=<新Home>/plugins-local`、`activation=data-only`；`apply` 写入后记录文件/字节/摘要，`verify` 重新计算并在不一致时以 `SOURCE_TREE_CHANGED` 拒绝。源码树不参与插件/依赖解析，也不会被改写为配置。采集失败（链接、类型、容量）不阻断整个归档，而是以 `LOCAL_SOURCE_TREE_INCOMPLETE` 关键缺口报告。
- **历史快照保全**：已知 `.dshw-{usage,size,turn}.json.<qualifier>.bak` 采集到 `packages/home-history/`，清单记录 `historicalData` 与 `activation: archive-only`；不依赖 live 文件存在。恢复只保留在事务目录，不写入运行时 Home，不覆盖当前缓存。不可读、链接及异常类型保留 critical 缺口，未知 Home 项仍保守告警。
- **peer 冲突记录核对**：正式归档的 `dsh-rewind-plugin → @deepseek-ai/schemastery ^3.19.0 / 3.18.5` 记录准确，包名无 `@//` 重写；恢复计划仍将其标记为 blocked/critical 并阻止 apply/commit。未修改第三方插件、生产依赖或 peer 声明。
- 不改变 recovery/2、/3 语义，不改变归档格式版本，不放宽 /4 的 verify/commit 门禁，不新增服务、自动清理或 UI 功能。

## 0.6.2 — 2026-11-05（候选，未发布）

[完整发布说明与历史记录](docs/RELEASE-0.6.2.md)

- **Capture state / result closure**: `clientPreferences` is classified as `absent / present-valid / invalid` at the host boundary; `job.json` records only protocol version and state, never the raw body or preference values. Invalid input fails with `CLIENT_PREFERENCE_INVALID`; an absent field still allows a fully readable tree to be archived while keeping `CLIENT_PREFERENCE_NOT_CAPTURED` as a critical coverage gap. No default value is ever substituted to fake a successful capture.
- Add a bounded, code-only `coverageSummary` (max 8 stable codes) to `manifest.coverage`, `onCommitted`, the worker `done` message, `terminal.json`, `ui-result.json` and `readUiOverview()`. `validate()` checks its shape and requires it to be derivable from `coverage.missing` / `coverage.excluded`, so a rewritten manifest cannot claim a clean capture. `completeWithinDeclaredScope` is now computed from `missing.length` instead of hardcoded; `sourceFilesVerified` keeps its original meaning.
- Terminal and history views show 「归档完成；恢复受阻」 plus gap codes for known critical gaps, keep ZIP integrity separate, treat old records without a summary as unknown, and never claim recovery compatibility without a target check. Success integrity criteria are unchanged.
- `migration-plan.cjs` exports `hasUnresolvedCritical`; `canApply`, the `apply` precheck, `verify` and `commit` share the same policy, so a recovery that cannot commit is refused before any state/workspace is written. The migration GUI lists critical blocking codes and no longer labels all blocked/unknown issues as dependency conflicts.
- All four terminal outcomes now report `ui-result.json` write failures truthfully via `Set-PackerRecordDurability`; ZIP integrity and record durability are stated separately.
- Document the canonical recovery/4 independent inspection entry (`assets/migration-cli.cjs inspect`), the strict /2 /3 vs /4 entry difference, archive capacity limits, and a minimal manual uninstall/cleanup procedure. Toolkit `READ-FIRST.txt` is frozen to v0.6.2.
- No change to recovery/2 or /3 semantics, dependency/host/schema analysis, verify/commit gates, archive format, encryption or rollback behaviour. No archive repair interface and no automatic cleanup are added.

## 0.6.1 — 2026-11-05

[完整发布说明与历史记录](docs/RELEASE-0.6.1.md)

- recovery/4 cold backup no longer refuses a fully readable source tree solely because installed peers/engines conflict. The real issues are recorded in `manifest.compatibility` and the dependency report; malformed package metadata and unreadable sources still stop the archive. Restore re-evaluates the same contract, so unresolved critical issues still block apply/commit. recovery/2 and recovery/3 backup/restore gates are unchanged.
- The standalone WinForms assistant uses coordinated Fluent light/dark palettes. The light primary action is a readable blue instead of a dark block; secondary buttons keep a visible surface/border; hover, pressed, disabled and focus states are unified. Dark-theme header actions, copy buttons, log text and disabled controls now set explicit readable foregrounds; text boxes show a blue focus border. The DWM caption/border colors are matched to the content background where Windows supports them.
- The assistant layout is compact and sectioned: five-step header, status card, save-location card, terminal result card, grouped details/appearance actions, and a copy action for long paths. Card spacing, internal vertical padding, text-block rhythm and footer breathing were tuned without restoring large blank areas; the window height still auto-fits the current content (waiting/failure stay compact; success grows only when the result card is present).
- Terminal pages stay open until the user closes them. Success requires the target ZIP to exist with the verified size and shows path, size, SHA-256, integrity result and completion time. A restrained amber strip separates ZIP integrity from recovery compatibility when dependency conflicts were recorded; it does not change the success result or restore gate. Failure, cancellation and interruption are distinct, persisted in `ui-result.json`, and readable from Packer's task history (including terminal-only records).
- Add focused tests for the recovery/4 dependency gate, light/dark contrast, compact layout, and success/failure/cancel/unknown result persistence.

## 0.6.0 — 2026-11-05

- Add the independent format-4 environment migration channel, manifest coverage, external memory/Skills and original package provenance capture, and typed rc.5 path/data adapters. Keep strict recovery/2 and recovery/3 compatibility rules unchanged.
- Share deterministic inspect/plan/apply/verify/commit/rollback between the functional WPF assistant and CLI. Bind archive, target/runtime, directories and toolkit; stage fresh sibling Home/Workspace roots and enable activation only after runtime verification and normal restart.
- Evaluate actual dependency/runtime/schema compatibility instead of rejecting source/target version inequality alone. Unknown critical data cannot commit as complete. No install hooks, source projects, cloud synchronization or release automation are added.
- Unify the plugin page and standalone helpers; keep cold-backup actions visible in a fixed, DPI-aware window and retain the Phase 2.5 paint/performance fixes.
- Validate rc.5 to rc.1 migration with synthetic data on actual Windows x64 hosts. Read the real authenticated HTTP preference bootstrap instead of calling the request-dependent internal index-injection API.
- Decode every Zstandard session frame on Desktop Node 24, preserve independent header/event framing, and require target session-owner reads before commit. Classify .sqlite/.sqlite3 data as critical unknowns until validated.
- Publish the accepted runtime code with concise in-app documentation and complete GitHub guides. Real third-party/native plugin combinations, native Mnemon business migration, settings DOM automation, real 150% DPI and arbitrary future hosts remain uncertified.

## 0.5.0 — 2026-11-02

- Add conservative coverage reporting, standalone read-only archive/runtime inspection, and a redesigned WPF recovery assistant with a small console-free managed launcher. Bundle its XAML, controller and launcher source; add no downloaded runtime.
- Reuse the original ZIP/Manifest/CRC/SHA, dependency, exact host-proof and recovery transaction code. Reopen and revalidate before execution/commit; bind the inspected ZIP hash and reject stale source/target states. Existing formats, Home whitelist, cold defaults and user configuration remain compatible.
- Keep private confirmation visible, distinguish backup files from the installed DSH program, explain blocked navigation, and retain process tracking if presentation fails after a worker starts.
- Fix a real RC5 session-path issue in Windows PowerShell 5.1 read leases using extended spelling for validated long drive paths; retain FileShare.Read and all source/path safety checks.
- Acceptance: real Desktop cold backup, exact-proof read-only verification, actual independent WPF recovery of 2307 synthetic files, restored Desktop startup/restart and four-plugin joint behavior. WPF safety/controller tests and a native long-path cold scenario passed. Full cross-device recovery remains untested.

## 0.4.3 — unpublished candidate

### Assistant UI revision — 2026-10-31

- Formal acceptance exposed a cold-task preflight bug: Windows `path.relative()` returns an absolute path across drives. Correctly allow an external drive while retaining refusal of same-Home descendants; the worker's existing source-boundary check is unchanged.
- Formal-acceptance follow-up: replace the invisible 1px cold-confirmation owner with a visible, taskbar-discoverable owner; clarify the preparation instructions. Preserve the full independent warning, default No, and existing cancel/timeout behavior. No lock or backup-engine change.
- Cache unchanged status, theme and layout rendering; buffer the main WinForms containers. Keep the independent assistant architecture and polling cadence. Residual flicker during resize/theme changes remains; user dynamic review accepted it.
- After a durable terminal result and coordinator exit, release the assistant's source leases and close automatically: approximately 3 seconds for verified success, 10 seconds for failure, and shortly after safe user cancellation. Manual early close remains available after completion; DSH is never restarted automatically.
- Require ZIP verification, commit receipt, cleanup and owned lock retirement for successful auto-exit. Preserve uncertain locks and failed artifacts. Retain a bounded UI-exit receipt for next-launch display; it is never recovery proof.
- Retain the Windows process handle so Windows PowerShell reports the actual coordinator exit code. Never infer success from a missing code.
- Preserve prior rc.5 compatibility, recovery/2 and recovery/3 behavior, lock recovery and cold-backup gates from the accepted candidate.

## 0.4.2 — 2026-10-24

- Replace ordinary hot-backup GUI with one offline cold-backup operation; retire /create-full with HTTP 410.
- Add independent Windows assistant, acknowledged handoff, private task lock, stage/activity window and explicit manual-exit confirmation. Confirmation never bypasses writer inspection.
- Require known writers to stop, hold Windows payload read leases, monitor for restarts and check again before no-replace ZIP commit.
- Reuse recovery/2 and unchanged trusted restore; add streamed archive SHA and cleanup-failure rollback. Keep expert safe export and offline CLI; CLI adds writer checks.
- Preserve the tested manual normal-exit workflow; publication updates documentation and the visible release label only.

## 0.4.1 — 2026-10-24

- Correct restore counters and the written result report when no progress callback is supplied; verification/extraction/commit behavior is unchanged.
- Synchronize the displayed version.
- Validate native Save As through actual Windows desktop interaction; no native production-code change was needed. The earlier automated timeout did not establish failure to open.
- First reviewed public source snapshot. Public packaging adds license, bilingual documentation and maintenance information; executable plugin resources match the validated local 0.4.1 candidate. The public tgz therefore has a different hash from that earlier private candidate.

## 0.4.0 — local development

Introduce explicit private backup and narrow safe export modes, verified new-home restoration, private ACLs and fail-closed path/integrity checks. New private format: dsh-private-recovery/2.

## 0.3.4 and earlier — local development

Historical local versions and audits remain private. Their directory/declaration formats are not accepted by the new restore helper. This repository starts from a reviewed snapshot; it does not recreate or backdate missing development commits.

## 0.4.3 (candidate)

- Guard task startup, cleanup and recovery with Windows kernel file leases and process birth identities.
- Add Packer recovery action; refuse active, corrupt, uncertain and unsupported legacy task evidence.
- Contain asynchronous status errors, retry transient Windows sharing conflicts, publish an independent terminal record after worker shutdown.
- Preserve failed artifacts and committed-but-unreported ZIPs; record commit receipt and runtime diagnostics.
- Keep all cold backup and fresh-target restore safety gates.
- Add two-step legacy recovery only with corroborated full-boot, clock, record and current-process evidence; fence late initializers with an exclusive old job read and retire atomically under the root guard.
- Migrate legacy test entry points to the current cold API, run an explicit full regression manifest, and independently verify private ZIP payloads with .NET.
- Validate installation-provided pure peers through the Desktop resolution table, semver and pinned executable/archive/unpacked fingerprints. Require recovery/3 host proof and exact consumer bindings at restoration; old readers reject the new format.
- Separate browser seeds from Node installation packages. Unproven browser versions/consumer realms still refuse; no peer declarations, plugins or integrity gates are rewritten.
- Add read-only source precheck, persistent dependency diagnostics, semver ISC notices and a native installation-peer success scenario.
