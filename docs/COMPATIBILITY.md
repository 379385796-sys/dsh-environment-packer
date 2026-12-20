# 兼容性与验收边界（v0.7.7）

## 支持范围

| 项 | 状态 |
| --- | --- |
| 平台 | Windows x64 DSH Desktop |
| 目标宿主 | **DSH 0.3.0-rc.4**（`engines.dsh: >=0.3.0-rc.4 <0.4.0-0`） |
| 旧宿主运行 | 不再要求支持 DSH 0.2.x 运行 Packer v0.7.7 |
| 历史备份读取 | **支持** v0.7.6 在 DSH 0.2.2-rc.5 生成的 `dsh-environment-backup/1` 文件夹（只读恢复与恢复 CLI） |
| 备份格式 | `dsh-environment-backup/1`（结构化文件夹，与 v0.7.6 相同） |
| 旧版 ZIP 环境备份 | **不兼容**，不提供转换器 |
| 恢复主体 | 目标 DSH 中的 Agent，或退出 DSH 后运行的 Packer 恢复 CLI（`bin/restore.mjs`） |

## 采集范围

**包含**：选定 Profile 全树（`node_modules` 物化，`.pnpm` 虚拟库不重复收录；不再按文件名关键词误删程序文件）、`DSH_HOME` 用户数据（`sessions`、`storages`、`memory`、`skills`、`attachments`、`AGENTS.md`、`dsh-market`、`rewind-snapshots`、`models` 等）、已识别的工作区 `AGENTS.md` 与 skills、外部 memory/skills/agents 数据根、插件文件、`file:` 依赖原始 tgz、原生 Mnemon 运行时（优先取 Profile 配置的 `cliPath`）、未归类 Home 数据（惰性 `data/inbox/`）。

**不包含**：API Key 与已识别凭据、工作区工程源码、DSH 安装程序与运行时、缓存/日志/遥测、其他 Profile、Windows ACL/所有者/硬链接/时间戳/NTFS ADS。

## v0.7.7 已完成的验收

- **DSH 0.3.0-rc.4 宿主兼容**：`exports` 增加 `./package.json`，真实宿主页面出现 `dsh-environment-packer` 客户端 boot 条目；设置路由、客户端模块、`/plugins/.../client.js` 资源、profile/会话/工作区格式、`DSH_HOME` 规范化、`sameOrigin` 别名、webServer 实例替换、安装版本解析均经测试或在隔离 0.3.0-rc.4 沙箱宿主中实测加载。
- **真实事故缺陷回归**：`node_modules` 中 `assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs`、cookies/token 相关程序文件及 `.md` 记忆文档不再被凭据过滤误排除；Packer 自身备份后可完整恢复并加载；Mnemon 原生运行时从配置 `cliPath` 收录。
- **覆盖完整性**：声明插件的入口/导出文件缺失会生成关键缺口 `PLUGIN_RUNTIME_FILE_MISSING` 并令 `coverage.complete=false`；读取/跳过/凭据排除/脱敏均有记录；脱敏后 YAML/JSON 重新解析校验。
- **恢复合并与数据保护**（合成环境，真实恢复 CLI/库链路）：同版本完整恢复、v0.7.6 历史备份跨版本（0.2.2-rc.5 → 0.3.0-rc.4）恢复、非空目标合并、同名文件/插件包版本/SQLite 文件冲突保留双方原件、目标独有数据保留、`workspace.json`（WorkspaceId 键）与归档/固定集合合并、工作区路径映射与会话 cwd/projectKey 重写、不兼容插件隔离且不阻断宿主启动。
- **凭据保护**：合成假 Key 不进入备份；目标原有 `.credentials.yaml` 与已有密钥字段不被空值覆盖；备份原件不变；恢复报告不含密钥值。
- **失败与中断**：写入中途注入失败自动回滚到字节一致；进程强杀留下的未完成事务在下次恢复前自动回滚；磁盘剩余空间不足在写入前以 `TARGET_VOLUME_FULL` 拒绝；文件独占占用返回 `TARGET_FILE_LOCKED`；目标类型冲突/重解析点/目标位于备份内/恶意备份路径在规划或写入阶段安全失败；目标链接包目录（如 pnpm junction）不被写入，保留目标并报告冲突。
- **真实宿主链路**：隔离 DSH 0.3.0-rc.4 沙箱中安装 TGZ → 合成环境备份 → 恢复 CLI 写入独立目标 → 启动沙箱宿主 → 恢复的 Packer 0.7.7 路由与设置页 boot 条目、烟雾插件路由、会话 `listSessions`/`readSession` 实际可用、旧不兼容插件未被导入；正式 DSH 进程不被干扰。
- **进程检测**：同一安装 exe 的进程仍阻塞；不同安装且不引用目标根、目标非默认 home 的无关 DSH 进程不阻塞（保障正式 DSH 在测试期间保持运行）。

## 未验证 / 已知边界

- 其他物理机器、虚拟机、网络盘或 OneDrive 目标、不同杀毒与 ACL 策略。
- 超大真实环境（数十万文件、单文件数十 GB）的恢复耗时与中断体验（恢复逐文件快照并重读校验，I/O 约为写入量的数倍）。
- 跨 DSH 大版本的其他未测试组合；当前只验收 0.2.2-rc.5 → 0.3.0-rc.4 用户数据与兼容插件恢复。
- 第三方插件私有数据库的**业务可读性**：备份与恢复保证字节完整，不保证跨版本可解析；SQLite/二进制文件不做字段级合并，冲突时保留双方原件。
- 仅按 `engines.dsh` / DSH peer 范围预判插件兼容性；插件在运行时才暴露的 API 不兼容（例如宿主不再导出的子路径）不会被提前修复，仍由宿主报告，需要升级该插件。
- 历史会话正文、附件、第三方私有库可能含用户曾粘贴的敏感内容；只排除已识别凭据文件与字段。
- 配置脱敏：可解析的 JSON/YAML（≤64 MiB）会字段级清空（含带引号键、单行流式映射），脱敏后重新解析校验；>64 MiB 配置先流式扫描敏感赋值，命中则排除并记 `large-config-with-secret`，未命中则复制并记 `large-config-not-redacted`（`credentials.opaque`）；无法解析且疑似含密钥的配置排除并记录。真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除；`node_modules` 程序文件与文档仅豁免关键词误删。
- 旧 v0.7.6 备份如果在备份时已被旧凭据过滤误删文件（例如 `assets/credentials.cjs`、`lib/webdav-secret.js`、`token.mjs` 或某篇记忆文档），v0.7.7 能安全读取并恢复备份中现存的数据，但无法恢复不存在的字节；这类备份仍受原始覆盖缺口影响，需要在旧环境重新备份/重装对应插件，或人工补回缺失文件。
- 恢复 CLI 需要 Node.js 22+ 执行环境；DSH 0.3 自带运行时为 Node 24，但未保证在系统 PATH 中，使用前需确保 `node` 可用（或显式调用 DSH 运行时目录的 node）。
- 进程占用检测无法读取其他进程的环境变量：若用户从另一套 DSH 安装显式设置相同的自定义 `DSH_HOME` 运行且命令行未引用目标路径，Packer 无法将该实例与无关 DSH 区分；执行备份/恢复前请手动退出所有可能使用该 `DSH_HOME` 的 DSH 实例。
- 恢复失败后的回滚若因文件占用/权限未完成，目标会保留 `rollback-failed` 事务；后续恢复在回滚成功前会以 `RESTORE_RECOVERY_INCOMPLETE` 拒绝继续写入，解除占用/权限后再次 `--recover` 或 `--apply` 会重试回滚。恢复 CLI 的 `--apply`/`--recover` 需提供 `--app-root` 或 `--runtime`（或显式 `--force` 跳过进程检查）以确定目标宿主可执行文件。
- 恢复只处理 Windows x64 路径语义与本机路径映射；跨机器盘符/目录变化需显式 `--workspace-map`。
- 真实 150% DPI 缩放与读屏软件朗读只做组件级模拟，不等于人工验收。
- v0.7.7 没有新增界面截图；界面布局沿用 v0.7.6，仅版本号、帮助与覆盖缺口提示文案更新。

## 验收口径

- 逐文件 SHA-256 一致 = 文件字节与生成时一致。**不**证明来源可信、数据库事务一致或业务可用。
- `coverage.complete=true` = 声明范围内未发现关键覆盖缺口（尤其插件运行时入口文件）。**不**等于目标环境恢复成功。
- 恢复报告的 `verification`：所有写入文件重读并比对 SHA-256（强制）；本引擎合并/改写的 `package.json`、`cordis.patch.yml`、`workspace.json` 结构解析失败会中止并回滚（强制）；从备份原样复制且哈希一致的第三方 JSON/YAML/会话若源文件本身无法严格解析，仅记录 `RESTORED_JSON_NOT_PARSEABLE` / `RESTORED_YAML_NOT_PARSEABLE` / `RESTORED_SESSION_NOT_DECODABLE` 警告，不改变源字节；冲突项不是失败，分歧会明确列出。
- 恢复效果还取决于目标 DSH 版本与第三方插件兼容性；不确定项应暂停并询问用户。
- 历史验收记录（0.4.x–0.7.6）保留在 [docs/history/](history/) 与各 `RELEASE-*.md` 中，属于历史记录，不代表当前行为。
