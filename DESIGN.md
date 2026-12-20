# 设计说明（v0.7.7）

> 0.4.2 的冷备份协调设计已归档到 [history/DESIGN-0.4.2.md](history/DESIGN-0.4.2.md)。本文件描述当前架构。

## 产品边界

Packer 负责**环境备份**，并提供**退出宿主后运行的安全恢复 CLI**；目标 DSH 中的 Agent 仍可按文档手工恢复，用户保留最终决策权。

```
旧 DSH ──[Packer 备份]──▶ 备份文件夹 ──[Packer restore CLI / 目标 Agent]──▶ 新 DSH
                              ▲
                              └── README / index / docs / 原始数据 / checksums
```

- v0.7.7 不新增设置页恢复按钮：恢复 CLI 在 DSH 完全退出后运行，避免宿主运行时改写自身存储。
- 备份不加密、不上传、不做云同步；它是本地文件夹，由用户保管。
- 不保存 API Key；不兼容旧 ZIP 环境备份；不提供转换器；目标宿主为 DSH 0.3.0-rc.4。

## 模块

```
index.js                 宿主插件：/defaults /cold-backup /open-folder /recover-cold-task
client.js                设置页（备份 / 备份记录 / 使用帮助）
lib/cold-task.js         任务创建、唯一锁、握手、启动独立助手
lib/task-guard.js        操作锁、owner 断言、异常任务恢复
lib/cold-retention.js    退役任务保留期清理
lib/dialog.js            原生文件夹选择与确认窗口
lib/target.js            目标父目录、唯一文件夹名
lib/folder-backup.js     文件夹写入：复制、索引、文档、校验、提交
lib/backup-docs.js       备份内的 README / docs / index / manifest 文案
lib/ui-overview.js       任务记录的有界投影 + 可打开的备份目录解析
lib/local-package.js     file: 依赖 tgz 审计
bin/cold-window.ps1      独立助手（WPF），持有读租约与 UI 归属
bin/cold-backup.mjs      协调器：等待退出 → worker → 发布终态
bin/*.ps1                进程检测、任务锁、保留期、启动
assets/backup-core.cjs   文件系统安全原语与流式复制
assets/backup-data.cjs   DSH 数据格式读取知识（session / workspace / patch）
assets/backup-scan.cjs   数据发现与清单（域分类、插件数据、运行时文件覆盖审计、未归类项）
assets/credentials.cjs   凭据文件识别与字段级清空（区分程序文件/文档与凭据存储）
lib/restore.js           恢复引擎：校验、合并计划、冲突保留、插件兼容隔离、快照/日志/回滚
lib/semver-lite.js       engines.dsh / DSH peer 范围判定（includePrerelease 语义）
bin/restore.mjs          恢复 CLI（默认只读预演，--apply 写入）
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

- 路径：目标必须是绝对路径、父目录存在、拒绝重解析点、禁止写入源树内部。
- 提交：临时目录 + 重命名；目标已存在即失败，从不覆盖。
- 数据：拒绝符号链接（`node_modules` 包根链接除外，物化后记录）；拒绝循环链接；源文件在复制前后比对身份、大小与时间戳。
- 凭据：文件级排除仅针对配置/数据区的凭据存储，`node_modules` 程序与 `.md` 记忆文档不按关键词误删；字段级清空并重新解析校验；无法安全改写的文件记录为 gap。
- 恢复：目标原有不同文件不覆盖，备份副本另存冲突目录；JSON/YAML/workspace 登记结构化合并（目标优先）；不兼容插件不启用但保留文件/依赖/配置；逐文件快照 + 事务日志，失败/中断回滚。
- 进程：按目标安装 exe 与引用目标根判定写入者，无关安装的 DSH 不阻塞；同安装实例仍保守阻塞。
- 任务：唯一锁 + 进程身份 + owner 文件；异常退出只能由受保护的恢复流程退役。

## 与旧版的关系

v0.7.5 的恢复侧实现（迁移引擎、迁移计划、宿主证据、恢复 WPF 页、恢复启动器、旧归档读取）已删除。它们承载的技术知识保留在 [AGENT-RECOVERY.md](AGENT-RECOVERY.md) 与每个备份文件夹的 `docs/` 中，而不是留在代码里。
