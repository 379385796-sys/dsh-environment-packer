# DSH Environment Packer v0.7.6 · ASSESS 评估报告

日期：2026-12-08 · 评估基线：v0.7.5（GitHub `379385796-sys/dsh-environment-packer`）

## 1. 开发基线

| 项 | 状态 |
|---|---|
| 分支 | `main`，HEAD `8fd1e37`（fix: close storage-owner, manifest, native-test and UI leftovers (v0.7.5)） |
| 标签 | `v0.7.5` 存在且指向同一提交；历史标签 v0.6.0 → v0.7.5 |
| 工作区 | 克隆后干净（`git status` 为空），未发现未提交修改 |
| 构建 | 无编译步骤；插件为纯 ESM/CommonJS，PowerShell 5.1 + WPF 独立助手；发布为 TGZ |
| 测试 | `node test/*.mjs` + `powershell -STA test/*.ps1`，由 `test/run-regressions.mjs` 编排，含清单审计（`regression-manifest.mjs`） |
| 发布资产 | GitHub Release 提供 `dsh-environment-packer-<ver>.tgz` + `SHA256SUMS.txt` |
| 已装环境 | `~/.dsh/profiles/desktop/node_modules/dsh-environment-packer` = v0.7.5（release tgz 安装） |

**已知环境限制（影响后续测试）**

1. DSH 宿主当前正在运行（7 个 `DeepSeek Harness` 进程）。`requiresDshClosed` 的用例（`cold-native-test`、`cold-migration-native`、`host-probe-*`）在宿主持活时按设计直接失败，不能作为回归依据。
2. 本次执行环境的 Bash 沙箱对 `whoami.exe`/`fs.unlinkSync` 有拦截（`whoami` 返回 status 1、unlink 走回收站 shim），会伪报 `PRIVATE_ACL_FAILED`。**测试与构建统一改用 PowerShell 通道 + 系统 node 运行**，避免把沙箱限制误判为产品缺陷。
3. 用户真实 `C:\Users\37938\.dsh` 曾在事故中被覆盖（见 `REPORT_DSH_PRODUCTION_INCIDENT_RECOVERY.md`）。本次所有测试强制使用隔离 `DSH_HOME`（`E:\DSH-Test-*`），不读写日常 Profile。

## 2. 现有备份机制与依赖关系

冷备份主链路（v0.7.5）：

```
client.js (设置页)
  → index.js POST /cold-backup
      dialog.chooseSavePath(.zip) → confirmColdBackup → startColdTask
      cold-task.js: 唯一性锁 .packer-cold/active.lock、任务目录、guard、spawn start-cold.ps1
        → cold-window.ps1 (WPF, 持有 ui-owner, 文件读租约)
            → cold-backup.mjs --task <dir> (coordinator, worker_threads)
                → assets/migration-archive.cjs#createBackup
                     ├─ discover(): cordis.patch.yml / workspace.json / sessions / mnemon / agents 根目录发现
                     ├─ inventory(): 复用 lib/private-backup.js#inventory（profile 全树 + HOME_SCOPE）
                     ├─ checkPayload → assets/dependency-contract.cjs + host-proof.cjs（宿主/peer 兼容门禁）
                     └─ recovery-core.ZipWriter → 单个 ZIP（128 MiB/2 GiB/60000 上限）
                → terminal.json + 锁退役；cold-window 读取 ui-result.json
```

关键耦合：

- `recovery-core.cjs` 同时服务备份与恢复（ZipWriter/openZip/validateManifest），并被 `cold-task`、`task-guard`、`ui-overview`、`cold-retention` 引用其安全原语（`noLinks`/`safeName`/`readStable`/`identity`/`privateAccess`/`probeTarget`）。**先分离原语，再删恢复部分。**
- `lib/private-backup.js` 的 `inventory()` 与 `HOME_SCOPE`（含 `.credentials.yaml`）被 migration-archive 复用；`checkPayload` 依赖 dependency-contract + host-proof。
- 恢复侧引用：`migration-{plan,engine,host,runtime,cli}.cjs`、`recovery-assistant.cjs`、`restore-*.cjs`、`bin/restore-*`、`bin/migrate-*`、`assets/restore-assistant.png`、`bin/restore-assistant.exe`。
- UI：`client.js`（设置页，140 行 JSX）、`bin/cold-window.ps1` + `cold-window-view.ps1`（559 行 WPF 视图）+ `bin/assistant-controls.cs`。

## 3. 代码分类清单

### A. 继续保留（稳定备份机制）

| 文件 | 说明 |
|---|---|
| `lib/task-guard.js` | 任务锁、operation guard、owner 断言、异常任务恢复；协议不变 |
| `lib/cold-retention.js` | 退役任务保留期清理 |
| `lib/cold-task.js` | 任务创建/锁/握手/spawn（仅目标与阶段适配） |
| `lib/dialog.js` | 原生确认窗口与文件夹选择器（删除 Save As ZIP 路径） |
| `lib/ui-overview.js` | 任务记录有界投影（改为文件夹结果字段） |
| `bin/task-guard.ps1` `bin/task-owners.ps1` `bin/cold-processes.ps1` `bin/cold-retention.ps1` `bin/start-cold.ps1` `bin/confirm-cold.ps1` `bin/pick-folder.ps1` | 原生机制，原样保留 |
| `bin/cold-window.ps1` / `cold-window-view.ps1` / `assistant-controls.cs` | 独立助手主体；仅改文件夹相关文案与成功动作 |
| `lib/local-package.js` `lib/tgz.js` | 本地 tgz 审计与发布打包 |
| `vendor/js-yaml.mjs` `vendor/semver` | 依赖解析 |

### B. 需要适配（改为文件夹输出）

| 文件 | 变更 |
|---|---|
| `index.js` | 删除 `/create`、`/create-full`、`/pick-directory` 冗余；`/cold-backup` 改为选目录 + 唯一文件夹名；新增 `/open-folder`；defaults 返回备份概览 |
| `lib/cold-task.js` | `target` 为文件夹路径；校验 `.zip` 约束改为目录约束；`archiveMode` 移除 |
| `lib/target.js` | 目录型目标：`DSH-Backup-YYYYMMDD-HHMMSS`、唯一化、父目录校验 |
| `lib/write.js` → `lib/backup-target.js` | `inspectTarget` 目录语义（不覆盖已存在目录）+ 原子提交辅助 |
| `assets/recovery-core.cjs` → `assets/backup-core.cjs` | 保留安全原语；删除 ZipWriter/openZip/validateManifest/MAX_TOTAL/MAX_ENTRIES；文件大小上限改为“仅用于必须在内存解码的会话”，不再是归档上限 |
| `assets/migration-archive.cjs` → `assets/backup-scan.cjs` | 保留 `discover()` 与 `inventory()`；删除 `createBackup`(ZIP)、`validate`、`readArchive`、依赖门禁 |
| `assets/migration-data.cjs` → `assets/backup-data.cjs` | 保留读取知识（projectKey/decodeSession/sessionPaths/workspace 结构/yaml/configPaths）；删除 `mapPatch`/`transformSession`/`mapWorkspace`（恢复期改写实现，知识进文档） |
| `lib/ui-overview.js` | 结果字段 `folder/files/bytes/verified`；`integrity` 语义改为 `folder-hash-verified` |
| `client.js` | 按第 5 章整体重写 |
| `locale/*.json` | 名称与说明更新 |

### C. 提取知识后删除（恢复专用）

`assets/migration-plan.cjs`、`migration-engine.cjs`、`migration-host.cjs`、`migration-runtime.cjs`、`migration-cli.cjs`、`recovery-assistant.cjs`、`restore-nodemodules.cjs`、`restore-private.cjs`、`verify-private.cjs`、`dependency-contract.cjs`、`host-proof.cjs`、`browser-contract.cjs`、`provider-runtime.cjs`、`backup-coverage.cjs`（覆盖报告逻辑并入 manifest）、`assets/restore-assistant.png`、`bin/restore-assistant.exe`、`bin/restore-assistant.ps1`、`bin/restore-launcher.cs`、`bin/restore-launcher.manifest`、`bin/restore-entry.ps1`、`bin/restore-window.xaml`、`bin/restore-window-view.ps1`、`bin/migrate-assistant.ps1`、`bin/migrate-window.xaml`、`bin/build-restore-launcher.ps1`、`bin/legacy-proof.ps1`、`bin/backup-private.mjs`、`docs/LEGACY-RECOVERY.md`、`docs/MIGRATION.md`、`docs/RECOVERY-PREPARATION.md`、`docs/RESTORE.md`、`docs/RESTORE.zh-CN.md`、`docs/HOST-PEERS.md`、恢复专用测试（`migration-*.cjs`、`*recovery*`、`v06x-*`、`rc1-*`、`phase25-quality`、`make-restore-fixture`、`legacy-*`、`restore-view-test`）。

### D. 失效/无引用

`lib/collect.js`、`lib/schema.js`、`lib/inventory.js`、`lib/redact.js`、`lib/safe-export.js`、`lib/safe-fs.js`、`lib/pack.js`、`lib/zip.js`（仅服务已停用的热导出与安全配置导出）、`lib/write.js`（改为 B 的 `backup-target.js`）、`bin/save-as.ps1`、`bin/restore-window.*`（同 C）、`Packer_v0.6.0_Phase*_Result.md`（历史结果，移入 `docs/history/`）。

> 判定依据均为引用扫描（`grep -rn`），不以文件名推断。

## 4. 已提取的恢复技术知识（写入备份 docs/ 与插件文档）

1. **Session 存储**：`<DSH_HOME>/sessions/<projectKey>/<sessionId>/session.v4.jsonl.zstd`。`projectKey` 由 `cwd` 派生（`--D-DeepSeek~0020Harness...--`），非可逆字符串；同一工作区多会话共用同一 projectKey 目录。会话目录名在真实环境中存在 `session-<uuid>` 与裸 `<uuid>` 两种历史形态。
2. **Session 文件格式**：单文件、可 zstd 分帧；首行为 header JSON `{type:'session',version,id,cwd}`，version 4 的事件为 JSONL，`working-directory/change` 事件携带历史 `cwd`。**正文中出现的绝对路径属于历史事实，不得整体替换。**
3. **Session ↔ Workspace 关联**：`storages/workspace.json`（`unit: workspace/v2`）的 `tables.workspaces` 以规范化路径为键，值为 `{path,title,sessionIds,...}`；`global.workspaceIds/archivedSessionIds/pinnedSessionIds` 决定可见性。sessionIds 使用 `session-<uuid>` 前缀，与磁盘目录名不总一致。
4. **路径变化后果**：cwd 变化 ⇒ 旧 projectKey 目录不再被新 cwd 命中（会话不可见）；workspace 登记键仍为旧绝对路径（工作区指向失效）。恢复时必须同时处理"登记表 + projectKey 目录名 + session header.cwd + working-directory/change 事件"四处，且需实际打开验证。
5. **Agent 指令文件**：`<DSH_HOME>/AGENTS.md`、`<profile>/AGENTS.md`、`<workspace>/AGENTS.md`、`<workspace>/policies/security.md`、`<workspace>/.dsh/skills`、`<workspace>/.agents/skills`。作用范围按层级覆盖。
6. **用户资料与 Profile**：`profiles/<name>/package.json`（`dependencies` + `dsh.profile.bundles` 决定加载顺序）、`cordis.patch.yml`（Loader 补丁，含插件实例配置）、`cordis.yml`（固定 `[]`）。
7. **插件关系**：`dependencies` 声明 → `node_modules/<pkg>`（pnpm 实体化链接，非符号链接语义）；`dsh.profile.bundles` 决定顺序；`pnpm-lock.yaml` 记录 integrity；`file:` 依赖的原 tgz 在 profile `local-packages/`；原生工具（mnemon）来自 `%APPDATA%/npm` 的平台包。
8. **其他存储域**：`storages/`（`workspace.json`、`session_projcache/sessions/*.json` 会话投影、各插件 KV）、`memory/`、`skills/`、`attachments/`、`dsh-market/`、`rewind-snapshots/`、`llm-deepseek/files-v3.json`、`models/`。
9. **数据库与锁**：`storages/**/*.db`（SQLite）、外部 `~/.local/share/billion-context/sessions/index.db`、`~/.mnemon/*.db`；DSH 运行中会持有写句柄并持续 flush，**必须在宿主完全退出后复制**；`session_projcache` 与 `storages` 在宿主退出时落盘。
10. **已知兼容性边界**：`session_projcache` 记录可能比正文更完整（事故中 6 条正文丢失而投影仍在）；未知 Home 目录归属需人工判定；插件私有库格式未知，无法保证语义恢复。

## 5. 备份文件夹设计（Agent 第一优先）

```
DSH-Backup-20261208-103000/
├── README.md                 # 25 行内：这是什么、先读什么、恢复步骤、边界
├── manifest.json             # 机器索引：版本/来源/计数/覆盖缺口/排除项/校验结果
├── checksums.sha256          # 每文件 sha256（唯一完整文件清单，避免重复大 JSON）
├── docs/
│   ├── 01-restore.md         # 恢复流程与决策点（何时必须询问用户）
│   ├── 02-data-map.md        # 目录语义 + 文件格式 + 相互关系
│   ├── 03-sessions.md        # Session/Workspace 绑定与路径迁移做法
│   ├── 04-plugins.md         # 插件安装模型、配置合并、本地 tgz、原生工具
│   └── 05-limits.md          # 排除项（API Key）、已知缺口、校验能/不能证明什么
├── index/
│   ├── summary.json          # 域、计数、字节、关键事实（<10 KB）
│   ├── sessions.json         # 每会话：目录、projectKey、cwd、字节、mtime
│   ├── workspaces.json       # 登记表原始内容 + 会话关联计数
│   └── plugins.json          # 声明依赖、安装版本、配置来源、本地 tgz
├── data/
│   ├── profile/              # 选定 Profile 全树（无 .pnpm、无凭证）
│   ├── home/                 # DSH_HOME 用户数据（sessions/storages/memory/skills/…）
│   ├── workspaces/<key>/     # 工作区内的 AGENTS.md 与 skills
│   ├── packages/             # 本地 tgz、原生 mnemon
│   ├── inbox/                # 未归类 Home 项、历史快照（惰性，不自动恢复）
│   └── agents/               # 外部 agents 目录与 memory 根
└── meta/
    ├── source.json           # 原始机器绝对路径、DSH 版本、平台、node
    └── coverage.json         # 逐项 captured/excluded/missing + 原因码
```

设计依据：`README.md` 单次读取即可定向；`index/*.json` 体量受控（会话索引按文件而非内容）；原始格式不改写，Agent 按需读取；不生成重复 Markdown；不把会话正文聚合进 JSON。

## 6. API Key 排除策略

- **采集层排除**（非文案）：`.credentials.yaml/.yml`、`.env*`、`auth.json`、`cookies`、`id_rsa`、`id_ed25519`，以及文件名含 credential/secret/token/password/cookie/private-key 的条目整体不进备份。
- **字段级脱敏**：对 JSON/YAML 配置文件递归删除键名精确匹配 `apiKey|api_key|apikey|token|accessToken|refreshToken|clientSecret|secret|password|passwd|authorization|bearer|cookie` 的标量值；**保留** `apiBase`/`baseURL`/`model`/provider/参数，以及 `apiKeyEnv`（环境变量名不是密钥）；`maxTokens` 等近似键不误删。
- **不做的事**：不读真实 Key 打印、不加密凭证、不承诺"备份绝对无敏感串"。历史会话正文、第三方私有库、未知二进制可能内嵌密钥 → 在 manifest/README 中明确声明边界与风险，不静默删除正文。
- 测试用人工构造的假 Key（`sk-test-...`）验证进入/不进入行为。

## 7. 测试与发布计划

| 阶段 | 内容 |
|---|---|
| 单元/集成 | 扫描与覆盖、凭证排除、文件夹写入、校验、目标冲突、中断清理、锁与 owner、任务记录投影 |
| 容量 | >128 MiB 单文件、>2 GiB 总量、>60000 条目、中文/空格/长路径、磁盘不足、被占用、备份中杀进程 |
| 安全 | 假 Key 不进入文件夹/索引/README/日志；`apiBase`/`model` 保留；边界记录 |
| 宿主 | 隔离 `DSH_HOME` 冷备份全程；真实 DSH 设置页浅色/深色/中英文/各状态截图（脱敏） |
| 恢复 | 全新空 DSH + 仅自然语言指令，由目标 Agent 完成恢复；Session 跨路径 8 场景 |
| 发布 | TGZ 内容检查 → 隔离安装 → 版本/页面/助手 → GitHub Release（需认证）→ Market PR |

**发布阻塞预告**：当前机器无 `gh` CLI、无 git 凭据助手与令牌（`git push` 无可用凭证）。GitHub Release 与 Market PR 需要用户提供认证，届时暂停并询问，不绕过。
