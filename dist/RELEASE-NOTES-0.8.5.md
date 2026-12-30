# v0.8.5 — 慢速存储可靠性修复（Slow Storage Reliability）

发布日期：2026-12-30  
适用宿主：DSH 0.4.0-rc.1（Windows x64）  
备份格式：`dsh-environment-backup/1`（与 v0.7.6–v0.8.4 兼容）

> 本版本只解决慢速存储（机械硬盘）环境下的正式备份超时问题。预检查继续沿用 v0.8.4 的毫秒级轻量只读实现，设置页继续跟随宿主主题，正式备份的范围、SHA-256 重读校验、覆盖审计与凭据保护不削弱。Packer 只负责备份；恢复由目标 DSH 中的 Agent 按自然语言完成，无恢复按钮或恢复 CLI。

## 1. 根因分析（含真实任务证据与复现）

### 1.1 现场证据

对本机 `.dsh/.packer-cold` 历史任务记录做只读有界投影，失败任务（ID `aa406c5c89787834f173d76f1fefd7c7`）的 `terminal.json` 记录：

- `phase: "failed"`，`error: "BACKUP_TIMEOUT"`，`files: 0`，`at: 1798619116143`（2026-12-30 08:25:16.143 UTC）；
- `events.ndjson` 最后一条任务启动记录为 `2026-12-30T07:54:59.520Z`，到 `08:25:16.143Z` 正好约 **30 分钟**；
- `files` 为 0 说明任务处于 `scanning` 阶段（Worker 内 `SCAN.inventory` 全量盘点与源读租约），尚未进入文件复制计数阶段就被 30 分钟固定总墙钟定时器杀死；同期 `status.json` 仍由协调器心跳持续刷新，说明协调器未死锁，是正常慢速盘点/租约被固定总时长误判。

### 1.2 原始超时场景复现（真实墙钟证据 + 缩放时间对照实验）

未再占用 60 分钟以上真实墙钟做两次 30 分钟空等，采用「现场真实 30 分钟记录 + 缩放时间 A/B 对照」完成复现（如实说明：缩放实验把 30 分钟固定预算等比替换为 15 秒，其余流程与注入负载一致，不冒充真实 30 分钟运行）：

| 对照臂 | 代码与定时器设置 | 同一持续慢 I/O 负载结果 |
| --- | --- | --- |
| A：v0.8.4 原始固定总墙钟 | `git show v0.8.4` 的 `cold-backup.mjs` / `cold-task.js` / `task-guard.js`，仅把固定总定时器 `30*60*1000` 缩放为 `15000` | **复现失败**：`exit=1`，`terminal.error = BACKUP_TIMEOUT`，协调器总耗时 **30,602ms**（其中 Worker 固定墙钟满 15s 即杀）；被杀前状态记录已复制文件数 `maxFilesObservedInStatus = 40`，证明任务在持续推进而非卡死 |
| B：v0.8.5 进度看门狗 | 候选代码，`stallTimeoutMs = 15000`（同为 15s，但作为无进展窗口而非总时限） | **正常通过**：`exit=0`、`phase = success`、`verified = true`，总耗时 **35,877ms**（远超 15s，但持续有进展故未超时），包体 SHA-256 独立复核与锁释放通过 |

机器可读复现结果归档于 `evidence/v0.8.5/original-timeout-repro.json`。

### 1.3 完整备份调用链超时机制审计与分类

| 位置 | 原机制 | 原性质与慢盘问题 | 本版处理 |
| --- | --- | --- | --- |
| `bin/cold-backup.mjs` `backupTimer` | 整个 Worker 固定 30 分钟总墙钟上限 | 正常慢速 I/O 被当超时（违背 v0.7.6 起扩大备份范围方向） | 30 分钟无进展停滞兜底：扫描已访问条目数、租约阶段/打开数、复制文件数与字节进度、阶段切换、校验计数/字节进度任一推进均续期；真无进展才报 `BACKUP_TIMEOUT` |
| `assets/backup-scan.cjs` `inventory` | 无扫描进度通报 | 无法区分慢盘点与卡死 | 只读咨询性 `onScanProgress`（每 500 个已访问条目及结束时触发，按 `seen.size` 计数使凭据排除密集目录也能续期，并周期检查取消信号），不改变范围、排除与排序 |
| 复制与重读校验进度粒度 | `onFile` 仅单文件完成后触发；`onVerify` 每 128 个文件或最后一个文件才触发；`hashFile` 无块级进度/块内取消检查 | **单超大文件或不足 128 个大文件的持续复制/哈希超过 30 分钟无回调，会被误杀**（最终发行独立审查发现并修复） | 接入 `copyFileStable` 既有 1 MiB 块 `onProgress`，`hashFile` 增加可选块级 `onProgress` 与块内 `aborted` 检查；统一经节流（200ms）+ 每文件强制刷新的 `onIoProgress` 字节进度通报 Worker 主线程续期；取消在单大文件哈希中也可及时中止 |
| `onInventory` 租约等待（60s 固定） | PowerShell 解析大 JSON 后逐文件 `File.Open`，Worker 最多等 60s | 机械盘随机寻道开十余万句柄远超 60s | 按 UI `lease-progress.json` 进度续期的无进展超时（默认 30 分钟），持续打开就不过期 |
| 租约失败 vs 取消顺序 | 先查 `lease-failed.json` 再查 `cancel` | UI 取消释放句柄也写 `lease-failed.json`，取消被误报为 `SOURCE_NOT_QUIESCENT` 失败 | 先查 `cancel`/中止位，取消统一归类 `BACKUP_ABORTED` |
| `processSnapshot`（15s）+ `monitor`（1.2s 同步 `spawnSync` 异常即杀） | 一次 PowerShell/CIM 超时即 `WRITER_QUERY_FAILED`；同步阻塞饿死心跳 | 通信超时与写入重启/卡死混淆 | 单次快照通信预算 60s，监控间隔 5s；按连续失败预算（默认 8，上限 64）容错并记诊断，成功即清零；正向返回写入进程仍立即 `WRITERS_RESTARTED` |
| `taskOwners`（10s）与 UI 存活判断 | 属主查询异常直接抛出终止 | 通信异常与 UI 确认退出混淆 | 单次 30s 预算；三态 `yes`/`no`/`unknown`，确认退出立即 `BACKUP_ABORTED`，连续 `unknown` 超预算报 `COLD_IDENTITY_UNPROVEN` |
| `beforeCommit` 最终安全门 | 单次查询异常即失败 | 长备份后一次探针超时前功尽弃 | 通信异常有界重试（1s 间隔，上限 `min(stallTimeoutMs, 5min)`），正向取消/UI 退出/写入重启零豁免立即抛错 |
| 启动握手与 `writeRecord` | guard 10s、宿主交接 20s、协调器/UI 25s；`writeRecord` 原子重命名对 `EACCES/EPERM/EBUSY` 仅重试 2s | 慢盘冷启动与杀软/索引器短暂句柄争用误杀任务或触发 `status-write-failed` | guard 60s；宿主/协调器/UI 启动统一 120s（真实启动错误立即失败）；`writeRecord` 仅对三种瞬时共享错误重试窗口放宽至 10s，其余错误与预算不变 |
| 锁释放与文件共享读取 | `releaseTaskLock` 争用 5s；UI/探针 `Get-Content` 无 `FileShare.Delete` | 收尾锁争用、状态文件原子替换冲突 | `releaseTaskLock` 60s 有界重试；`Read-SharedText` 使用 `FileShare.ReadWrite \| Delete` |
| `job.waitMs`（默认 10 分钟） | 等待用户手动退出 DSH 的时间窗 | 面向人工操作，不是磁盘 I/O | **保持不变**（刻意取舍） |

### 1.4 明确结论：缺陷还是扩大兼容性的取舍

超时问题中既有刻意取舍也有代码缺陷：**`job.waitMs` 人工退出窗口、guard/operation 排他锁、正向写入进程重启阻断、真实读租约失败、NTFS 目录 ACL 私有保护以及“防止真死锁无限持锁”的兜底意图均属于刻意安全取舍，本版原样保留**。固定 30 分钟**总**墙钟超时与 v0.7.6 起取消单文件/总量/条目上限以扩大范围的方向矛盾，在大范围机械盘场景下缩小了兼容性，属于代码缺陷；把探针通信超时当正向不安全证据、租约不看进度且把取消误报为读锁失败、读取文件缺少 `Delete` 共享权限、以及复制/校验粒度对单大文件不可见，则均为实现缺陷。

## 2. 代码修改范围

- `bin/cold-backup.mjs`：进度驱动停滞看门狗（Worker 启动前重置 `lastProgressAt`）、字节级 `ioBytes` 与扫描/租约/复制/校验进展续期、租约取消优先、三态 UI 探针与快照连续失败预算、`beforeCommit` 通信重试。
- `lib/folder-backup.js`：新增节流 `onIoProgress` 咨询回调与 `copyStreaming` 包装；`hashFile` 增加可选块级 `onProgress`/`aborted`（默认参数下原行为与返回完全不变）。范围、凭据排除/脱敏、覆盖审计、SHA-256 重读比对、提交前身份检查零改动。
- `assets/backup-scan.cjs`：仅新增咨询性 `onScanProgress`（按 `seen.size` 已访问条目计数并周期检查 `signal.aborted`）与 `signal` 透传，发现/排除/范围/排序逻辑零改动。
- `assets/backup-core.cjs`：**零改动**（复用既有 `copyFileStable` 的 `onProgress` 与 `aborted`）。
- `lib/cold-task.js`：`processSnapshot` 超时 15s→60s，宿主交接 20s→120s，`writeRecord` 瞬时共享冲突重试 2s→10s，三个可选有界预算字段合法性校验。
- `lib/task-guard.js`：guard 握手 60s，`taskOwners` 30s，锁释放争用重试 60s。
- `bin/cold-window.ps1`：发货 `Read-SharedText` 与 `Write-LeaseProgress` 函数、租约进度落盘与提示、启动未就绪阈值对齐 120s、扫描文件计数显示。
- `bin/cold-processes.ps1`：读状态/就绪文件改用共享删除权限读取。
- 版本与发行文档：`package.json` `0.8.5`（`engines.dsh` 仍为 `0.4.0-rc.1`）、`client.js` 仅回退版本号、CHANGELOG、README、兼容性与测试文档、发行白名单。预检查（`lib/preflight*.js`）、路由锁（`index.js`）与主题 CSS/逻辑相对 v0.8.4 **零改动**。

## 3. v0.8.4 减法成果与安全边界核验

- `git diff v0.8.4` 对 `lib/preflight-core.js`、`lib/preflight.js`、`index.js` 输出为空；`client.js` 仅版本回退字符串 `0.8.4`→`0.8.5`，无独立主题、无主题按钮、无 `localStorage` 主题键。
- 预检查定向测试复跑通过：`preflight-test`（实测预检毫秒级、`fullScanCalls: 0`、正式备份完整性不受影响）、`preflight-async-test`、`preflight-lifecycle-test` 全过。
- 安全边界：`folder-backup-test.mjs`（10 项）、`credentials-test.mjs`（7 项）、`v077-backup-integrity-test.mjs`（3 项）、`v081-route-test.mjs`（24 项含预检不占 `busy` 锁）在最终审查修复后全部 PASS；本轮 `icacls` 原生可用，未使用任何 ACL 垫片或绕过。

## 4. 验证结果（如实披露，未通过项不标通过）

### 4.1 针对性慢存储回归（最终代码，9/9 通过）

`test/v085-slow-storage-test.mjs` 已扩充为 **9 组场景 + 1 组 `hashFile` 块级单元断言**，在清除 WorkBuddy `NODE_OPTIONS` 注入的干净 Node 环境（`icacls` 原生可用、无 ACL 垫片）单次完整运行 **exit 0 PASS**：

1. 扫描进度：1,251 文件回调严格递增、与无回调盘点结果逐路径一致。
2. 连续慢 I/O：总耗时 **76.5s** 远超 25s 测试无活动窗口，`success` 且独立 SHA-256 核对通过。
3. 短暂探针超时容错：2 次探针失败被容错记录，持续慢 I/O **43.6s** 后正常成功。
4. 真实无进展卡死：约 **17.9s** 内按 3s 测试停滞预算报 `BACKUP_TIMEOUT`，不发布目标、锁释放。
5. 持续探针失败：3 次失败后按预算报 `WRITER_QUERY_FAILED` 安全失败。
6. 租约阶段取消：`cancel` 与 `lease-failed.json` 并存时报 `BACKUP_ABORTED`，UI 投影 `cancelled`、无锁。
7. 慢复制取消：报 `BACKUP_ABORTED`、不发布目标、UI 投影 `cancelled`。
8. **单超大文件持续字节进度（本次独立审查新增）**：12 MiB 单文件在复制与校验阶段均注入每 1 MiB 块 350ms 慢 I/O（每趟单文件约 4.2s，无 `onFile`/`onVerify` 中间回调，且全备份不足 128 文件使 `onVerify` 中间不触发），测试停滞窗口设为 1.8s——最终总耗时 **36.0s** 正常 `success` 并完成全树 SHA-256 独立核对，证明字节级进度续期生效。
9. **退出等待后看门狗时钟重置（本次独立审查新增）**：人工退出 DSH 等待 8s 后才确认退出，测试停滞预算 4s——Worker 启动后正常 `success`（总耗时 24.3s），证明人工等待时间不再占用 Worker 停滞预算。
- 单元断言：`hashFile` 块级 `onProgress` 末值精确等于 4 MiB 文件大小、SHA-256 正确；`aborted` 回调在第 3 块触发时立即抛 `BACKUP_ABORTED`。

### 4.2 既有全量自动化回归（保留历史批量 30/32 与单独补测 2/2）

保留开发阶段既有证据的原始口径，绝不改写历史批量报告：

- 首轮批量在默认 Agent 会话环境运行得到 **23/32**：9 项失败中 7 项 stderr 为 WorkBuddy `node-language-shim`（safe-delete 回收站重定向）抛出的 `SAFE_DELETE_BULK_GUARD_ERROR state lock timeout`（非正式 DSH 运行时组件，连 stdout 已 PASS 的用例也在清理阶段被卡）。因此在清除 `NODE_OPTIONS` 的干净 Node 环境重跑，未修改任何测试断言。
- **第二轮批量 `run-regressions.mjs` 原始结果：`30/32` PASS（exit 1，原件归档 `evidence/v0.8.5/full-regression-batch-result.json`）**。未在批量直接 PASS 的 2 项，经在空闲环境单独重跑取得 **单独补测 2/2 PASS**（`evidence/v0.8.5/standalone-verified-entries.json`）：
  1. `folder-capacity-test.mjs`：批量中备份与断言在 648.8s 已 PASS（62,128 文件 / 2.18 GiB），但测试自身 `finally` 删除约 12.5 万夹具文件超过清单原有 25 分钟 `timeoutMs`（未改该配置）。单独不设外层强杀完整运行 **exit 0 PASS**（总耗时 31.0 分钟，备份+校验 732.6s）。
  2. `assistant-minimize-test.ps1`：批量负载下一次像素重绘差 0.565（阈值 0.08），视图脚本与资源相对 v0.8.4 `git diff` 为空。空闲单独重跑 **8/8 通过（exit 0）**。
- **审查修复后最终代码的全量批量复跑结果同样为 `30/32` PASS**（exit 1，总耗时 1,848,386ms ≈ 30.8 分钟，原件归档 `evidence/v0.8.5/final-code-batch-result.json` 与 `final-code-batch-notes.json`，不覆盖上述历史 `30/32` 与单独补测 `2/2` 记录）：其中 `v085-slow-storage-test.mjs`（9 场景）、`v077-release-consistency-test`、全部备份完整性/凭据/预检测试与 7 项 PowerShell 视图测试中除最小化外的 6 项均 PASS；未直接 PASS 的仍是同样 2 项——`folder-capacity-test.mjs` 在 **749.9s** 已打印完整 PASS（62,128 文件 / 2.18 GiB），随后自身清理在 1500.07s 触发清单 25 分钟超时；`assistant-minimize-test.ps1` 批量中像素重绘差 0.440（阈值 0.08），随即在空闲环境于同一最终代码单独重跑 **8/8 PASS（exit 0，`PASS minimize/restore: 8 checks`）**。因此全部 32 个条目在最终代码上均具备真实 PASS 证据，批量 runner 原始单次计数如实保留为 30/32。

### 4.3 真实机械盘验收（明确：机械盘作为源盘已验收，机械盘目标卷尚未验收）

- **硬件与边界**：本机唯一机械硬盘为 USB 外接 **Seagate BUP Slim**（J:，exFAT）；C/D/E 均为 NVMe SSD。J: 作为**目标目录**时，既有 `privateAccess` 对 exFAT 目录应用 NTFS ACL 失败（`PRIVATE_ACL_FAILED`）。为不削弱目录私有权限保护，**未绕过该限制，因此机械盘作为备份目标卷的完整备份尚未验收（机械盘目标卷尚未验收）**；本机也没有第二块可格式化为 NTFS 测试分区的机械硬盘用于目标卷测试。J: 上验证后产生的合成源数据与目标副本均已移入 Windows 回收站清理。
- **已完成并通过的机械盘验收是「J: 机械盘源 → E: NTFS 目标」**（证据 `evidence/v0.8.5/mechanical-hdd-acceptance.json`）：
  - 源数据全部在 J: 机械盘（12,210 源文件：12,000 小文件、200 有效会话、128 MiB 附件、`node_modules` 模拟插件、假凭据等；仅夹具写入即耗时约 252.7s）。
  - 完整 `createFolderBackup` 流水线耗时 **117.7s**；目标 12,232 文件（173,823,421 B）经 Packer 内部重读校验通过，外部独立脚本逐条重算 `checksums.sha256` **12,232/12,232 全部一致**（13.3s）。
  - `coverage.complete=true`、关键缺口 0、会话 200；凭据排除 1、字段脱敏 1、假密钥标记命中 0。
  - 发货 `Read-SharedText` / `Write-LeaseProgress` 在 J: 机械盘对 12,210 文件开读租约 **8.39s** 全部成功、进度落盘 24 次。
  - 注：该次机械盘源验收在独立审查增加 `onIoProgress` 块级通报前执行；新增的块级通报属于节流（200ms）只读字节计数转发，已在 4.1 的 9 场景与 4.2/包体一致性测试中覆盖验证，不宣称它在机械盘上重新跑过一次完整备份。

## 5. 独立审查结论与包体校验

- 最终代码独立审查重点覆盖：停滞看门狗续期源与计时起点、超大文件持续 I/O 进度、探针通信重试预算（连续计数、成功清零、1–64 上界）、取消分类与传播延迟、最终提交门禁与 Worker 终止后释放锁顺序。审查发现的 4 项实质问题（单超大文件/<128 大文件校验无字节进度续期、大文件哈希块内不响应取消、人工退出等待消耗 Worker 停滞计时起点、`writeRecord` 2s 重试过短与扫描排除密集目录进展盲区）均已在本报告第 2 节最小修复并补充回归测试通过。
- 已知非阻断边界（不扩大范围、不在本版重构）：提交原子 `renameSync` 与点击取消之间存在毫秒级固有时序窗口，若重命名已先落盘则备份目录已生成，属于 v0.8.4 既有的非事务文件系统提交语义，未改动。
- 包体通过 `bin/build-tgz.mjs` 从冻结工作树构建，并通过 `test/v077-release-consistency-test.mjs`（53 文件逐字节等于工作树、`SHA256SUMS.txt` 匹配）与 `test/tgz-test.mjs`。最终包 SHA-256 以包外 `dist/SHA256SUMS.txt` 为准。

## 6. 发布与安装

正式发行渠道：GitHub `main`、Tag `v0.8.5` 与 GitHub Release（资产 `dsh-environment-packer-0.8.5.tgz` 和 `SHA256SUMS.txt`）。线上 Release 资产远端 digest 与下载回读 SHA-256 核验结果在发布交付摘要中给出。本轮正式发行步骤仅含 GitHub 代码/Tag/Release 发布与线上核验，不自动覆盖本机正在运行的正式 DSH 插件安装；升级后格式与历史备份完全兼容，回退与兼容性说明见 [升级与回退](UPGRADE-ROLLBACK.md) 与 [兼容性与验收边界](COMPATIBILITY.md)。
