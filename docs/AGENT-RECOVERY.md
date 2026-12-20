# Agent 恢复指南（v0.7.7）

本文件面向**目标 DSH 中的 Agent**，也面向维护 Packer 的人。它说明如何读懂一个备份文件夹、如何判断目标环境、哪些决定必须问用户，以及 Session 与 Workspace 的路径问题该怎么处理。

> **v0.7.7 安全恢复 CLI**：如果目标机已安装 Packer 0.7.7，优先让用户**完全退出 DSH**，再运行
> `node bin/restore.mjs --backup <备份文件夹> --home <目标 DSH_HOME> --app-root <DSH 安装目录>` 只读预演；
> 核对报告中的冲突与不兼容插件后加 `--apply`。它会做恢复前快照、结构化合并、冲突保留双方原件、失败/中断回滚，并把报告写到 `<DSH_HOME>/.packer-restore/<run>/restore-report.json`。手工恢复时仍按本指南流程执行。
>
> DSH 0.3 起，用户设置位于当前 Profile 的 `cordis.patch.yml` 与 `$DSH_HOME/cordis.patch.yml`；旧的 `$DSH_HOME/settings.yaml` 只在首次启动时被导入一次并重命名为 `settings.yaml.imported`。`storages/workspace.json` 的 `tables.workspaces` 以 WorkspaceId（UUID）为键，路径在记录的 `path` 字段。

备份文件夹里还有一份同源但更贴近本次数据的版本：`docs/01-restore.md` 到 `docs/05-limits.md`。以那份为准，本文件是它的完整背景。

## 1. 先只读检查

1. **校验完整性**：逐行核对 `checksums.sha256`。任何不匹配都停下来，先向用户报告，不要"修复"。
2. **读 `manifest.json`**：`counts`、`domains`、`gaps`、`credentials`、`verification`。`gaps` 里每一条都要在动手前告诉用户。
3. **读 `index/summary.json`**：知道有哪些数据域、各多少文件，避免遍历全目录。
4. **读 `index/sessions.json`**：确认会话数量、每个会话的 `projectKey`（磁盘目录名）、`expectedProjectKey`（按 header `cwd` 重算）与 `projectKeyMatchesCwd`。

只读阶段不要写任何文件，也不要在目标 DSH 运行时复制 `storages/`、`sessions/` 或 `*.db`。

## 2. 判断目标环境

| 项 | 怎么查 |
| --- | --- |
| DSH 是否运行 | 查 `DeepSeek Harness` 进程；运行中不要覆盖数据库与会话 |
| 目标 DSH_HOME | 通常 `%USERPROFILE%\.dsh`；用户自定义时以用户为准 |
| 目标 Profile | 列 `profiles/`；默认 `desktop` |
| 目标 DSH 版本 | `resources/app.asar` 内 `dsh/package.json` 或关于页 |
| 目标已有数据 | `sessions/`、`storages/workspace.json` 是否已有同名工作区或同一 sessionId |
| 工作区路径 | 备份中 `index/workspaces.json` 的 `registry.workspaces[].path` 是旧路径 |

## 3. 集中询问用户（一次问完）

只问真正改变结果的：

1. 恢复到哪个 Profile？
2. 旧工作区路径 `X` 在本机应变成什么？本机没有对应目录时：新建、改到别处，还是只恢复会话不关联工作区？
3. 目标已有同名 Profile / 工作区 / 同一 sessionId：跳过、合并，还是保留为副本？
4. `data/inbox/` 里的未归类数据是否需要（默认不启用）？
5. 插件：物化备份里的已装文件，还是用 DSH 官方流程重装（更干净，但需要网络）？

用户已经说过的不要再问。

## 4. 安全落盘

1. 让用户**完全退出 DSH**（含托盘），确认进程消失。
2. 优先使用 `node bin/restore.mjs ... --apply`（见文首）；手工恢复时把将要覆盖的现有文件先复制到 `<目标>/.pre-restore-<时间>/`，不删除用户数据。
3. 手工恢复顺序：`data/profile/package.json` 与 `cordis.patch.yml` → `node_modules`（或重装）→ `storages/`、`memory/`、`skills/`、`AGENTS.md` → `sessions/` 与 `workspace.json` 的路径适配 → `data/packages/` → `data/workspaces/`、`data/agents/` → 经用户同意的 `data/inbox/`。
4. 备份文件夹保持只读；需要试验就在副本上做。

## 5. Session 与 Workspace（最关键）

### 存储布局

```
<DSH_HOME>/sessions/<projectKey>/<sessionId>/session.v4.jsonl.zstd
```

- `projectKey` 由会话 `cwd` 派生：盘符与分隔符变 `-`（连续分隔符合并），允许字符保留，其他字符写成 `~XXXX`（UTF-16 码元十六进制），首尾各加 `--`。
  例：`E:\AGENT工作区` → `--E-AGENT~5DE5~4F5C~533A--`
- 同一工作区的多个会话共用一个 `projectKey` 目录。
- 磁盘目录名存在 `<uuid>` 与 `session-<uuid>` 两种历史形态。

### 会话文件

首行 header：`{"type":"session","version":4,"id":"...","cwd":"..."}`，其后每行一个事件。`working-directory/change` 记录会话内切换目录的历史。`.zstd` 文件可能被分帧压缩，解码要逐帧处理。

**正文里的绝对路径是历史事实**，不是运行时字段。可以按用户意愿改写，但不要整文件批量替换。

### 工作区登记表

`storages/workspace.json`：`unit: workspace/v2`，DSH 0.3 的 `tables.workspaces` 以 **WorkspaceId（UUID）** 为键，记录含 `path`、`title`、`sessionIds`、`createdAt`、`updatedAt`（旧数据可能以规范化路径为键）；`global.initialized / defaultWorkspaceId / workspaceIds / archivedSessionIds / pinnedSessionIds` 决定可见性。`sessionIds` 常带 `session-` 前缀，磁盘目录名不一定带。更完整的结构见备份内 `docs/03-sessions.md`。

### 三种策略

**A. 路径一致**：直接合并 `sessions/` 与 `workspace.json`，注意先去重。

**B. 路径变了**：
1. 建/选定目标工作区目录；
2. 把 `sessions/<oldKey>/<sessionId>` 移到 `sessions/<newKey>/<sessionId>`（`newKey` 按上面的规则从新路径算出）；
3. 更新 `workspace.json` 的键与 `path`，把会话放进新工作区的 `sessionIds`；
4. 视需要改写 header `cwd` 与 `working-directory/change` 事件（不改也能打开，但新会话默认目录仍来自 header）；
5. 启动 DSH，**逐个打开**受影响会话验证。

**C. 旧工作区不存在且用户不确定**：暂停询问。不要猜，也不要把所有会话塞进一个默认工作区。

### 常见坑

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 会话列表空白 | 目标 cwd 对应的 `projectKey` 目录不存在 | 按 B 移动目录 |
| 会话可见但打不开 | header 损坏、zstd 未完整解码 | 用备份原件替换并复核校验 |
| 工作区显示旧路径 | `workspace.json` 未更新 | 更新键与 `path` |
| 新会话落在旧目录 | header `cwd` 未改 | 改写 header 或让用户确认 |
| 会话重复 | 合并时保留了两份 | 按 sessionId 去重，留字节更完整的一份 |

## 6. 插件

- `data/profile/package.json`：`dependencies` 决定装什么，`dsh.profile.bundles` 决定**加载顺序**。
- `data/profile/cordis.patch.yml`：每个条目的 `id`/`name`/`config` 是运行时配置与启用状态来源。合并，不要整体替换。
- `node_modules/`：已物化的插件文件，可直接复制；`.pnpm` 虚拟库未收录。
- `data/packages/`：`file:` 依赖的原始 tgz（带 sha256）与原生工具。跨平台时原生工具必须重新获取。
- 依赖 peer/engine 冲突不会阻止备份；它可能阻止插件在目标环境加载，属于环境兼容问题。

## 7. 验证

- DSH 启动，设置页无报错，插件列表与 `index/plugins.json` 一致。
- 会话可见并**实际打开**至少一个，内容完整、工作目录正确。
- 新建会话，确认 `cwd` 是目标工作区。
- 用户资料（`AGENTS.md`、skills、memory）在界面中可见。
- 明确告知：API Key 需重新配置；哪些恢复了、哪些跳过、哪些失败。

## 8. 边界

- 校验只证明字节一致，不证明来源可信、数据库事务一致或业务可用。
- 历史会话、第三方插件私有库、附件可能含用户曾粘贴的敏感内容。
- 不同 DSH 版本的 session schema 或插件 API 可能不兼容；发现差异要告诉用户，不要强写。
