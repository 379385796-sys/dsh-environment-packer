# 设计说明（v0.8.4）

> 0.4.2 的冷备份协调设计已归档到 [history/DESIGN-0.4.2.md](history/DESIGN-0.4.2.md)。本文件描述当前架构。

## 产品边界

Packer 负责**环境备份**；**恢复由目标 DSH 中的 Agent 通过自然语言指令完成**，用户保留最终决策权。Packer 不提供恢复 CLI、恢复执行引擎、数据合并/回滚执行系统或恢复按钮。详见 [AGENTS.md](AGENTS.md) 的永久产品规范。

```
旧 DSH ──[Packer 备份]──▶ 备份文件夹 ──[自然语言指令 → 目标 Agent]──▶ 新 DSH
                              ▲
                              └── README / index / docs / 原始数据 / checksums
```

- 备份不加密、不上传、不做云同步；它是本地文件夹，由用户保管。
- 不保存 API Key；不兼容旧 ZIP 环境备份；不提供转换器；目标宿主为 DSH 0.4.0-rc.1（唯一验证过的版本）。
- v0.7.7 曾错误加入的恢复执行体系已通过同版本发行纠偏完整撤销，历史记录与证据保留。

## 模块

```
index.js                 宿主插件：/defaults /cold-backup /open-folder /recover-cold-task
client.js                设置页（备份 / 记录与帮助）
lib/cold-task.js         任务创建、唯一锁、握手、启动独立助手
lib/task-guard.js        操作锁、owner 断言、异常任务恢复
lib/cold-retention.js    退役任务 5 条上限清理
lib/dialog.js            原生文件夹选择与确认窗口
lib/target.js            目标父目录、唯一文件夹名
lib/folder-backup.js     文件夹写入：复制、索引、文档、校验、提交
lib/backup-docs.js       备份内的数据专用 README / docs / index（含 relationships、verification）
lib/compat.js            备份时声明级兼容性（vendored node-semver，与宿主同规则）求值，不执行恢复
vendor/semver.mjs        node-semver 7.8.5 范围求值子集（MIT，附 LICENSE）
lib/ui-overview.js       任务记录的有界投影 + 可打开的备份目录解析
lib/local-package.js     file: 依赖 tgz 审计
bin/cold-window.ps1      独立助手（WPF），持有读租约与 UI 归属
bin/cold-backup.mjs      协调器：等待退出 → worker → 发布终态
bin/*.ps1                进程检测、任务锁、保留期、启动
assets/backup-core.cjs   文件系统安全原语与流式复制
assets/backup-data.cjs   DSH 数据格式读取知识（session / workspace / patch）
assets/backup-scan.cjs   数据发现与清单（域分类、插件数据、运行时文件覆盖审计、未归类项）
assets/credentials.cjs   凭据文件识别与字段级清空（区分程序文件/文档与凭据存储）
AGENTS.md                永久产品规范：Packer 负责备份，Agent 通过自然语言恢复
```

## 冷备份时序

1. `POST /cold-backup`：选父目录 → 生成唯一文件夹名 → 原生确认 → `startColdTask`。
2. `startColdTask`：`active.lock`（唯一）、任务目录、guard、启动 `start-cold.ps1` → `cold-window.ps1`。
3. 助手窗口启动协调器 `cold-backup.mjs --task <dir>`，写 `ui-owner.json`；协调器写 `coordinator-owner.json` 与 `ready.json`，宿主确认后写 `accepted.json`。
4. 用户正常退出 DSH 并在助手确认；协调器依据 `cold-processes.ps1` 判断相关写入者全部退出且静默 3 秒。
5. worker（`worker_threads`）调用 `createFolderBackup`：扫描 → 请求助手对源文件持读租约 → 复制 → 生成文档与索引 → 逐文件重新校验 → 重命名提交。
6. 协调器写 `terminal.json` 并退役锁；助手读终态，写 `ui-result.json`，展示结果。

任何阶段失败都会写明确错误码；未完成目录不会被当作有效备份，也不会被发布。

## 为什么是文件夹

| 旧（ZIP） | 新（文件夹） |
| --- | --- |
| 需要解压才能看 | 直接读 |
| 归档级容量上限（128 MiB / 2 GiB / 6 万条目） | 无归档上限，流式复制 |
| 需要恢复器解释结构 | `README` + `index` 让 Agent 自解释 |
| 恢复流程固化在代码里 | 恢复策略由 Agent 按本机情况决定 |
| 单文件损坏影响整包 | 单文件损坏只影响该文件，校验可定位 |

## 安全设计

- 路径：目标必须是绝对路径、父目录存在、拒绝重解析点、禁止写入源树内部。插件元数据同样按不可信输入处理：依赖包名须符合 npm 包名格式；`dsh.bundle.patch` 只读取插件包目录内的普通 `.yml/.yaml` 文件，拒绝 `..` 穿越、绝对路径、包外路径、符号链接与超大文件。
- 提交：临时目录 + 重命名；目标已存在即失败，从不覆盖。
- 数据：拒绝符号链接（`node_modules` 包根链接除外，物化后记录）；拒绝循环链接；源文件在复制前后比对身份、大小与时间戳。
- 凭据：文件级排除仅针对配置/数据区的凭据存储（含 `.bak` 副本），`node_modules` 程序与 `.md` 记忆文档不按关键词误删；字段级清空时路径式字段名按段匹配；`@scope/name` 包名键仅在确认的 lockfile 或 `package.json` 依赖声明上下文中且值为依赖说明符/嵌套依赖映射时保留；配置副本与原件一样脱敏并重新解析校验；无法安全改写的文件记录为 gap。
- 恢复：不属于 Packer 职责。备份内的 `docs/` 恢复指南、Manifest/coverage 与索引供目标 Agent 按自然语言授权自行分析、保护目标、处理冲突并验证。
- Agent 层（v0.8.0）：根 README 是数据专用入口；`index/plugins.json`、`workspaces.json`、`sessions.json` 提供兼容性/源启用状态（`inSourceBundles`/`sourceActivation`）/归属/异常等事实；`index/relationships.json` 给出可选关联文件范围；`index/verification.json` 给出恢复后验证断言。它们只是备份数据与断言，不执行恢复。
- 进程：按目标安装 exe 与引用目标根判定写入者，无关安装的 DSH 不阻塞；同安装实例仍保守阻塞。
- 任务：唯一锁 + 进程身份 + owner 文件；异常退出只能由受保护的恢复流程退役。

## 与旧版的关系

v0.7.5 的恢复侧实现（迁移引擎、迁移计划、宿主证据、恢复 WPF 页、恢复启动器、旧归档读取）已删除。它们承载的技术知识保留在 [AGENT-RECOVERY.md](AGENT-RECOVERY.md) 与每个备份文件夹的 `docs/` 中，而不是留在代码里。

## v0.8.1 补充

- 界面按两份已确认 HTML 设计稿重做：插件页面「备份 / 记录与帮助」与独立备份助手五阶段界面；设置页取消独立主题与「切换主题」按钮，统一跟随 DSH 宿主主题/皮肤 CSS 变量并实时响应变化（独立离线助手保留自身浅色/深色切换），克制的动效语言保持不变。
- 备份前只读预检（`lib/preflight.js`）：v0.8.4 起改为毫秒级轻量只读准备——仅做路径/重解析点/可写性/目录冲突/`statfs` 可用空间检查、目录枚举级会话文件计数与顶层凭据提示；不再调用 `SCAN.inventory` 全量盘点、不读会话正文、不计算哈希，已移除 Worker 线程与队列框架；预计大小、文件数与分类容量留待正式备份完整盘点统计（界面如实显示「未知」）。预检不占用全局 `busy` 锁，相同并发请求仅在飞行中合并、不缓存结果；只读不写、未知不编造、阻断与警告分离。
- 正式备份的格式、Manifest、索引、校验、凭据过滤与冷备份安全机制保持不变；恢复仍只由目标 Agent 按自然语言执行。

## v0.8.2 补充

- 历史记录以最近 5 次为唯一常规保留策略（成功、失败、取消均计入），不再沿用 10 天过期淘汰；`lib/ui-overview.js` 显示上限同步为 5 条。
- `bin/cold-retention.ps1` 复用既有 `operation.guard` + `RetentionHandle` 安全清理机制，修正旧 ZIP 格式遗留的 `.zip` 扩展名校验以支持 v0.7.6+ 文件夹目标；活动、异常或无法证明安全删除的任务目录继续保守保留，实际备份文件夹不参与删除。
- 保留启动与每 24 小时检查，并在任务结束后宿主观察到无活动锁时通过既有 `pruneRetiredTasks` 做尽力异步收敛，不干扰任务锁与宿主生命周期。
