# v0.8.5 — 慢速存储可靠性修复（Slow Storage Reliability）



发布日期：2026-12-30（本地候选验收）  

适用宿主：DSH 0.4.0-rc.1（Windows x64）  

备份格式：`dsh-environment-backup/1`（与 v0.7.6–v0.8.4 兼容）



> 本版本只解决慢速存储（机械硬盘）环境下的正式备份超时问题。预检查继续沿用 v0.8.4 的毫秒级轻量只读实现，设置页继续跟随宿主主题，正式备份的范围、SHA-256 重读校验、覆盖审计与凭据保护不削弱。Packer 只负责备份；恢复由目标 DSH 中的 Agent 按自然语言完成，无恢复按钮或恢复 CLI。



## 1. 根因分析（含真实任务证据）



### 1.1 现场证据



对本机 `.dsh/.packer-cold` 历史任务记录做只读有界投影，最近一次失败任务（ID `aa406c5c89787834f173d76f1fefd7c7`）的 `terminal.json` 为：



- `phase: "failed"`，`error: "BACKUP_TIMEOUT"`，`files: 0`，`at: 1798619116143`（2026-12-30 08:25:16.143 UTC）；

- `events.ndjson` 最后一条任务启动记录为 `2026-12-30T07:54:59.520Z`，之后到 `08:25:16.143Z` 正好约 **30 分钟**；

- `files` 为 0 说明任务卡在 `scanning` 阶段（`onPhase('scanning')` 在 `new Worker` 前写入，Worker 内依次执行 `SCAN.inventory` 全量盘点与源读租约），尚未进入文件复制计数阶段就被 30 分钟硬定时器杀死。`status.json` 仍由协调器心跳持续刷新，说明协调器本身并未死锁，而是 Worker 正在慢速执行盘点/租约，被固定总时长定时器误判为超时。



### 1.2 完整备份调用链超时机制审计与分类



| 位置 | 原机制 | 原性质与慢盘问题 | 本版分类与处理 |

| --- | --- | --- | --- |

| `bin/cold-backup.mjs` `backupTimer`（`30*60*1000`） | 整个 Worker（盘点+租约+复制+索引+重读校验+提交）固定 30 分钟总墙钟上限 | **正常慢速 I/O 被当超时**：机械盘扫描+复制+重读几十至数百 GB 极易超 30 分钟 | 改为 30 分钟**无进展停滞兜底**：扫描进度（每 500 文件）、租约进度、复制计数、阶段切换、校验计数任一进展均续期；真正无进展才报 `BACKUP_TIMEOUT` |

| `assets/backup-scan.cjs` `inventory` | 无扫描进度通报，长扫描期间进度计数一直为 0 | 无法区分慢盘点与卡死 | 新增只读咨询性 `onScanProgress`（每 500 文件与结束时触发），只报计数，不改变发现、范围、顺序与校验规则 |

| `bin/cold-backup.mjs` `onInventory` 租约等待（60s 固定） | PowerShell UI 解析全量路径 JSON 后逐个 `File.Open` 持租约，Worker 最多等 60 秒 | **慢 I/O 被判失败**：冷盘逐文件寻道开十余万句柄远超 60 秒 | 改为按 UI `lease-progress.json` 进度续期的无进展超时（默认 30 分钟，有界可测），持续打开文件就永不超时 |

| 租约失败 vs 取消顺序 | 先查 `lease-failed.json`（`SOURCE_NOT_QUIESCENT`）再查 `cancel`（`BACKUP_ABORTED`） | UI 取消释放句柄的 catch 也写 `lease-failed.json`，导致取消显示为失败 | 先查取消（`cancel` 或中止位）再查 `lease-failed.json`，取消统一归类 `BACKUP_ABORTED` |

| `lib/cold-task.js` `processSnapshot`（15s 超时）+ `cold-backup.mjs` `monitor`（1.2s 一次、捕获异常即杀） | 同步 `spawnSync` PowerShell + CIM 全进程表；一次超时/报错立即置 `WRITER_QUERY_FAILED` | **通信超时当卡死/写入重启**：慢盘下 PowerShell 冷启动+CIM 常超 15s；同时同步 `spawnSync` 阻塞事件循环饿死 `heartbeat` 造成进度假死表象 | 单次快照预算升至 60s，监控间隔放宽至 5s；探针超时按连续失败预算（默认 8 次）容错重试并记诊断；仅探针成功返回写入进程才报 `WRITERS_RESTARTED`；连续失败超预算仍安全失败 |

| `taskOwners`（10s 超时）与 `uiAlive` | 属主查询异常直接抛出并在等待循环/监控中终止任务 | 通信超时与 UI 确认退出混淆 | 单次预算升至 30s；三态区分（`yes` 活着 / `no` 确认退出 / `unknown` 通信异常）：确认退出立即 `BACKUP_ABORTED`，`unknown` 受连续失败预算约束，超预算报 `COLD_IDENTITY_UNPROVEN` |

| `beforeCommit` 最终安全门 | 单次 `taskOwners` / `processSnapshot` 异常即失败 | 复制与校验数小时后因一次慢盘查询超时前功尽弃 | 对通信类异常有界重试（间隔 1s，总窗口不超过 5 分钟与停滞预算），正向证据（取消、UI 死亡、写入进程重启）零豁免、立即终止 |

| 启动握手（宿主 20s `ASSISTANT_HANDOFF_TIMEOUT`、协调器 25s `HANDOFF_NOT_ACCEPTED`、UI 25s 未就绪取消、guard 10s `GUARD_TIMEOUT`） | 固定短启动时限 | 慢盘冷启动 PowerShell/WinForms/Worker 超过 25s 即被误取消 | guard 握手上限 60s；宿主、协调器与 UI 启动预算统一 120s；真实启动错误/子进程退出仍立即失败 |

| `releaseTaskLock`（5s 争用重试） | 锁释放遇 `operation.guard` 繁忙 5s 后失败 | 收尾阶段争用导致已完成备份报 `ASSISTANT_CLEANUP_UNCONFIRMED` | 有界争用重试窗口延长至 60s |

| UI / 探针读 `status.json` | `Get-Content`（不带 `FILE_SHARE_DELETE`）与 `writeRecord` 原子重命名冲突 | 慢盘读取窗口长，可能令 `status.json` 重命名 EBUSY 触发 `status-write-failed` 杀任务 | 统一 `Read-SharedText`（`FileShare.ReadWrite \| FileShare.Delete`）读取，允许写入端原子替换 |

| `job.waitMs`（默认 10 分钟）`DSH_EXIT_TIMEOUT` | 等待用户手动退出 DSH 的时间窗 | 面向用户操作，不是磁盘 I/O | **保持不变** |



### 1.3 明确结论：缺陷还是扩大兼容性的取舍

超时问题中既有刻意取舍也有代码缺陷：**`job.waitMs` 人工退出窗口、任务排他锁、正向写入进程重启阻断、真实读租约失败、NTFS 目录 ACL 私有保护均属于刻意安全取舍，本版原样保留**。而固定 30 分钟总墙钟超时并不符合 v0.7.6 起“取消单文件/总量/条目上限以扩大备份范围兼容性”的方向——它在机械盘大范围场景下**缩小了兼容性**，属于实现缺陷；把探针通信超时等同于写入重启/卡死、租约不读进度且把取消误报为读锁失败、读取文件缺少 `Delete` 共享权限则均为明确的代码缺陷。

## 2. 代码修改范围



- `bin/cold-backup.mjs`：进度驱动的停滞看门狗、租约进度续期与取消优先判定、`beforeCommit` 通信重试、三态 UI 探针与有界快照重试、监控降频与连续失败预算。

- `assets/backup-scan.cjs`：仅新增咨询性 `onScanProgress` 计数通报（发现/排除/范围/排序逻辑零改动）。

- `lib/cold-task.js`：进程快照单次通信超时 15s→60s，宿主交接 20s→120s，新增三个可选有界预算字段合法性校验（默认生产值不变，主要用于回归测试注入短预算）。

- `lib/task-guard.js`：guard 握手上限 60s，`taskOwners` 超时 30s，锁释放争用重试窗口 60s。

- `bin/cold-window.ps1`：租约分阶段进度落盘与窗口提示更新、共享读取 `status.json`、启动未就绪阈值对齐 120s、扫描阶段显示已扫描文件计数。

- `bin/cold-processes.ps1`：读 `status.json`/`ready.json` 改用带 `Delete` 共享权限的读取，避免探针阻塞协调器状态替换。

- 版本与发行文档：`package.json` 版本 `0.8.5`（`engines.dsh` 仍为 `0.4.0-rc.1`）、`client.js` 回退版本号、`CHANGELOG.md`、README/兼容性/测试文档与发行白名单；预检查与主题代码零改动。



## 3. 慢速存储与备份安全边界



- 正常慢速 I/O：只要扫描、租约打开、复制、校验或阶段在推进，**不设置总时长上限**，绝不因总耗时较长终止任务。

- 通信超时：PowerShell/CIM 探针超时按有界连续失败预算重试，不把通信异常当作写入进程重启或任务卡死。

- 真实卡死 / 不安全状态：超过 30 分钟无任何扫描、租约、复制或校验进展仍报 `BACKUP_TIMEOUT` 并安全终止 Worker、释放任务锁；探针连续失败超预算或确认写入进程重启、任务锁丢失、用户取消仍立即停止且不发布半成品目录（保留冷备份既有故障证据用于诊断）。



## 4. 验证结果



### 4.1 针对性慢存储回归（`test/v085-slow-storage-test.mjs`）



全部 7 组场景通过（隔离夹具 Home/Profile、独立硬拷贝 `runtime-node.exe` 路径隔离、沙箱插件副本内注入延迟/探针故障，正式 DSH 与用户数据零接触）：



- 扫描进度通报：1,251 文件回调严格递增、末值等于真实文件数，与无回调盘点结果逐路径一致。

- 连续慢 I/O：租约、复制与校验注入延迟，总耗时约 **41.4 秒**，远超测试用 5s/4s 无活动窗口，最终 `success`、`verified=true`、独立核对 `checksums.sha256` 全部通过、`active.lock` 正常退役。

- 短暂探针超时容错：注入探针查询失败被容错记录（`writer-query-deferred`），备份完成且校验全过。

- 真实无进展卡死：注入长同步阻塞，约 **15.4 秒**内按 3s 测试停滞预算报 `BACKUP_TIMEOUT`，Worker 被安全终止、不发布目标、锁正常释放。

- 持续探针失败：连续 3 次探针失败后（共观测 3 次失败）按预算报 `WRITER_QUERY_FAILED` 安全失败，目标不发布、锁释放。

- 租约阶段取消：`cancel` 与 `lease-failed.json` 并存时正确报 `BACKUP_ABORTED`，UI 概览投影为 `cancelled`、无活动锁。

- 慢复制阶段取消：复制中取消报 `BACKUP_ABORTED`，目标不发布、无活动锁、UI 概览为 `cancelled`。



### 4.2 现有全量自动化回归



执行命令：`node test/run-regressions.mjs`（PowerShell 通道，隔离 `DSH_PACKER_TEST_ROOT`/`TEMP`/`TMP`，`PATH` 将 `C:\Windows\System32` 置于最前）。



**测试运行环境说明（重要且如实披露）**：

- 首轮直接在默认 Agent 会话环境运行时得到 `23/32`，9 项失败中 7 项的 stderr 均为 WorkBuddy 注入的 `node-language-shim`（`node-safe-delete-shim.cjs`）抛出的 `[safe-delete][SAFE_DELETE_BULK_GUARD_ERROR] state lock timeout`：连 stdout 已打印 PASS 的 `v077-release-consistency-test`、`v081-route-test` 都在最后清理临时目录 `fs.rmSync` 时被该非生产钩子卡死；容量测试也在 556.2s 打印 PASS 后卡在该回收站重定向删除中超过 25 分钟上限。正式 DSH 宿主（Electron as Node）并不加载 WorkBuddy 的 `NODE_OPTIONS`。因此在清除 `NODE_OPTIONS`（`CODEBUDDY_SAFE_DELETE_ENABLED='0'`）的干净 Node 环境下重跑，**不修改任何测试代码或测试断言**。

- **第二轮批量 `run-regressions.mjs` 原始结果：`30/32` PASS（exit 1，报告原件归档在 `evidence/v0.8.5/full-regression-batch-result.json`，绝不改写或伪标为 32/32）**：

  - 通过的 30 项包括全部功能与安全用例、`v077-release-consistency-test`（包体一致性）、`v081-coldflow-test`（中断清理）、`preflight-*` 三项（证明 v0.8.4 轻量预检不变）、新增 `v085-slow-storage-test.mjs`（一次通过），以及 `cold-view` / `appearance-controls` / `cold-paint-log` / `final-layout` / `result-state` / `v070-motion` 六项 PowerShell 视图测试。

  - 未在批量中取得 PASS 的 2 项均已单独重跑并真实取得 **exit 0 PASS**（证据见 `evidence/v0.8.5/standalone-verified-entries.json` 与 `folder-capacity-batch-stdout.txt`）：

    1. `folder-capacity-test.mjs`：批量中备份与全部断言在 **648.8s** 已通过并打印 `{"status":"PASS","files":62128,"bytes":2338776078,"singleFileBytes":136314880,"gigabytes":2.18}`，但随后测试自身 `finally` 逐文件删除约 12.5 万个夹具文件（25 分钟超时点仍有 14,434 个文件待删，即已删约 88%）超过清单原有 `timeoutMs: 1500000`（25 分钟，未修改该配置）。单独在空闲机器不设外层强杀预算重跑时，**完整运行 exit 0 PASS**（`CAPACITY_SOLO_EXIT=0`，总耗时 1,861,461ms = 31.0 分钟，其中备份+校验 732.6s 第三次独立 PASS）。

    2. `assistant-minimize-test.ps1`：批量中一次报 `RESTORE_PAINT_DIFF_light_1 0.565`（阈值 0.08）；其视图脚本 `cold-window-view.ps1`、资源 `.cs` 与测试脚本相对 v0.8.4 `git diff` 为空（非本次改动代码）。在空闲环境单独重跑 **8/8 通过（exit 0，`PASS minimize/restore: 8 checks`）**。

- 结论：32 个回归条目均具备真实 exit 0 通过证据；批量 runner 的一次运行结果为 30/32，原因（容量测试自身清理超出清单 25 分钟固定超时、最小化恢复像素重绘在批量负载下抖动）已完整披露。



### 4.3 机械盘验收



在具备条件时已完成真实机械硬盘 I/O 的完整备份验收（`evidence/v0.8.5/mechanical-hdd-acceptance.json`）：



- **硬件与路径边界（如实说明）**：本机唯一机械硬盘为 USB 外接 **Seagate BUP Slim**（物理盘 MediaType Unspecified USB、型号名 Backup Plus Slim，挂载于 J:，exFAT 文件系统）；其余 C/D/E 均为 NVMe SSD。J: 作为**目标目录**时，既有 `privateAccess` 对 exFAT 目录调用目录 ACL `icacls` 返回 `PRIVATE_ACL_FAILED`（NTFS 目录 ACL 保护无法应用），属于我们明确不削弱的私有权限安全取舍。因此验收采用：**全部源数据位于 J: 机械硬盘**（承担全部机械盘目录遍历、元数据寻道、文件读取、会话解析与源读租约 I/O），**备份目标位于 E: NTFS**（正常执行 NTFS ACL 保护、写入与逐文件 SHA-256 重读校验）。

- **测试数据**：在 J: 机械盘上真实生成独立合成环境（12,210 个源文件：60×12 目录结构的 12,000 个小文件、200 个有效 v4 会话（含 zstd 压缩与普通 JSONL）、128 MiB 不可压缩附件、Profile `node_modules/demo-plugin` 运行时、8 个工作区 `AGENTS.md`、以及假凭据 `.credentials.yaml` 和含假 `apiKey` 的配置文件）。仅夹具写入到 J: 机械盘即耗时约 252.7s，印证机械盘小文件写入吞吐较低。

- **正式备份结果**：调用未修改的 `createFolderBackup` 完整流水线，耗时 **117,668 ms（约 117.7 秒）**：

  - 阶段时间线：扫描约 43.4s（含盘点）→ 复制约 55.2s → 校验/索引/提交约 19.1s；`copyEvents` 12,217 次、`verifyEvents` 97 次，末次 `[12232, 12232]`。

  - 目标文件 12,232 个（内容字节 173,823,421 B），Packer 内部全量重读 SHA-256 校验通过；随后**外部独立脚本逐条重算 `checksums.sha256` 全部 12,232 条记录（耗时 13,338ms），12,232/12,232 全部一致**。

  - `coverage.complete = true`、关键缺口 **0**、会话数 **200**、插件覆盖完整。

  - 凭据保护：`.credentials.yaml` 按文件排除（`excludedFiles: 1`），含假 `apiKey` 配置完成字段脱敏（`redactedFiles: 1`），备份目标全树扫描假密钥标记 `sk-FAKE-HDD-` 命中 **0**。

- **机械盘租约实测**：用 AST/源码原位截取发货 `bin/cold-window.ps1` 的 `Read-SharedText` 与 `Write-LeaseProgress` 函数，在 J: 机械盘上对全部 **12,210** 个源文件依次 `[IO.File]::Open` 持 `FileShare.Read` 读租约并写 `lease-progress.json`，**8,391 ms** 全部打开成功，`progressWrites=24` 次，`stage='ready'`、`progressOpened=12,210` 与总数一致，句柄全部正常释放。



### 4.4 包体校验与边界核验



候选包在回归过程中已通过 `v077-release-consistency-test`（53 文件、无测试/证据/构建工具泄漏、包内文档链接与图片引用有效）。填入最终验证数值并同步 `RELEASE_NOTES.md`、`dist/RELEASE-NOTES-0.8.5.md` 后会重新构建一次最终 TGZ（保证包内文档与工作树逐字节一致）并再次执行 `v077-release-consistency-test` 与 `tgz-test`；最终包 SHA-256 以包外 `dist/SHA256SUMS.txt` 为准。



## 5. 下载与安装



本地候选包：`dist/dsh-environment-packer-0.8.5.tgz`（SHA-256 见 `dist/SHA256SUMS.txt`）。本次任务仅要求完成修复、测试与发行报告，**未推送 GitHub `main`、未创建 GitHub Release 或 Market PR、未自动覆盖正式环境已装插件**。正式安装与发布需在作者确认后按既有流程执行；升级后格式与历史备份完全兼容。



回退与兼容性说明见 [升级与回退](UPGRADE-ROLLBACK.md) 与 [兼容性与验收边界](COMPATIBILITY.md)。

