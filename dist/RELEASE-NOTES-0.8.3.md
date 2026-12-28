# v0.8.3 — DSH 0.4.0-rc.1 宿主兼容维护

发布日期：2026-12-28  
适用宿主：DSH 0.4.0-rc.1（Windows x64）  
备份格式：`dsh-environment-backup/1`（与 v0.7.6 / v0.7.7 / v0.8.0 / v0.8.1 / v0.8.2 兼容）

> Packer 负责备份，恢复由目标 DSH 中的 Agent 按自然语言指令完成。本版本仅做宿主兼容与版本声明维护，未新增恢复 CLI、恢复器、ZIP 归档、增量备份、云同步或一键恢复按钮。

## 兼容性调查结论

以本机 DSH 0.4.0-rc.1（安装目录 `E:\Deepseek Harness`，`app.asar` 内 `dsh/package.json` 版本 `0.4.0-rc.1`）实际宿主源码与运行数据为准：

- **确认不兼容**：`engines.dsh: "0.3.0-rc.4"` 会被宿主 `dsh-app-boot` 的 `evaluatePluginCompatibility` 判定为未满足（RC SemVer 精确匹配，含 `includePrerelease: true`）。v0.8.3 更新为 `engines.dsh: "0.4.0-rc.1"`，仅声明实际验证过的精确版本；不要求继续兼容 DSH 0.3.0-rc.4 或更早版本。
- **确认已兼容、不改**：
  - 会话持久化仍为 v4 JSONL（`.jsonl.zstd`）位于 `$DSH_HOME/sessions`；`working-directory/change` 事件与 `projectKey` 算法一致；SQLite 会话持久化仅为可选 provider，基础预设仍启用 JSONL。
  - `storages/workspace.json` 的 `tables.workspaces`（WorkspaceId 键）与 `settings.yaml` 一次性导入 `cordis.patch.yml` 的机制不变；Profile 目录、`cordis.patch.yml` 与 `resolveDshHome` 不变。
  - `webServer` 服务名、`getOrigin()`、`webserver/index-inject`、`prefix` 路由注册、客户端 `dsh.client` 声明与 `window.__ModuleLoader__` 加载机制不变；`readAsarVersion` 对 `dsh/package.json` 的读取在 0.4.0-rc.1 上实测返回 `0.4.0-rc.1`。
  - 进程检测仍覆盖 `DeepSeek Harness.exe` 同安装多进程与命令行引用源数据根的场景。
- **新版宿主数据类型的处理**：0.4.0-rc.1 引入 XDG 分类目录（`config` / `data` / `state` / `cache` / `backup`）、可选 SQLite 会话搜索缓存与新增插件 Home 目录。现有扫描策略保持：`cache` 作为可重建缓存省略，其他未知 Home 条目完整采集至惰性 `data/inbox/` 并标记待审；不会丢失数据，也不会自动激活。真实环境只读清单扫描 0 关键缺口。

## 本次更新

- `package.json`：`version` 更新至 `0.8.3`、`engines.dsh` 更新至 `0.4.0-rc.1`、`description` 同步，发行文档白名单由 `docs/RELEASE-0.8.2.md` 调整为 `docs/RELEASE-0.8.3.md`。
- 版本声明与文档：`AGENTS.md`、`DESIGN.md`、`README.md`、`README.en.md`、`docs/COMPATIBILITY.md`、`docs/BUILD-TEST.md`、`CHANGELOG.md`、`client.js` 版本回退值与 `bin/cold-window-view.ps1` 同步；`lib/compat.js` 的 RC SemVer 规则与宿主一致，无需修改。
- 测试：与版本声明相关的断言同步至 `0.8.3` / `0.4.0-rc.1`，并在 `v077-compat-test.mjs` 中增加 RC SemVer 精确匹配断言。

## 保持不变

- 备份格式 `dsh-environment-backup/1`、`manifest.json`、`checksums.sha256`、`docs/01-restore.md`–`05-limits.md`、`index/*.json`、Agent 恢复指南、凭据过滤策略、覆盖完整性审计与冷备份安全边界均未改变。
- 不覆盖已有备份；目标目录冲突时以 `TARGET_EXISTS` 明确失败。历史 v0.7.6–v0.8.2 备份无需转换。
- 不新增运行依赖、不新增配置项、不改变恢复协议与安全标准；原有界面布局与交互不变。

## 下载与安装

- 本地发行候选：`dist/dsh-environment-packer-0.8.3.tgz`，校验见 `dist/SHA256SUMS.txt`；GitHub Release 待发布。
- 平台：Windows x64 DSH Desktop；目标宿主：DSH `0.4.0-rc.1`。

升级步骤：

1. 保存工作并正常退出全部 DSH 实例（包括托盘）。
2. 通过 Desktop 官方插件管理流程安装 `dsh-environment-packer-0.8.3.tgz`；已配置 CLI 时可使用：

   ```text
   dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
   ```

3. 重启后在 **设置 → 环境备份** 确认版本为 `0.8.3`。升级不会修改已有备份文件夹、Profile 或其他插件配置。

回退与更多兼容性说明见 [升级与回退](UPGRADE-ROLLBACK.md) 与 [兼容性与验收边界](COMPATIBILITY.md)。

## 验证结果

- 定向回归（隔离测试根）：`v077-compat-test`（6 组）、`v077-scope-test`（8 组）、`v080-compat-test`（45 组）、`credentials-test`（7 组）、`folder-backup-test`（10 组）、`v077-backup-integrity-test`（3 组）、`v080-agent-layer-test`（8 组）、`v081-route-test`（19 组）、`client-bundle-test`（54 组）、`v074-inode-precision.cjs`、`v074-ps1-encoding.cjs`、`v075-regression-manifest.mjs` 与 `v077-release-consistency-test` 全部通过；未因版本更新执行全量回归与容量压测。
- 真实环境只读清单扫描：识别 61,410 个文件、1,727 个会话、21 个声明插件，0 关键缺口，凭据文件排除按预期工作（证据 `evidence/v0.8.3/dry-inventory-readonly.json`）。
- 隔离副本完整备份验收：将真实 DSH Home 只读复制到隔离目录后执行完整备份，`packerVersion=0.8.3`、`sourceDshVersion=0.4.0-rc.1`、格式 `dsh-environment-backup/1`，61,428 个文件 / 807,432,412 字节，61,427 条 SHA-256 逐文件复核全部通过，`coverage.complete=true`、0 关键缺口，凭据排除 2 / 脱敏 2 / opaque 2、凭据路径命中 0，6 份 Agent 索引与 5 份恢复说明齐全（证据 `evidence/v0.8.3/isolated-acceptance.json`）。真实 DSH 数据在复制与验收前后哈希一致。
- 真实离线备份与宿主加载：DSH 正常退出（0 进程）后，用活动 Profile 已安装的 v0.8.3 对正式环境执行一次离线备份 `C:\Users\37938\Documents\DSH-Backup-20261228-074925`，格式 `dsh-environment-backup/1`，61,429 文件 / 807,436,273 字节，61,428 条 SHA-256 逐文件独立复核全过，`coverage.complete=true`、0 关键缺口，凭据排除 2 / 脱敏 2 / opaque 2、凭据路径命中 0；备份前后正式 DSH 66,878 个文件哈希逐项一致。隔离 DSH_HOME 的真实宿主进程加载验证：`/plugins/dsh-environment-packer/defaults` 返回 `version=0.8.3`、`dshVersion=0.4.0-rc.1`，客户端 boot 条目与 bundle（200）正常，Packer 无兼容性警告（证据 `evidence/v0.8.3/real-offline-backup.json`、`host-load-check.json`）。未执行恢复测试。

## 已知限制

其余支持范围与已知边界见 [兼容性与验收边界](COMPATIBILITY.md)；本地源包静态审计 `tar-entry-sensitive` 提示遗留未变，不影响安装、备份写入与恢复。
