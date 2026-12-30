# 兼容性与验收边界（v0.8.4）

## 支持范围

| 项 | 状态 |
| --- | --- |
| 平台 | Windows x64 DSH Desktop |
| 目标宿主 | **DSH 0.4.0-rc.1**（`engines.dsh: "0.4.0-rc.1"`，只声明实际验证过的精确版本） |
| 旧宿主运行 | 不要求支持 DSH 0.2.x 运行 Packer v0.8.1 |
| 历史备份读取 | **支持**恢复 Agent 读取 v0.7.6 / v0.7.7 生成的 `dsh-environment-backup/1` 文件夹（含 v0.7.6 在 DSH 0.2.2-rc.5 上的历史备份） |
| 备份格式 | `dsh-environment-backup/1`（结构化文件夹，与 v0.7.6 / v0.7.7 相同；v0.8.0 仅增加向后兼容的附加索引） |
| 旧版 ZIP 环境备份 | **不兼容**，不提供转换器 |
| 恢复方式 | **唯一正式方式：自然语言 + 目标环境中的 Agent。** Packer 只生成备份；不提供恢复 CLI、恢复执行引擎、数据合并/回滚执行系统或一键恢复按钮 |

## 产品边界（永久）

**Packer 负责备份，Agent 通过自然语言指令负责恢复。** 用户只需提供备份位置并用自然语言说明需求；恢复 Agent 读取 `manifest.json`、`checksums.sha256`、`index/`、`meta/coverage.json` 与 `docs/01-restore.md`–`05-limits.md`（以及仓库的 `docs/AGENT-RECOVERY.md`），自行分析目标环境、制定恢复策略、处理版本差异与冲突并在授权范围内验证。支持完整恢复、选择性恢复、跨版本恢复、保留现有数据及其他个性化要求。不得要求用户学习或调用 Packer 专用恢复命令。完整规范见 [AGENTS.md](../AGENTS.md)。

## 采集范围

**包含**：选定 Profile 全树（`node_modules` 物化，`.pnpm` 虚拟库不重复收录；不再按文件名关键词误删程序文件）、`DSH_HOME` 用户数据（`sessions`、`storages`、`memory`、`skills`、`attachments`、`AGENTS.md`、`dsh-market`、`rewind-snapshots`、`models` 等）、已识别的工作区 `AGENTS.md` 与 skills、外部 memory/skills/agents 数据根、插件文件、`file:` 依赖原始 tgz、原生 Mnemon 运行时（优先取 Profile 配置的 `cliPath`）、未归类 Home 数据（惰性 `data/inbox/`）。

**不包含**：API Key 与已识别凭据、工作区工程源码、DSH 安装程序与运行时、缓存/日志/遥测、其他 Profile、Windows ACL/所有者/硬链接/时间戳/NTFS ADS。

## v0.7.7 已完成的验收（备份侧）

- **DSH 0.3.0-rc.4 宿主兼容**：`exports` 增加 `./package.json`，真实宿主页面出现 `dsh-environment-packer` 客户端 boot 条目与可加载的客户端 bundle；设置路由 `/plugins/dsh-environment-packer/defaults` 返回 200 且 `version=0.7.7`、`dshVersion=0.3.0-rc.4`；`DSH_HOME` 规范化（空白/`~`）、`sameOrigin`（仅信任绑定地址或同端口回环别名，拒绝 DNS rebinding）、`webServer` 实例替换重注册、安装版本解析（Desktop / argv 内嵌 `app.asar` / 非 Desktop）均有回归测试或在隔离 0.3.0-rc.4 沙箱宿主中实测。
- **真实事故缺陷回归**：`node_modules` 中 `assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs`、cookies/token 相关程序文件及 `.md` 记忆文档不再被凭据过滤误排除；Packer 自身备份后可完整还原并加载；Mnemon 原生运行时从配置 `cliPath` 收录。
- **覆盖完整性**：声明插件的 `main`/`module`/`exports`/`dsh.bundle.patch` 入口文件缺失（以及通过 `exports` 导出的图标路径缺失）会产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING` 并令 `manifest.coverage.complete=false`；顶层 `icon` 元数据仅用于展示，不参与关键缺口判定。读取/跳过/凭据排除/脱敏/opaque 均有记录；脱敏后的 YAML/JSON 重新解析校验，失败即中止备份。
- **凭据保护**（合成数据）：真实凭据存储即使位于 `node_modules` 下仍排除；普通程序文件、文档、未知扩展名数据不被关键词误删；合成假 Key 不进入备份；脱敏后的配置结构有效；`meta/coverage.json` 记录每一处排除、脱敏与 opaque。
- **备份可靠性**（合成故障注入）：中断清理、目标已存在不覆盖、路径越界/重解析点拒绝、读取失败/占用报告、磁盘不足明确失败、Manifest/checksums 重算一致、插件的运行时缺口明确警告。
- **历史备份格式**：可读取 v0.7.6 在 DSH 0.2.2-rc.5 生成的 `dsh-environment-backup/1`（缺少 `coverage.complete` 等新字段时按旧格式容错读取）。
- **进程检测范围化**：同一安装 exe 的进程仍保守阻塞；不同安装且不引用目标数据根、目标非默认 home 的无关 DSH 进程不阻塞（保障正式 DSH 在测试期间不被当成写入者）。
- **独立 Agent 自然语言恢复验证**（见 `evidence/v0.7.7/`）：由未参与开发的独立 Agent 只凭备份文件夹、恢复指南与自然语言指令，在隔离沙箱中完成 A 同版本恢复、B v0.7.6 历史备份跨版本恢复、C 选择性恢复与保留非空目标数据；随后启动沙箱宿主验证 Packer 路由/客户端、兼容插件、会话实际读取、不兼容插件未被加载、目标独有数据与现有凭据保留。恢复过程中的临时脚本只属于测试，不属于 Packer。

## v0.8.0 新增验收（备份侧）

- **Agent 导航层**：根 `README.md` 数据专用入口；`index/plugins.json` 声明级兼容性（vendored node-semver 7.8.5、`includePrerelease`、`engines.dsh` 优先）、`inSourceBundles` / `sourceActivation` / `runtimeGap` / `unresolvedPatchEntries`；`index/workspaces.json` 的 `keyKind` / 归档固定 ID / 源路径存在性；`index/sessions.json` 的标题（仅 DSH 保存的标题）、归属、归档/固定与事件数；`index/relationships.json` 与 `index/verification.json` 的断言（含 `not-bundled-not-enabled`）。
- **真实宿主与真实环境备份（Phase III 候选，255,026 字节 / `90cd4997…`）**：在 DSH 0.3.0-rc.4 真实宿主临时安装并验证 `/plugins/dsh-environment-packer/defaults` 返回 `version=0.8.0`、客户端 boot 条目与页面显示；在含 20 个声明插件、25 个会话的真实环境生成 25,170 文件 / 732,021,073 字节备份，25,171 行校验全部通过，`coverage.complete=true`，20 个插件安装文件 0 缺失，1 个非关键缺口，真实密钥值扫描 0 命中；测试后正式环境已还原。
- **20 插件 Agent 对照（脱敏夹具）**：v0.7.7 两次均把 `dsh-chat-import` 误判为不兼容（10/12），v0.8.0 两次均 12/12；工具调用 19/29 次 vs 35/47 次；导航层由 67.8KB 增至 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%，以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径。该实验为单模型、合成夹具，存在方差，不构成对所有 Agent 或恢复任务的效率保证。
- **最终候选隔离验收**：Node 回归 18 项（含容量测试 62,128 文件 / 约 2.18 GiB / 819.8s）与 PowerShell 助手 UI 回归 6 项全部通过；Phase II 隔离环境中的独立 Agent 自然语言恢复验证通过（30/30 检查）。
- **验证边界**：最终候选未重新在真实宿主中安装或重跑真实环境备份；冷备份助手的完整人工点击链路未执行（仅组件/视图/任务锁/租约测试）。

## 未验证 / 已知边界

- 其他物理机器、虚拟机、网络盘或 OneDrive 目标、不同杀毒与 ACL 策略。
- 超大真实环境（数十万文件、单文件数十 GB）的备份耗时；以及恢复时由 Agent 逐文件处理/验证的耗时与中断体验。
- 跨 DSH 大版本的其他未测试组合；当前宿主为 DSH 0.4.0-rc.1，历史备份（0.2.2-rc.5 / 0.3.0-rc.4 生成）的跨版本恢复仍由目标 Agent 按实际数据判断。
- 第三方插件私有数据库的**业务可读性**：备份只保证字节完整，不保证跨版本可解析；SQLite/二进制文件不应做文件级合并，冲突时应保留双方原件（由恢复 Agent 执行）。
- 仅按 `engines.dsh` / DSH peer 范围做声明级兼容预判，不代表运行时 API 兼容，也不代表目标 DSH 版本兼容；`enginesNode` 需在目标侧核对。插件在运行时才暴露的 API 不兼容（例如宿主不再导出的子路径）不会被提前修复，仍由宿主报告，需要升级该插件。Packer 不修改第三方插件 `engines`、不创建兼容豁免。
- 导航层（数据专用 README、增强索引、关系/验证索引与文档）在真实 20 插件环境中合计约 67.8KB → 140.0KB（+106.6%），绝对增加约 72.2KB，仅相当于约 732MB 实际备份体积的 0.01%：以较小存储开销换取更丰富的结构化信息与更直接的 Agent 导航路径；现有研究不保证所有 Agent 或恢复任务均获得性能提升。
- 历史会话正文、附件、第三方私有库可能含用户曾粘贴的敏感内容；只排除已识别凭据文件与字段。
- 配置脱敏：可解析的 JSON/YAML（≤64 MiB）会字段级清空（含带引号键、单行流式映射），脱敏后重新解析校验；>64 MiB 配置先流式扫描敏感赋值，命中则排除并记 `large-config-with-secret`，未命中则复制并记 `large-config-not-redacted`（`credentials.opaque`）；无法解析且疑似含密钥的配置排除并记录。真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等，含 `.bak`/`.bak-*`/`.bak.*` 副本）即使位于 `node_modules` 下仍排除；`node_modules` 程序文件与文档仅豁免关键词误删。路径式字段名按段匹配；`@scope/name` 包名键只在确认的 lockfile（含 `.bak`）或 `package.json` 依赖声明中、且值为依赖说明符/嵌套依赖映射时保留，属依赖语义信任边界；不是通用密钥扫描器，不扫描会话正文、附件或二进制。
- 旧 v0.7.6 备份如果在备份时已被旧凭据过滤误删文件（例如 `assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs` 或某篇记忆文档），v0.7.7 能读取备份中现存的数据并说明缺口，但无法恢复不存在的字节；这类备份仍受原始覆盖缺口影响，需要在旧环境重新备份/重装对应插件，或人工补回缺失文件。
- 进程检测无法读取其他进程的环境变量：若用户从另一套 DSH 安装显式设置相同的自定义 `DSH_HOME` 运行且命令行未引用目标路径，Packer 无法将该实例与无关 DSH 区分；执行备份前请手动退出所有可能使用该 `DSH_HOME` 的 DSH 实例。
- 恢复结果取决于恢复 Agent 对备份、目标环境与用户意图的理解及用户授权；Packer 不保证自动合并冲突、不保证跨版本插件可用、不保证第三方私有数据可解析。凭据需用户重新填写。
- 真实 150% DPI 缩放与读屏软件朗读只做组件级模拟，不等于人工验收。
- v0.8.0 没有新增界面截图；界面布局沿用 v0.7.6，v0.7.7 / v0.8.0 仅更新版本号、帮助说明（自然语言恢复、不提供恢复命令）与覆盖缺口提示文案。

## 验收口径

- 逐文件 SHA-256 一致 = 已收录文件的字节与生成时一致。**不**证明来源可信、数据库事务一致，也不证明应备份的数据全部收录或目标环境恢复成功。
- `coverage.complete=true` = 声明范围内未发现关键覆盖缺口（尤其插件运行时入口文件）。恢复后的实际可用性必须通过启动宿主、列出/打开会话、加载插件来证明。
- 恢复验收以独立 Agent 的自然语言恢复结果为准，不以 Packer 是否存在恢复程序为准；冲突项不是失败，分歧必须明确列出。
- 历史验收记录（0.4.x–0.7.6）保留在 [docs/history/](https://github.com/379385796-sys/dsh-environment-packer/tree/main/docs/history) 与各 `RELEASE-*.md` 中，属于历史记录，不代表当前行为。

## v0.8.4 维护说明

- v0.8.4 为性能与主题维护版本（Performance & Theme Fix）：仅修改备份前只读预检机制、路由预检锁隔离与设置页宿主主题适配；`engines.dsh` 继续保持 `0.4.0-rc.1`，不做 rc.2 或 0.4.1 Alpha 兼容声明。备份格式、正式全量盘点、凭据保护、逐文件 SHA-256 与覆盖审计完全不变。

## v0.8.3 兼容性说明

- 目标宿主由 DSH 0.3.0-rc.4 升级为 **DSH 0.4.0-rc.1**（`engines.dsh: "0.4.0-rc.1"`）；与宿主 `dsh-app-boot` 的 `semver.satisfies(..., { includePrerelease: true })` 判定一致，RC  SemVer 精确匹配。不要求继续兼容 DSH 0.3.0-rc.4 或更早版本。
- 实测宿主核心数据契约保持不变：会话仍为 v4 JSONL（`.jsonl.zstd`）位于 `$DSH_HOME/sessions`，存储域仍位于 `$DSH_HOME/storages`，用户设置仍在 Profile `cordis.patch.yml` / `cordis.patch.yml`，工作区登记 `storages/workspace.json` 的 `tables.workspaces` 结构不变，`webServer` 服务名、`getOrigin()`、`webserver/index-inject` 与 `prefix` 路由、客户端模块加载与 `dsh.client` 声明、`resolveDshHome` 均保持兼容。
- DSH 0.4.0-rc.1 新增的 XDG 分类目录（`config` / `data` / `state` / `cache` / `backup`）、可选 SQLite 会话持久化、SQLite 会话搜索缓存及插件 Home 目录（如 `memory-vector`、`roleplay-lab`、`sessions-archive-E-AGENT`）沿用既有扫描策略：`cache` 作为运行时缓存省略，其它未知 Home 条目完整采集至惰性 `data/inbox/` 并标记待审，不会丢失数据也不会自动激活；现有 Agent 恢复指南与备份格式 `dsh-environment-backup/1` 不变。
- 备份格式、Manifest/索引/逐文件 SHA-256、凭据排除与字段脱敏、覆盖完整性审计、冷备份安全边界、Agent 恢复协议及界面交互均不改变。

## v0.8.2 兼容性说明

- v0.8.2 为最小化维护更新：历史备份记录仅保留最近 5 次（成功、失败、取消均计入），「记录与帮助」显示上限同步为 5 条；不再因超过 10 天而淘汰最近 5 条记录。
- 升级后已有超过 5 条的历史任务记录会在启动检查、任务结束后的尽力检查或每 24 小时定期检查中安全收敛至最近 5 条；活动、异常或无法证明安全删除的任务目录继续保守保留。实际备份文件夹、Profile、会话、其他插件与配置不受影响。
- 备份格式仍为 `dsh-environment-backup/1`，Manifest/索引/校验/凭据策略/Agent 恢复协议与冷备份安全边界均不变；历史 v0.7.6–v0.8.1 备份无需转换，目标宿主仍为 DSH 0.3.0-rc.4。

## v0.8.1 兼容性说明

- v0.8.1 为统一备份体验更新：全新插件页面与独立备份助手、备份前只读预检与范围预览、交互动效与界面稳定性修复；备份格式仍为 `dsh-environment-backup/1`，Manifest/索引/校验/凭据策略/Agent 恢复协议不变；历史 v0.7.6–v0.8.0 备份无需转换。
- 目标宿主仍为 DSH 0.3.0-rc.4（`engines.dsh: "0.3.0-rc.4"`）；文件选择器改用 Windows `IFileOpenDialog`，因此文件夹选择仍需 Windows 交互桌面。
- 预检只读、不创建备份文件夹；正式备份仍由独立冷备份助手在确认所有 DSH 实例退出后重新执行正式检查。v0.8.4 起预检改为轻量准备操作：仅执行路径/重解析点/可写性/目录冲突与 `statfs` 可用空间检查、目录名级会话计数（有目录数硬上限，超限显示未知）与 Home 顶层凭据提示，不再执行正式全量盘点、文件哈希或会话内容解析，也不使用 Worker 线程或后台队列。预计大小与文件数在预检阶段标记为「未知」，留待正式备份统计；预检不占用路由全局 `busy` 锁。宿主兼容性仍仅为 `0.4.0-rc.1`。
- 发行包仅收录运行代码、独立助手、Agent 恢复指南、格式/安全/兼容/升级回退文档、README/CHANGELOG/LICENSE、本版本发行说明与第三方许可证；历史发行说明、开发测试文档、设计过程文档与构建工具仅在 GitHub 仓库保留。
- 已知遗留（未修改，计划后续版本专项处理）：本地 `file:` 源包的静态审计（`lib/local-package.js#inspectTgz`）对所有 `credentials.*` 文件名记录 `tar-entry-sensitive`，包括本插件自身的 `assets/credentials.cjs`。该提示不影响安装、备份写入与恢复，仅在本地源包备份的 `index/plugins.json` 中留下误报审计项；未放宽或删除任何安全校验规则。
- v0.8.1 已通过自动化回归与隔离 DSH 0.3.0-rc.4 宿主安装加载验证，并完成真实环境人工验收。
