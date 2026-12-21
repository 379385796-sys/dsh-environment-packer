# 备份格式（v0.8.0）

v0.8.0 的环境备份是一个独立文件夹，不是归档文件，格式与 v0.7.6 / v0.7.7 相同（`dsh-environment-backup/1`）。目标 Agent 读它，人也可以直接看。**Packer 只生成备份；恢复由目标环境中的 Agent 按用户的自然语言指令读取本文件夹与恢复指南后执行，Packer 不提供恢复程序或恢复命令。**

## 目录结构

```
DSH-Backup-YYYYMMDD-HHMMSS/
├── README.md                 # 入口：这是什么、先读什么、恢复要点
├── manifest.json             # 机器索引：计数、域、缺口、凭据策略、校验结论
├── checksums.sha256          # 每个文件的 SHA-256（唯一完整文件清单）
├── docs/
│   ├── 01-restore.md         # 恢复流程与必须询问用户的判断点
│   ├── 02-data-map.md        # 目录语义、文件格式、相互关系
│   ├── 03-sessions.md        # Session/Workspace 绑定与路径迁移
│   ├── 04-plugins.md         # 插件安装模型、配置合并、本地包、原生工具
│   └── 05-limits.md          # 排除项、已知缺口、校验能/不能证明什么
├── index/
│   ├── summary.json          # 域摘要与关键事实（KB 级）
│   ├── sessions.json         # 每会话一行：路径、projectKey、cwd、标题/来源（projcache/header/none）、工作区、归档/固定、事件数、字节
│   ├── workspaces.json       # 工作区登记表 + 根目录 + keyKind/归档固定 ID/源路径存在性
│   ├── plugins.json          # 声明依赖、安装版本、engines/peer、inSourceBundles/sourceActivation、disabled、兼容判定（与宿主同规则）、运行时缺口、本地 tgz、未声明 patch 条目
│   ├── relationships.json    # 会话/工作区/插件关联范围：计数/目录/样本（v0.8.0 新增）
│   └── verification.json     # 恢复后验证断言、目标同名候选、scopeHints（v0.8.0 新增）
├── data/
│   ├── profile/              # 选定 Profile 全树（无 .pnpm、无凭据文件）
│   ├── home/                 # DSH_HOME 用户数据（sessions/storages/memory/skills/…）
│   ├── workspaces/<id>/      # 各工作区的 AGENTS.md 与 skills
│   ├── packages/             # file: 依赖的 tgz、原生 mnemon
│   ├── agents/<id>/          # 外部 agents 目录的 skills（若存在）
│   └── inbox/                # 未归类 Home 数据、历史快照（惰性，不自动启用）
└── meta/
    ├── source.json           # 源机器绝对路径、DSH 版本、平台
    └── coverage.json         # 逐项 captured / excluded / missing 与原因
```

## 设计依据

1. **一个入口**：`README.md` 是数据专用一页入口，一次读完即可定向；细节在 `index/` 按需展开，不重复大 JSON。
2. **不重复大 JSON**：完整文件清单只有 `checksums.sha256` 一份；`index/*.json` 只放任务导向的摘要，不复制文件列表。
3. **原始格式不改写**：数据文件按原样复制，Agent 用自己熟悉的方式读取；只有配置文件里的凭据字段被清空。
4. **不聚合会话**：会话仍是一文件一会话，不塞进巨型 JSON。
5. **索引可直接信任**：`sessions.json` 的 `projectKey` 与 `expectedProjectKey` 来自真实文件头，不是推测。
6. **缺口显式**：无法采集、不支持、被排除的内容写在 `manifest.gaps` 与 `meta/coverage.json`，不静默省略。

## 插件启用状态与凭据副本（v0.8.0）

- `index/plugins.json` 的 `inSourceBundles` 表示包名是否出现在源 `data/profile/package.json` 的 `dsh.profile.bundles` 中；无法读取 bundles 时为 `null`。
- `sourceActivation` 由 `inSourceBundles` 与 `disabledInSourceConfig` 推导：`enabled`（在 bundles 且未被配置 disabled）、`disabled`（在 bundles 但源配置 disabled）、`not-bundled`（已声明安装但不在 bundles）、`unknown`（bundles 不可读）。它只描述源 Profile 的加载状态，不代表兼容、运行时可用或授权启用。
- `disabledInSourceConfig` 只看 profile 级条目（顶层与 `insert`）；预设在 `config.plugins` 内嵌的条目不算全局禁用。
- `compatibility.verdict` 仅对照 `testedAgainst`（源 DSH 版本）作声明级判断；目标版本需用 `enginesDsh` / `dshPeers` 重新判断，并在宿主启动后验证运行时 API。
- 凭据副本：`.bak`、`.bak-<后缀>`、`.bak.<后缀>` 与原名同等处理；`.credentials.yaml.bak` 整文件排除，`cordis.patch.yml.bak` 参与 YAML 脱敏并校验结构。字段名按路径段匹配；`@scope/name` 形式的 npm 包名键只在确认的 lockfile（`pnpm-lock.yaml`、`package-lock.json` 等，含 `.bak`）或 `package.json` 依赖声明中，且标量值是依赖版本/说明符（或嵌套依赖映射）时才保留，其余上下文的 scoped 密钥形键照常清空。流式大配置扫描与普通配置遵循相同的 lockfile/非 lockfile 规则。

## checksums.sha256

每行 `<sha256>␠␠<相对路径>`，路径使用 `/`。覆盖除自身以外的全部文件，包括 `README.md`、`docs/`、`index/`、`meta/` 与 `manifest.json`。

PowerShell 校验示例：

```powershell
Get-Content checksums.sha256 | ForEach-Object {
  $hash, $path = $_ -split '  ', 2
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLower() -ne $hash) { "MISMATCH $path" }
}
```

## manifest.json 主要字段

| 字段 | 含义 |
| --- | --- |
| `format` | 固定 `dsh-environment-backup/1`；不兼容 v0.7.5 的 ZIP 归档 |
| `counts` | `files`/`bytes` 不含 `manifest.json` 与 `checksums.sha256`；`checksumEntries = files + 1`（含 manifest.json）；`totalFiles = files + 2` |
| `domains` | 各数据域的文件数与字节数 |
| `gaps` | `{code, critical}` 列表；`SESSION_NOT_INDEXED` 表示过大未解析的会话；`gapsSummary` 汇总关键/非关键数量 |
| `coverage` | 数据根、被排除项、未归类项、插件数据、本地源、历史快照；`complete`/`audit` 给出覆盖完整性结论（声明插件入口文件缺失等关键缺口时为 `false`）；`meta/coverage.json` 同步包含 `complete`/`audit` |
| `credentials` | 凭据策略与排除/清空的数目（不含任何值）；完整逐文件排除/脱敏/opaque 记录在 `meta/coverage.json` 的 `credentials` |
| `verification` | 校验方式（逐文件重算 SHA-256）与结果 |
| `limits` | 明确声明：不含工程源码、不含安装程序、无归档容量上限、不兼容旧 ZIP |
| `agentInterface` / `entryPoints` | v0.8.0 指向数据专用 README、增强索引、`index/relationships.json` 与 `index/verification.json` |

## 容量

不再有单文件 128 MiB、总载荷 2 GiB、60,000 条目的限制。文件按 1 MiB 分块流式复制并边复制边计算哈希，单个大文件不会进入内存。

仍受真实条件约束：磁盘剩余空间、文件系统限制、路径长度、权限、占用、重解析点。目标物理路径超过 240 字符时明确失败（`TARGET_PATH_TOO_LONG`）。

## 恢复侧约定（由恢复 Agent 遵守，不属于 Packer 功能）

Packer 不会写目标环境，也不会在目标创建恢复目录。恢复 Agent 在用户授权下执行时，应自行在目标侧做恢复前保护与记录（例如把将被覆盖的文件复制到 `<目标>/.pre-restore-<时间>/`、把冲突的备份副本另存、把因不兼容而暂不启用的插件清单写进恢复报告），并遵守 `docs/AGENT-RECOVERY.md` 中的规则：不静默覆盖目标不同内容、不合并 SQLite/二进制、不覆盖目标已有凭据、不修改第三方插件 `engines`。这些是面向 Agent 的指导，不是 Packer 的实现。

## 写入与提交

1. 在目标父目录下创建 `.<名称>.packer-<随机>.tmp`。
2. 流式复制、逐文件哈希；配置文件按需清空凭据字段。
3. 生成文档、索引、`manifest.json`，最后生成 `checksums.sha256`。
4. **完整校验**：遍历临时目录，文件集合与大小必须与记录一致，再逐个重新读取并比对 SHA-256。
5. 校验通过后才把临时目录重命名为最终名称；最终名称已存在则失败，绝不覆盖。
6. 失败时删除本次创建的临时目录，不留下"看起来像备份"的半成品。
