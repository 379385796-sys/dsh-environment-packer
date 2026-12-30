# Changelog

## 0.8.5 — 2026-12-30（慢速存储可靠性修复 / Slow Storage Reliability）

- **实际根因（机械盘 30 分钟超时）**：本机真实失败任务 `aa406c5c…` 记录 `BACKUP_TIMEOUT`（08:25:16 触发，距 07:55 进入扫描约 30 分钟，`files=0` 停在 `scanning` 阶段）。`bin/cold-backup.mjs` 对整个备份 Worker 设置了固定 30 分钟墙钟总时限 `backupTimer`：在机械盘上仅全量盘点（逐级 `noLinks`/`realpathSync`、大量目录 `lstat`）就可能超过 30 分钟，期间 Worker 实际在正常慢速推进，仍被硬杀。
- **固定租约 60 秒上限与取消误分类**：`onInventory` 租约等待固定 60 秒，而 UI 在 PowerShell 线程中解析包含十余万路径的 JSON 并逐个 `[IO.File]::Open` 打开文件，机械盘随机寻道下远超 60 秒（本机机械盘 J: 热缓存实测 3,000 文件打开租约约 888ms，冷盘未缓存随机寻道会慢一个数量级以上）。此外用户取消时 UI 也会写 `lease-failed.json`，旧代码先检查它导致取消被误报为 `SOURCE_NOT_QUIESCENT`（失败）而非 `BACKUP_ABORTED`（取消）。
- **进程/属主探针通信超时直接误杀任务**：协调器 `monitor` 每 1.2s 通过同步 `spawnSync` 运行 PowerShell（`processSnapshot` 的 `cold-processes.ps1` 执行 CIM 查询，`taskOwners` 的 `task-owners.ps1` 每次冷启动约 400ms、本机实测 `cold-processes.ps1` 约 790ms）。机械盘高负载时 PowerShell/CIM 冷启动超过 10s/15s `spawnSync` 超时，`monitor` 捕获任何异常立即置 `WRITER_QUERY_FAILED` 终止备份；同步 `spawnSync` 还饿死协调器 `heartbeat`，造成进度停滞表象。`beforeCommit` 终检处单次查询超时同样直接使已复制数小时的任务失败。启动握手（宿主 20s、协调器接收 25s、UI 未就绪 25s、guard 10s）在慢盘冷启动下也偏紧。
- **修复（最小改动、复用现有状态与进程管理）**：
  - 固定 30 分钟总时长 `backupTimer` 改为 **30 分钟无进展停滞兜底**（每 200ms–10s 自适应巡检，默认无活动窗口 30 分钟、测试可通过有界可选字段调整），扫描（新增 `onScanProgress` 每 500 个已访问条目通报，不改扫描规则与范围）、租约进度、复制文件数与字节进度、阶段切换、逐文件校验计数与重读字节进度任一真实进展都会续期；正常慢盘备份无论总耗时多长都不会因耗时长被终止，真正无进展卡死仍安全终止并释放锁。
  - 租约等待改为按 `lease-progress.json` 进度续期（UI 在解析前、解析后及每打开 500 文件写入进度并更新窗口状态文字，写入包在独立 `try/catch` 中绝不因进度落盘失败破坏租约），无进展超过租约停滞预算才报 `SOURCE_LEASE_TIMEOUT`；Worker 先检查取消再检查 `lease-failed.json`，取消统一正确归类为 `BACKUP_ABORTED`。
  - 区分探针通信超时与正向安全证据：`processSnapshot` 超时上限调至 60s、`taskOwners` 30s；协调器监控间隔放宽至 5s 降低机械盘额外 PowerShell/CIM 负载；探针超时/异常按连续失败预算（默认 8 次）延迟重试并记 `events.ndjson`（`writer-query-deferred` / `ui-probe-deferred`），只有探针成功返回写入进程（`WRITERS_RESTARTED`）、属主确认不存在（`BACKUP_ABORTED`）、任务锁句柄丢失或取消文件存在等正向证据才立即中止；连续失败超预算仍按 `WRITER_QUERY_FAILED`/`COLD_IDENTITY_UNPROVEN` 安全失败。`beforeCommit` 终检对通信错误做有界重试（最长不超过 5 分钟且受停滞预算约束），正向证据零豁免。启动首次与退出确认后的快照检查有 3 次有限重试。
  - 通信握手与文件共享：guard 握手上限 10s→60s，宿主交接等待 20s→120s、协调器接收预算 25s→120s（失败退出仍立即报错）、UI 未就绪取消阈值对齐为 120s；`releaseTaskLock` 争用重试窗口 5s→60s；UI 与进程探针读取 `status.json` 等改用带 `FileShare.Delete` 的共享读取，避免慢盘下读句柄阻塞 `status.json` 原子重命名。等待用户手动退出 DSH 的 `job.waitMs`（默认 10 分钟）语义保持不变。
  - 最终发行独立审查补强：复制与重读校验接入 1 MiB 块级字节进度（`onIoProgress`，200ms 节流 + 每文件刷新）供停滞看门狗续期，避免单超大文件或不足 128 个大文件长校验无回调误超时；`hashFile` 支持块内取消；Worker 创建前重置 `lastProgressAt` 避免人工退出等待消耗停滞预算；`writeRecord` 对瞬时 `EACCES/EPERM/EBUSY` 原子重命名争用重试窗口 2s→10s；新增 2 组对应端到端场景（专项测试共 9 组）及原始固定总超时缩放时间对照复现。
- **边界与 v0.8.4 成果完整保留**：备份格式 `dsh-environment-backup/1`、扫描范围与规则、凭据排除与字段脱敏、覆盖审计、逐文件 SHA-256 重读校验、`preserveFailureArtifacts` 诊断保留均不变；不新增恢复引擎、独立机械盘模式或恢复功能。`lib/preflight-core.js`、`lib/preflight.js` 零改动，无独立主题与主题切换按钮，`engines.dsh` 继续仅为 `0.4.0-rc.1`。
- **验证与测试**：新增 `test/v085-slow-storage-test.mjs`（登记入全量回归清单）覆盖扫描进度不改变盘点结果、连续慢 I/O 超过无活动窗口仍完成、短暂探针超时容错后成功、真卡死按停滞预算超时清理、持续探针失败按预算安全失败、租约取消与慢复制取消归类及解锁；并完成现有全量自动化回归与机械盘验收（详见 `docs/RELEASE-0.8.5.md`）。


## 0.8.4 — 2026-12-30（Performance & Theme Fix：性能与主题修复）

- **预检查卡顿根因修复（机制减法）**：原 `lib/preflight-core.js` 直接调用正式备份 `SCAN.inventory()` 全量盘点——递归遍历含 `node_modules` 在内的整个 Profile（真实环境约 12.4 万文件）并逐级重复 `noLinks`/`realpath` 检查，读取会话内容提取工作区路径、计算本地 tgz 与原生运行时 SHA-256、执行通配符导出匹配；同时预检与其他 POST 操作共用全局路由 `busy` 锁（原生选目录对话框打开期间一直持锁），不同目标请求还在串行 Worker 队列排队。真实环境实测原预检单次 171.7–186.3 秒，表现为预计大小/文件数/会话数长时间未知、预检报错或看似卡死。
- **轻量预检与即时可用**：预检不再执行 `SCAN.inventory`、不读取任何会话或文件正文、不计算哈希，并删除已不再需要的 Worker 线程/串行队列/300 秒超时框架（移除 `lib/preflight-worker.js`）。保留全部必要检查：源目录可访问与重解析点检查、目标绝对路径/长度/父目录存在/重解析点/名称安全/不位于源目录内/可写/无同名冲突检查、`statfs` 可用空间读取，以及纯目录枚举的会话文件计数（硬上限 2 万目录，超限显示未知）和 Home 顶层凭据排除提示。预计大小、文件数与分类范围不再做高成本预估，如实显示「未知」，由正式备份完整盘点统计。相同并发请求仅在飞行中合并，不引入缓存或后台任务系统。
- **路由锁隔离**：`/preflight` 不再获取也不受全局 `busy` 锁限制，选目录对话框、打开记录文件夹、异常任务检查或启动正式备份都不会使预检返回 429，预检也不会阻塞其他操作；客户端新预检自动中止上一次未完成的请求，离开准备页时取消在途请求。
- **宿主主题与皮肤统一**：删除设置页独立主题状态、`localStorage` 主题键、`matchMedia` 判断与「切换主题」按钮，移除 `.ep-dark` 及硬编码蓝灰/深灰背景、边框与文字色；全部颜色改用宿主 `--dsw-alias-*` 设计 Token（表面/层级、主/次文字色、边框、主按钮填充与文字前景、状态成功/警告/错误色、焦点环与字体 Token），警告/提示底色由 Token 经 `color-mix` 派生。宿主切换浅色、深色或第三方皮肤（如 Claude Style）时自动实时同步，无需重开设置页。独立离线备份助手在 DSH 退出后运行，保持原有外观不变。
- **正式备份与宿主边界不变**：`lib/folder-backup.js`、`assets/backup-scan.cjs`、`assets/credentials.cjs`、`lib/cold-task.js` 与 `bin/cold-backup.mjs` 等正式备份代码零改动；备份格式仍为 `dsh-environment-backup/1`，全量盘点、凭据排除与字段脱敏、覆盖完整性审计、逐文件 SHA-256 重读校验全部保留。仅支持 `DSH 0.4.0-rc.1`（`engines.dsh` 不变），不开展 rc.2 或 0.4.1 Alpha 适配。页面结构与布局保持不变，无无关视觉重设计。
- **验证与文档**：更新预检查三项定向测试、`client-bundle-test` 与版本/发行白名单断言（发行说明白名单更新为 `docs/RELEASE-0.8.4.md`）；同步 `README.md`、`README.en.md`、`DESIGN.md`、`docs/COMPATIBILITY.md`、`docs/ui-design.md`、品牌版本徽章与 Hero SVG。


## 0.8.3 — 2026-12-28（DSH 0.4.0-rc.1 宿主兼容维护）

- **目标宿主适配**：按 DSH 0.4.0-rc.1 实际宿主源码与运行证据核对，`package.json#engines.dsh` 与 `description`、README/README.en、COMPATIBILITY、AGENTS.md、DESIGN.md、界面版本回退值与测试版本断言统一更新为 `0.4.0-rc.1` / `0.8.3`；RC SemVer 精确匹配宿主 `dsh-app-boot` 的 `semver.satisfies(..., { includePrerelease: true })` 判定。不要求继续兼容 DSH 0.3.0-rc.4 或更早版本。
- **已确认无需修改的兼容面**：会话 v4 JSONL（`.jsonl.zstd`）、`$DSH_HOME/sessions` 与 `storages`、Profile `cordis.patch.yml` 与 `workspace.json` 结构、`webServer` 服务与 `prefix` 路由/`getOrigin()`/`webserver/index-inject`、客户端模块加载与 `resolveDshHome`、`readAsarVersion` 对 `dsh/package.json` 的读取均与 0.4.0-rc.1 一致。0.4.0-rc.1 新增的 XDG 分类目录、可选 SQLite 会话持久化与新增插件 Home 数据沿用现有扫描策略（缓存省略、未知 Home 条目惰性采集并待审），不丢失数据、不自动激活。
- **保持不变**：备份格式 `dsh-environment-backup/1`、Manifest/索引/逐文件 SHA-256、覆盖完整性审计、凭据排除与字段脱敏、冷备份离线安全边界、Agent 恢复协议、产品边界与原有 UI/交互均不变；未新增恢复 CLI、恢复引擎、自动数据合并或其他恢复执行功能。
- **测试与验证**：按实际变更范围执行定向版本/兼容/完整性/凭据保护与真实离线备份验收，详见 `docs/RELEASE-0.8.3.md`；不因版本更新执行全量回归。

## 0.8.2 — 2026-12-23（备份历史记录上限维护更新）

- **历史记录仅保留最近 5 次**：`bin/cold-retention.ps1` 统一以最近 5 次备份记录作为唯一常规保留策略，成功、失败、取消均计入数量限制，不再因记录超过 10 天而淘汰最近 5 条；超出时按终态时间淘汰最早记录，兼容已有超过 5 条的历史记录。修复旧 ZIP 格式遗留的 `.zip` 扩展名校验，使 v0.7.6+ 文件夹备份记录可被既有安全清理机制处理；删除安全校验（`RetentionHandle` 句柄相对访问、锁与身份校验、未知文件/链接否决等）保持不变，不触碰实际备份文件夹。
- **UI 显示上限同步**：`lib/ui-overview.js` 历史投影上限由 8 条调整为 5 条；「记录与帮助」页面描述更新为「查看最近 5 次备份记录，了解如何在目标环境中恢复。」；布局与交互不变。
- **清理触发时机**：保留启动检查与每 24 小时定期检查，并在任务结束后宿主观察到无活动锁时调用既有 `pruneRetiredTasks` 做尽力异步收敛；不干扰任务锁、冷备份进程、终态记录写入与宿主生命周期。
- **测试与版本**：按新保留策略调整 `cold-retention-test` 断言并补充 5 条上限/超量兼容/不受 10 天过期影响/备份文件不变等验证，更新 `ui-overview-test` 与路由/发行一致性版本断言；版本更新至 `0.8.2`，备份格式、恢复协议与安全标准不变，无新增依赖。

## 0.8.1 — 2026-12-22（Unified Backup Experience）

- **插件页面按已确认设计重做**：两个主导航「备份」「记录与帮助」；首页聚焦当前 Profile、创建备份入口、最近一次备份与必要提示；备份记录与使用帮助合并；备份准备页提供保存位置、预计范围、只读预检、预检结果与明确授权。恢复指令保持冻结文案。
- **新增备份前只读预检与范围预览**（`lib/preflight.js` + `/plugins/dsh-environment-packer/preflight`）：复用正式扫描与排除规则，检查源目录可访问性、目标目录可写性、磁盘空间、目录冲突，给出预计容量/文件数/会话数与分类范围；只读、不创建备份文件夹；区分阻断错误与警告；无法可靠统计时明确标记未知。正式备份启动前仍由冷备份助手重新执行正式检查。
- **预检后台化与响应性**（`lib/preflight-core.js` + `lib/preflight-worker.js`）：预检扫描在独立 Worker Thread 中运行，不再阻塞 DSH 宿主事件循环；同一时间只运行一个预检（相同请求复用结果，不同请求排队），默认 300 秒超时，插件卸载与宿主退出时终止线程并释放资源；插件卸载时同时取消队列中尚未启动的预检任务（统一返回 `PREFLIGHT_CANCELLED`，不再创建 Worker），新生命周期从干净队列开始；超时/失败返回与正常预检同结构的结果。安全性检查（`noLinks` 符号链接/重解析点拒绝、凭据过滤、范围规则、逐文件 `lstat`）保持不变。约 2.5 万文件合成环境实测：预检约 33.7 秒完成，期间并发 `GET /defaults` 1,286 次零失败、最大 16ms（修复前阻塞约 33 秒并出现 `ECONNRESET`）；新增 `preflight-async-test` 与 `preflight-lifecycle-test` 覆盖响应性、结果一致性、只读、合并排队、超时、卸载取消排队任务、卸载后新生命周期与正常调度。
- **现代文件夹选择与授权**：`bin/pick-folder.ps1` 使用 Windows `IFileOpenDialog`（`FOS_PICKFOLDERS`）；移除旧式 `confirm-cold.ps1` MessageBox，授权由备份准备页明确复选框与 `/cold-backup` 的 `authorized:true` 双重约束；目标文件夹使用用户授权的精确路径，不再在冲突时静默改名。
- **独立备份助手按已确认设计重做**：五阶段步骤条、状态符号与标题、真实文件计数/逐文件校验计数、成功指标与逐文件校验结论、备份路径复制、任务详情展开与快捷恢复说明；浅色/深色主题切换；备份保存位置卡片常驻。校验阶段新增真实逐文件进度上报（`folder-backup` 的 `onVerify` → `cold-backup` 状态）。
- **统一、克制的交互动效**：插件页面与助手使用一致动效语言（按钮 130ms、控件 160–200ms、页面/阶段切换 220ms、主题淡入 200ms、不定进度条独立动画），并尊重系统“减少动态效果”；移除对 WinForms 控件 `Opacity` 的动画依赖，入场/主题过渡采用原生 GDI+ 绘制；全部动画计时器在完成、状态终止、窗口关闭与控件释放时停止并释放。
- **备份历史列表有界滚动**：`记录与帮助` 的历史记录放入独立滚动容器（默认最大高度约三条完整记录，窄窗口更高上限），记录较少时自然收缩；超出高度仅在列表内部滚动，使用帮助与提示保持在容器之外，不再随记录数量被推至页面底部。历史记录与打开文件夹、复制恢复指令等操作全部保留；浅色/深色主题与不同窗口宽度一致。
- **插件外围透明背景与助手稳定性**：移除设置页外围多余的灰色底板，保留内容卡片与面板层级；助手最小化时暂停不定进度动画与布局，恢复时按原尺寸重绘并保持阶段状态，`TopMost` 仅降级一次，避免重复重绘与闪烁。
- **发行包精简**：`package.json#files` 改为明确发行白名单（`docs/` 仅保留 7 份发行/用户/安全/许可证文档，新增 `!` 排除规则；构建工具 `bin/build-tgz.mjs` 与构建库 `lib/tgz.js` 不再随包发布）。移出 13 份历史发行说明与 5 个开发/设计文档；仓库历史文档保留，相关链接改为 GitHub 绝对地址。安装包 52 文件，相对上一内部验证包压缩体积约减少 17%、解包体积约减少 13.5%；运行代码逐字节不变，无新增依赖。
- **安全与边界不变**：备份格式 `dsh-environment-backup/1`、Manifest/索引/校验/凭据过滤/冷备份安全边界/Agent 恢复协议均未改变；未新增恢复 CLI、恢复器、ZIP、增量备份或云同步。已知遗留：`inspectTgz()` 对本地 `file:` 包中名为 `credentials.*` 的程序文件（含本插件 `assets/credentials.cjs`）记录 `tar-entry-sensitive` 静态审计提示；不影响安装、备份写入与恢复，计划后续版本专项处理。
- **测试**：新增 `preflight-test`、`v081-route-test`、`v081-coldflow-test`、`history-layout-test`、`assistant-minimize-test`；`client-bundle-test` 增加透明背景断言；重写六个 PowerShell 视图/布局/状态/动效测试；回归清单和发布一致性测试增加发行白名单、文档白名单与文档相对链接检查。自动化与隔离宿主安装加载验证结果见 `evidence/v0.8.1/`。

## 0.8.0 — 2026-12-21（Agent 可读性升级，向后兼容）

- **数据专用入口**：根 `README.md` 由扫描结果生成，一页给出版本、计数口径、缺口分级、插件兼容表、工作区/会话异常、下一步索引与验证要点；过长时自动收敛为摘要。
- **索引补全**：`index/plugins.json` 增加 `enginesDsh`、`dshPeers`、`disabledInSourceConfig`、`compatibility`（对照源版本，声明级）、`runtimeGap`、`localTgz` 与 `compatibilitySummary`；`index/workspaces.json` 增加 `keyKind`、`pathExistsAtSource`、完整 `archivedSessionIds`/`pinnedSessionIds`，UUID 键不再误报路径不一致；`index/sessions.json` 增加 `title`/`titleSource`、`workspaceId`/`workspaceTitle`、`archived`/`pinned`、`eventCount`、`updatedAt`。
- **新增索引**：`index/relationships.json`（会话/工作区/插件关联文件与范围提示）、`index/verification.json`（恢复后验证断言、目标同名候选、scopeHints）；`manifest.counts` 增加 `checksumEntries`/`totalFiles` 与说明，新增 `gapsSummary`、`entryPoints.verification/relationships`、`agentInterface`。
- **修复**：`lib/local-package.js` 不再把 npm-pack 归档的 `package/` 目录项判为 `tar-entry-path-unsafe`/`tar-entry-outside-package`；`configFiles` 不再把本地 tgz 当配置文件。
- **新增模块/测试**：`lib/compat.js`（声明级兼容判定，范围求值使用内置 vendored node-semver 7.8.5 `vendor/semver.mjs`，MIT）；`v080-compat-test`、`v080-agent-layer-test`；更新既有回归的版本断言。
- **Phase III 真实环境审计修复（0.8.0 候选内）**：
  - 兼容判定改为与 DSH 0.3 宿主一致：`semver.satisfies(..., {includePrerelease:true})`、`engines.dsh` 存在时单独决定（peer 作为 `enforcedByHost:false` 参考）、`workspace:^/~/*` 视为运行时版本、空/非法范围按不满足；新增 `enginesNode`、`declaredDshCompatibility`、`bundleEntryIds`、`configEntryIds`、`unresolvedPatchEntries`；预设内嵌条目不再误报为全局 disabled。
  - 会话标题只取 DSH 保存的标题（`session_projcache` v7 `record.rows.title.val` 或旧版顶层 `title` → header → `none`），**不再用首条用户消息生成标题**；`readProjcache` 校验会话 id 为单一路径段，阻止越界读取；Windows 仅大小写不同的 `projectKey` 记为匹配并标记 `projectKeyCaseOnlyDifference`。
  - `index/relationships.json` 对大目录改为 `*Count`/`*Dir`/`relatedDirs` 汇总 + 文件样本（最多 12），并增加插件↔storages/Home 的词元匹配提示；`index/verification.json` 候选优先保留 profile/workspace/插件状态并限制数量。
  - 修复发行打包缺陷：`lib/tgz.js` 写入 tar 头的 mtime 使用毫秒而非 Unix 秒，导致解包显示 2860 年并产生 tar 警告；现按秒写入并加入回归断言。
  - 修复真实环境误报：包声明但未发布的通配导出（如 `./src/*`）不再触发关键缺口 `PLUGIN_RUNTIME_FILE_MISSING`；`.bak-*` 配置副本纳入脱敏/整文件排除；lockfile 中 `@scope/token` 形式的包名不再被当作密钥字段；已为空的密钥值不再计入脱敏；带 BOM 的 JSON 配置可正常解析；README 表格转义保留 semver `||`。
- **Phase III-B 发布前硬化（0.8.0 最终候选）**：
  - P0：插件 `dsh.bundle.patch` 路径按不可信输入处理——仅允许插件包目录内的普通 `.yml/.yaml`，`..` 穿越、绝对路径、包外路径、符号链接与超过 4 MiB 的文件一律忽略；依赖包名校验为 npm 包名格式，非法名称失败于 `DECLARED_DEPENDENCY_NAME_INVALID`；索引生成其余读取路径复核（`readProjcache` 仍限单路径段）。
  - P0：凭据保护修复普通 `.bak` 副本——`.credentials.yaml.bak` 整文件排除，`cordis.patch.yml.bak` 参与 YAML 脱敏与结构校验；移除 `@`/`/`/`\` 字段名的宽泛豁免，路径式字段名按段匹配；`@scope/name` 包名键的豁免在 Final Security Patch 中收紧为仅依赖声明/lockfile 上下文（见下条）。
  - P1：插件启用状态显式化——`index/plugins.json` 新增 `inSourceBundles` 与 `sourceActivation`（`enabled` / `disabled` / `not-bundled` / `unknown`），`compatibilitySummary` 新增 `enabledInSource` / `notInBundles` / `bundlesKnown`；`index/verification.json` 的 `plugins-active` 增加 `sourceState`，不在 bundles 的插件期望 `installed-not-enabled` 并新增 `not-bundled-not-enabled`；README/恢复指南/插件指南明确不得默认启用源环境未启用的插件。
  - README 表格中 semver `>=`/`<` 改为 HTML 实体保留，不再失真；新增 `v080-hardening-test` 覆盖三项问题、非法包名与缺失 bundles 回退。
  - 提交阶段错误归类与重试：仅当目标目录确实存在时才报 `TARGET_EXISTS`；Windows 上瞬时 `EPERM/EACCES/EBUSY` 重命名失败会重试 5 次（250–1000ms 退避），仍失败则以 `TARGET_COMMIT_FAILED` 失败（底层错误码写入内部消息），不再误报为目标已存在。
- **Final Security Patch（0.8.0 最终候选内）**：`@scope/name` 包名键豁免改为上下文判定——只有确认的 lockfile（`pnpm-lock.yaml`/`package-lock.json` 等，含 `.bak`）或 `package.json` 依赖声明，且值为依赖版本/说明符（或嵌套依赖映射）时才保留；通用 JSON/YAML 配置中的 `@evil/token` 无论值为短口令、带注释标量还是多行块标量都清空；流式扫描修正 YAML 换行 key 漏匹配并与普通脱敏规则对齐；新增对应凭据/备份回归（含整备份模拟密钥零命中扫描）。
- **兼容性**：仍为 `dsh-environment-backup/1`，`data/`、`checksums.sha256` 与既有字段语义不变；v0.7.6/v0.7.7 备份无需转换；不新增恢复 CLI/引擎/合并/回滚。

## 0.7.7 — 2026-12-20（同版本纠偏后重新发行）

- **产品边界纠偏**：撤销此前同版本候选未经授权新增的原生恢复 CLI、恢复引擎、数据合并/回滚执行体系（`lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js`、恢复专用测试与文档/界面文案）。Packer 只负责备份；恢复通过自然语言交给目标环境中的 Agent 完成，是唯一正式恢复方式。永久规范写入 `AGENTS.md`、README/README.en 与恢复指南。旧错误候选的资产身份记录在 `evidence/v0.7.7/RELEASE-IDENTITY-initial.json`，历史记录保留不清理；旧 Release/Tag 已按同版本纠偏流程撤回并重建。
- **适配 DSH 0.3.0-rc.4**：`engines.dsh: "0.3.0-rc.4"`（仅声明实际验证的精确版本）；`exports` 增加 `"./package.json"`，修复 0.3.0 客户端模块加载器无法识别 Packer 客户端行、设置页不出现的问题（真实宿主页面 boot 条目已实测出现）。`DSH_HOME` 解析按官方 `resolveDshHome` 处理空白/`~`；`sameOrigin` 仅信任绑定地址或同端口回环别名并校验 Origin/Host 一致（拒绝 DNS rebinding）；`webServer` 服务替换后重新注册路由；安装版本解析支持 Desktop、argv 内嵌 `app.asar` 与非 Desktop 运行时。
- **修复真实灾难恢复暴露的凭据过滤误伤**：`assets/credentials.cjs` 仅在配置/数据区域按文件名识别凭据存储；`node_modules` 内程序文件（`assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs`、cookies/token 相关模块）与 `.md` 记忆文档完整保留；真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除。JSON/YAML 密钥字段清空，支持带引号键与单行流式映射；可解析配置最高 64 MiB 内存脱敏，超过 64 MiB 先流式扫描——命中则排除并记 `large-config-with-secret`，未命中则原样保留并记 `large-config-not-redacted`；脱敏后的 YAML/JSON 重新解析校验，失败即中止。Packer 自身现在可被完整备份并恢复加载。
- **修复 Mnemon 原生运行时缺失**：扫描优先收录 Profile 配置的 `cliPath` 指向的运行时（回退官方 npm 平台包），记录 `source: configured-cli-path`；缺失时写入带重装说明的 `MNEMON_RUNTIME_NOT_CAPTURED` 缺口，不再静默报告完整。
- **新增覆盖完整性审计**：声明插件的 `main`/`module`/`exports`/`dsh.bundle.patch` 入口文件缺失（含通过 `exports` 导出的图标路径；顶层 `icon` 仅作展示元数据）会产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING` 并令 `manifest.coverage.complete=false`（`coverage.audit` 汇总扫描/写入/凭据/跳过计数，写入后按最终凭据处理结果回填并与 `meta/coverage.json` 一致）；UI 对关键缺口显示明确警示。`checksums.sha256` 全部通过只代表已收录字节完整，不代表应备份数据全部收录。
- **修正 DSH 0.3 `workspace.json` 认知**：`index/workspaces.json` 记录 WorkspaceId 键、`pathMatchesKey`、`createdAt/updatedAt`；备份文档与恢复指南更新 `settings.yaml.imported` 与工作区登记结构。
- **进程检测范围化**：同安装 exe 的进程仍保守阻塞；不同安装且不引用目标数据根、目标非默认 home 的无关 DSH 实例不再阻塞隔离备份。
- **恢复指南完善（仅文档）**：`docs/AGENT-RECOVERY.md` 与备份内 `docs/01-restore.md`–`05-limits.md` 指导恢复 Agent 校验完整性与覆盖缺口、识别源/目标版本差异、保护目标现有数据、处理同名文件与结构化数据冲突（SQLite/二进制不做文件级合并）、保留目标凭据/模型配置、处理不兼容插件与缺失运行时、恢复前保护与恢复后实际验证。Packer 不实现这些执行功能。
- **测试**：新增 `v077-compat-test`、`v077-backup-integrity-test`（含 >64 MiB 配置、带引号/流式 YAML）、`v077-scope-test`（产品边界与无恢复 CLI 残留）、`v077-release-consistency-test`（TGZ 与工作树逐文件哈希自检）；扩展 `credentials-test`。真实恢复验收改由独立 Agent 在隔离 Sandbox 中按自然语言指令完成（同版本、v0.7.6 历史备份跨版本、选择性恢复与保留非空目标），证据在 `evidence/v0.7.7/`。
- **文档与界面**：README/README.en、兼容性、恢复指南、备份格式、构建测试、升级回退、清理、来源说明、界面说明与发行说明更新到纠偏后的 v0.7.7；设置页版本与帮助更新为自然语言恢复说明，保持 v0.7.6 冻结布局，不新增恢复按钮或命令。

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
- 新增定向测试 `v074-inode-precision.cjs`（7 checks，合成数据）：折叠编号不再误报、真循环仍拒、合法包链接仍物化、包内链接与链接根仍拒、整树目录枚举完整；同一测试在 0.7.3 上以 `PACKAGE_LINK_CYCLE` 失败，可长期充当回归护栏。详见 [v0.7.4 说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.7.4.md)。
- `dsh-chat-import` 的会话扫描索引（`~/.dsh/dsh-chat-import/scan-cache.json`）不再被当作未知 Home 数据：它以 `scan-cache-v1` 标记（`version` 整数 + `bookmarks` 按来源格式分组且条目含 `entries[]`）证明归属，作为 `captured-plugin-data` 全量采集并记录 owner；真实备份因此不再出现 `HOME_ITEM_UNCLASSIFIED` critical、`recoveryBlocked` 归零。同名但无标记或标记损坏的目录仍进入 `pendingReview` 并保持阻断。
- 独立助手成功路径补上结果卡片重绘：此前轮询循环只在 worker 退出前渲染 `unknown`，`Complete-AssistantView` 的成功分支从不调用 `Update-PackerAssistantState`，导致 ZIP 已成功却停在第 4 步“完整性校验”、显示“结果未确认”。现在成功终态会用已确认的终态记录重绘整张卡片（阶段 5 点亮、结果卡片显示已完成）。
- 新增定向测试 `v074-chat-import-home.cjs`（8 checks，合成数据）：真实标记被归类并采集、无标记/版本错误/`bookmarks` 为数组/条目缺 `entries` 四种情形均仍阻断；未修复代码在同一测试上以断言失败告终。

## 0.7.3 — 2026-11-12

- 修复已知插件 Home 数据被误判：`.dsh-paper-reader`（`@ggboy123/dsh-paper-reader`）、`dsham-move-backup`（`@michengai/dsh-archive-manager`）与 `music`（按 `settings.roots` + `stats.version:2` 识别）现在作为 `captured-plugin-data` 采集，清单新增可选 `pluginHomes`，记录归属、证据、文件数与字节数；新备份不再因这三项报 `HOME_ITEM_UNCLASSIFIED`。
- 旧 /4 归档兼容：规划器把 `pendingReview` 中完整、内容标记匹配的已知插件数据解析为 `pluginData`，恢复到新 Home 的原路径；未识别、不完整或计数不符的条目仍留在 `pending-review/` 并保持阻断。
- 透明记录：计划新增 `coverageReview`，并列显示归档记录的阻断摘要、已归类插件数据与未解决项；不再为了“看起来能恢复”而改写归档自带的 `recoveryBlocked`。
- 安全检查保持：未知顶层目录仍为 `HOME_ITEM_UNCLASSIFIED` critical；插件数据采集失败记为 `PLUGIN_HOME_DATA_INCOMPLETE` critical；`pluginData` 目标必须严格等于 `<新Home>/<name>`，修复规划仍以 `canApply`、critical issue 与 `validatePlan` 共同把关。
- 插件数据不参与 live storage/database/skill 扫描，也不被 memory workspace-ID 重写；恢复后按 `data-only` 落盘。
- 新增定向测试 `v073-plugin-home.cjs`（9 checks，合成数据）；`audit-fix.cjs` 11 checks 保持通过。真实 1.05GB / 43,331 文件归档只读规划把 3 个 `HOME_ITEM_UNCLASSIFIED` 归零，未新增 issue；因归档中浏览器 peer 无法自证与 `react` 传递依赖缺失，仍保留 21 个 critical、`canApply=false`，不执行覆盖式恢复。详见 [v0.7.3 说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.7.3.md)。
- 不改变 recovery/2、/3、/4 格式、verify/commit 门禁与既有安全限制。

## 0.7.2 — 2026-11-12

- 未知 Home 数据保全：白名单外的顶层目录不再只记录不采集，而是作为 `pendingReview` 惰性树采集到 `home-data/<name>/`，清单记录文件数、字节数与跳过项（链接/超大/特殊文件）。`needsReview` 与恢复阻断保持不变；恢复时映射到 `<state>/pending-review/<name>`，不写入新 Home、不激活为运行时状态。
- 覆盖标志一致：`completeWithinDeclaredScope` 计入 `needsReview` 条目，不再与 `coverage.summary.state` 相互矛盾；未分类目录仍报 `HOME_ITEM_UNCLASSIFIED` 并阻断 apply。
- 外部路径识别：`~/`、`%VAR%`、`$env:VAR` 先展开再判定，DSH Home 内路径不误报；相对路径单独报 `RELATIVE_PATH_UNDETERMINED`（非阻断）；键名扩展到 `storage/store/location/output/data/db`。
- 备份目标卷探测：写入 ZIP 前先探测可写性、ACL 与硬链接能力，明确报 `TARGET_VOLUME_NOT_WRITABLE`、`TARGET_VOLUME_NO_ACL`、`TARGET_VOLUME_NO_HARDLINK`，不再只给笼统的 `PRIVATE_ACL_FAILED`；原子提交方式不变。
- 不改变 recovery/2、/3、/4 格式与 verify/commit 门禁，旧 /4 归档（无 `pendingReview`）仍可读取。详见 [v0.7.2 说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.7.2.md)。

## 0.7.1 — 2026-11-09

- 启动及每 24 小时静默清理满 10 天且已安全退役的冷备诊断与历史记录。复用任务锁，按文件句柄拒绝重解析点、硬链接与身份变化，保留不确定的现场和全部归档。详见 [v0.7.1 说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.7.1.md)。

## 0.7.0 — 2026-11-08

- 精确区分浏览器解析器不可用、源码语法无法证明与其他读错误；仍以 HOST_BROWSER_PEER_UNPROVEN 严格拒绝，设置页仅展示白名单原因。
- 设置页与独立助手统一轻量 Motion：140ms 按钮反馈、180ms Tab/页面/状态过渡；保留三页结构、五步流程和真实任务计数，不制造百分比。
- 有限动画只局部重绘，不插值窗口尺寸；减少动态效果、高对比度、隐藏和释放时停止。修正完成步骤勾号对比度及 WPF 焦点边框引起的内容位移。
- 源码对标与许可证审阅见 [本版说明](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.7.0.md)。recovery/2、/3、/4 的格式、严格依赖证明、事务和 verify/commit 门禁保持。
- 通过合成隔离完整恢复和 UI 定向验收；不扩展私人业务恢复、跨设备或真实 DPI 认证。

## 0.6.3 — 2026-11-07

[完整发布说明与历史记录](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.6.3.md)

- **`plugins-local` 分类与保全**：确认为用户本地插件源码区，不是 DSH 运行时路径，也没有 Profile/配置引用。recovery/4 将其源码（排除 `node_modules` 安装产物）采集到 `home-data/plugins-local/`，清单新增可选 `sourceTrees`，记录文件数、字节数、排除项与 `complete`。旧 /4 归档无此字段仍可读取。
- **恢复映射与保真验证**：计划为每个源码树给出 `to=<新Home>/plugins-local`、`activation=data-only`；`apply` 写入后记录文件/字节/摘要，`verify` 重新计算并在不一致时以 `SOURCE_TREE_CHANGED` 拒绝。源码树不参与插件/依赖解析，也不会被改写为配置。采集失败（链接、类型、容量）不阻断整个归档，而是以 `LOCAL_SOURCE_TREE_INCOMPLETE` 关键缺口报告。
- **历史快照保全**：已知 `.dshw-{usage,size,turn}.json.<qualifier>.bak` 采集到 `packages/home-history/`，清单记录 `historicalData` 与 `activation: archive-only`；不依赖 live 文件存在。恢复只保留在事务目录，不写入运行时 Home，不覆盖当前缓存。不可读、链接及异常类型保留 critical 缺口，未知 Home 项仍保守告警。
- **peer 冲突记录核对**：正式归档的 `dsh-rewind-plugin → @deepseek-ai/schemastery ^3.19.0 / 3.18.5` 记录准确，包名无 `@//` 重写；恢复计划仍将其标记为 blocked/critical 并阻止 apply/commit。未修改第三方插件、生产依赖或 peer 声明。
- 不改变 recovery/2、/3 语义，不改变归档格式版本，不放宽 /4 的 verify/commit 门禁，不新增服务、自动清理或 UI 功能。

## 0.6.2 — 2026-11-05（候选，未发布）

[完整发布说明与历史记录](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.6.2.md)

- **Capture state / result closure**: `clientPreferences` is classified as `absent / present-valid / invalid` at the host boundary; `job.json` records only protocol version and state, never the raw body or preference values. Invalid input fails with `CLIENT_PREFERENCE_INVALID`; an absent field still allows a fully readable tree to be archived while keeping `CLIENT_PREFERENCE_NOT_CAPTURED` as a critical coverage gap. No default value is ever substituted to fake a successful capture.
- Add a bounded, code-only `coverageSummary` (max 8 stable codes) to `manifest.coverage`, `onCommitted`, the worker `done` message, `terminal.json`, `ui-result.json` and `readUiOverview()`. `validate()` checks its shape and requires it to be derivable from `coverage.missing` / `coverage.excluded`, so a rewritten manifest cannot claim a clean capture. `completeWithinDeclaredScope` is now computed from `missing.length` instead of hardcoded; `sourceFilesVerified` keeps its original meaning.
- Terminal and history views show 「归档完成；恢复受阻」 plus gap codes for known critical gaps, keep ZIP integrity separate, treat old records without a summary as unknown, and never claim recovery compatibility without a target check. Success integrity criteria are unchanged.
- `migration-plan.cjs` exports `hasUnresolvedCritical`; `canApply`, the `apply` precheck, `verify` and `commit` share the same policy, so a recovery that cannot commit is refused before any state/workspace is written. The migration GUI lists critical blocking codes and no longer labels all blocked/unknown issues as dependency conflicts.
- All four terminal outcomes now report `ui-result.json` write failures truthfully via `Set-PackerRecordDurability`; ZIP integrity and record durability are stated separately.
- Document the canonical recovery/4 independent inspection entry (`assets/migration-cli.cjs inspect`), the strict /2 /3 vs /4 entry difference, archive capacity limits, and a minimal manual uninstall/cleanup procedure. Toolkit `READ-FIRST.txt` is frozen to v0.6.2.
- No change to recovery/2 or /3 semantics, dependency/host/schema analysis, verify/commit gates, archive format, encryption or rollback behaviour. No archive repair interface and no automatic cleanup are added.

## 0.6.1 — 2026-11-05

[完整发布说明与历史记录](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.6.1.md)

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
