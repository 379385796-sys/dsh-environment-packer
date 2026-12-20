# 兼容性与验收边界（v0.7.7）

## 支持范围

| 项 | 状态 |
| --- | --- |
| 平台 | Windows x64 DSH Desktop |
| 目标宿主 | **DSH 0.3.0-rc.4**（`engines.dsh: "0.3.0-rc.4"`，只声明实际验证过的精确版本） |
| 旧宿主运行 | 不再要求支持 DSH 0.2.x 运行 Packer v0.7.7 |
| 历史备份读取 | **支持**恢复 Agent 读取 v0.7.6 在 DSH 0.2.2-rc.5 生成的 `dsh-environment-backup/1` 文件夹 |
| 备份格式 | `dsh-environment-backup/1`（结构化文件夹，与 v0.7.6 相同） |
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

## 未验证 / 已知边界

- 其他物理机器、虚拟机、网络盘或 OneDrive 目标、不同杀毒与 ACL 策略。
- 超大真实环境（数十万文件、单文件数十 GB）的备份耗时；以及恢复时由 Agent 逐文件处理/验证的耗时与中断体验。
- 跨 DSH 大版本的其他未测试组合；当前验收的是 0.2.2-rc.5 备份 → 0.3.0-rc.4 目标。
- 第三方插件私有数据库的**业务可读性**：备份只保证字节完整，不保证跨版本可解析；SQLite/二进制文件不应做文件级合并，冲突时应保留双方原件（由恢复 Agent 执行）。
- 仅按 `engines.dsh` / DSH peer 范围预判插件兼容性；插件在运行时才暴露的 API 不兼容（例如宿主不再导出的子路径）不会被提前修复，仍由宿主报告，需要升级该插件。Packer 不修改第三方插件 `engines`、不创建兼容豁免。
- 历史会话正文、附件、第三方私有库可能含用户曾粘贴的敏感内容；只排除已识别凭据文件与字段。
- 配置脱敏：可解析的 JSON/YAML（≤64 MiB）会字段级清空（含带引号键、单行流式映射），脱敏后重新解析校验；>64 MiB 配置先流式扫描敏感赋值，命中则排除并记 `large-config-with-secret`，未命中则复制并记 `large-config-not-redacted`（`credentials.opaque`）；无法解析且疑似含密钥的配置排除并记录。真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除；`node_modules` 程序文件与文档仅豁免关键词误删。
- 旧 v0.7.6 备份如果在备份时已被旧凭据过滤误删文件（例如 `assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs` 或某篇记忆文档），v0.7.7 能读取备份中现存的数据并说明缺口，但无法恢复不存在的字节；这类备份仍受原始覆盖缺口影响，需要在旧环境重新备份/重装对应插件，或人工补回缺失文件。
- 进程检测无法读取其他进程的环境变量：若用户从另一套 DSH 安装显式设置相同的自定义 `DSH_HOME` 运行且命令行未引用目标路径，Packer 无法将该实例与无关 DSH 区分；执行备份前请手动退出所有可能使用该 `DSH_HOME` 的 DSH 实例。
- 恢复结果取决于恢复 Agent 对备份、目标环境与用户意图的理解及用户授权；Packer 不保证自动合并冲突、不保证跨版本插件可用、不保证第三方私有数据可解析。凭据需用户重新填写。
- 真实 150% DPI 缩放与读屏软件朗读只做组件级模拟，不等于人工验收。
- v0.7.7 没有新增界面截图；界面布局沿用 v0.7.6，仅版本号、帮助说明（自然语言恢复、不提供恢复命令）与覆盖缺口提示文案更新。

## 验收口径

- 逐文件 SHA-256 一致 = 已收录文件的字节与生成时一致。**不**证明来源可信、数据库事务一致，也不证明应备份的数据全部收录或目标环境恢复成功。
- `coverage.complete=true` = 声明范围内未发现关键覆盖缺口（尤其插件运行时入口文件）。恢复后的实际可用性必须通过启动宿主、列出/打开会话、加载插件来证明。
- 恢复验收以独立 Agent 的自然语言恢复结果为准，不以 Packer 是否存在恢复程序为准；冲突项不是失败，分歧必须明确列出。
- 历史验收记录（0.4.x–0.7.6）保留在 [docs/history/](history/) 与各 `RELEASE-*.md` 中，属于历史记录，不代表当前行为。
