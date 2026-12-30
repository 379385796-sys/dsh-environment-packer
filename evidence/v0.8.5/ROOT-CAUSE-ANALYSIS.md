# DSH Environment Packer v0.8.5 — 根因分析报告

## 0. 核心判定：超时究竟是代码缺陷，还是扩大备份范围兼容性的取舍？

**结论：既有合理的安全取舍，也有代码缺陷。v0.8.5 原样保留所有安全取舍，只修代码缺陷。**

项目的范围方向自 v0.7.6 起是明确的：取消旧归档 128 MiB 单文件、2 GiB 总载荷、60,000 条目上限（`folder-capacity-test` 与 `archiveCapacityLimit: null` 持续验证），即**主动扩大备份范围兼容性**。因此“在正常慢速磁盘上，只要任务持续推进就让它跑完”本身才是符合范围目标的方向；把机械盘正常慢 I/O 一刀切在固定总墙钟时长上，并不是为了扩大兼容性做的取舍，反而**缩小了**大范围慢盘环境的可用性。

### 0.1 刻意取舍 vs 代码缺陷区分矩阵

| 机制 | 分类 | 判定理由与本次处理 |
| --- | --- | --- |
| `job.waitMs`（默认 10 分钟，`DSH_EXIT_TIMEOUT`）等待用户手动退出 DSH | **刻意取舍（保留不变）** | 面向人工保存与退出操作的窗口，防止长期挂着任务锁等待，与磁盘 I/O 快慢无关。`validateJob` 仍限 1s–30min，未改。 |
| `task.guard` / `operation.guard` 排他锁争用立即返回 `COLD_OPERATION_BUSY` | **刻意取舍（保留不变）** | 防止两个冷备份并发或误清理正在运行的任务，是内核句柄安全保证；有争用立即失败不排队。 |
| 写入进程**确实被探测到**重启（`processSnapshot` 成功返回 `writers`）报 `WRITERS_RESTARTED` | **刻意取舍（保留不变）** | 冷备份期间 DSH 重启会写入源数据，导致不一致或凭据混入，必须立即中止。本次改动只把“通信超时”与“正向写入证据”分开，正向证据依然立即杀任务。 |
| 真实无法取得源文件读租约（文件被其他写入程序独占锁定）报 `SOURCE_NOT_QUIESCENT` | **刻意取舍（保留不变）** | 避免备份到正在写入的半成品文件；只有真实 `File.Open` 失败才走这条路径。 |
| 目标 NTFS ACL 私有权限要求（`privateAccess`） | **刻意取舍（保留不变）** | 私人会话/资料备份必须用当前用户/系统 SID 的 NTFS ACL 保护。本机机械盘 J: 为 exFAT，目录级 `icacls` 返回 `PRIVATE_ACL_FAILED`，不为机械盘目标绕过 ACL 保护。 |
| **无活动停滞兜底**（防止真死锁无限持有任务锁） | **合理安全意图（保留并修正实现）** | 需要防止卡死任务永久占锁，保留 `BACKUP_TIMEOUT` 错误码与终止 Worker 后释放锁的收尾顺序。 |
| `backupTimer` 固定 **30 分钟总墙钟**作用于盘点+租约+复制+索引+重读校验全程 | **代码缺陷（违背范围目标）** | 与“取消容量/条目上限、支持大范围环境”的产品范围方向自相矛盾：大范围机械盘正常推进也会满 30 分钟被杀，且 `scanning` 阶段无文件计数（`files: 0`）看起来像卡死。改为 30 分钟**无进展**停滞兜底。 |
| `monitor` / 等待循环 / `beforeCommit` 把 PowerShell/CIM `spawnSync` **通信超时**与正向写入证据混在同一 `catch` 立即杀任务 | **代码缺陷（错误分类）** | 15s/10s 的 `spawnSync` 超时只说明探针 PowerShell 冷启动或 CIM 慢，并未证明有写入进程重启或 Worker 卡死；且 1.2s 一次同步 `spawnSync` 饿死协调器事件循环心跳，制造进度假死。 |
| 租约等待固定 60s 不看 UI 打开进度 + 先查 `lease-failed.json` 后查 `cancel` | **代码缺陷（成本假设错误与顺序错误）** | 60s 未考虑 PowerShell 解析大 JSON 与机械盘随机寻道打开数万文件的耗时；UI 取消释放句柄也写 `lease-failed.json`，把取消显示成失败。 |
| UI / 探针用 `Get-Content`（不带 `FILE_SHARE_DELETE`）读高频更新的 `status.json` | **代码缺陷（共享模式冲突）** | 慢盘读窗口变长，读句柄阻止 `writeRecord` 原子重命名，触发 `status-write-failed` 误杀任务。 |

## 1. 现场与测量证据

1. **真实失败任务记录**（只读投影本机 `.packer-cold`，未读会话/凭据正文）：
   - 任务 `aa406c5c89787834f173d76f1fefd7c7`：`terminal.json` `error: "BACKUP_TIMEOUT"`，`phase: "failed"`，`files: 0`，`at: 1798619116143`（UTC 08:25:16.143）。
   - 对比 `events.ndjson` 最后一条进入等待退出的记录（UTC `07:54:59.520Z`）与心跳状态，失败恰好在进入正式备份约 30 分钟处触发；`files: 0` 表明死在 `scanning`（`SCAN.inventory` 全量盘点 + 源读租约阶段），协调器心跳正常（不是协调器死锁），Worker 仍在慢速盘点/租约，被 30 分钟固定总时限硬杀。
2. **本机环境相关基线测量**：
   - `cold-processes.ps1`（PowerShell + CIM 全进程表查询）在本机 SSD 空闲时单次平均约 **788ms**；`task-owners.ps1`（PowerShell 冷启动+读取 2 个 JSON+校验 PID 启动时间）单次平均约 **400ms**。协调器原先每 **1.2 秒**各跑一次且走同步 `spawnSync`（10s/15s 超时），意味着 SSD 空闲时也有近一半时间卡在同步子进程调用上，机械盘高负载下极易突破 10s/15s 触发误杀并饿死 `heartbeat`。
   - 机械盘 J:（Seagate BUP Slim USB 移动机械硬盘）实测：
     - 打开并持租约 3,000 个小文件（热缓存）耗时 **888ms**（平均每文件 0.3ms，推算 12 万文件热态约 35.5s）；未缓存冷盘随机寻道按机械盘典型 5–10ms/文件随机 I/O 则为 **10–20 分钟**级。
     - 在本次 12,210 个文件全量实测中，完整持 `FileShare.Read` 租约与进度落盘耗时 **8.39s**（温缓存条件），进度写入 24 次，证明租约耗时取决于盘片寻道与缓存状态，不能用固定 60s 总时限一刀切。

## 2. 修复原则与最小改动映射

1. **总时长不限制、无进展才兜底**：`backupTimer` 由一次性 `setTimeout(30min)` 改为进度续期的停滞看门狗（默认 30 分钟无扫描/租约/复制/校验/阶段进展才触发 `BACKUP_TIMEOUT`）。新增只读 `onScanProgress`（每 500 文件通报）仅作进度提示，不改变 `SCAN.inventory` 的发现、排除、顺序与安全规则；`folder-backup.js` 因已有 `...options` 透传未改一行。
2. **租约按进度续期、取消优先归类**：UI 在解析前、解析后、每打开 500 文件及完成时写 `lease-progress.json`（独立 `try/catch` 保护，进度写失败绝不破坏租约），窗口提示同步显示已锁定数量；Worker 先查 `cancel`/中止位再查 `lease-failed.json`；无进展超过预算才报 `SOURCE_LEASE_TIMEOUT`。
3. **通信异常与正向证据分离**：探针超时/异常记入连续失败计数与 `events.ndjson` 诊断，允许短暂故障重试，连续超预算才安全失败；探针一旦成功返回写入进程或确认 UI 进程不存在（正证据）立即中止；`beforeCommit` 对通信类异常做有界重试（≤5 分钟且受停滞预算约束）。
4. **启动与锁收尾放宽有界通信预算、避免文件共享互斥**：guard 握手上限 60s；宿主/协调器/UI 启动预算统一 120s；`releaseTaskLock` 争用重试窗口 60s；`Read-SharedText`（`FileShare.ReadWrite | FileShare.Delete`）消除状态文件替换互斥。
5. **不削弱安全与质量**：不新增恢复引擎、独立机械盘模式或配置体系（仅有界的测试内部预算字段 `stallTimeoutMs`/`leaseStallTimeoutMs`/`probeFailureLimit` 经 `validateJob` 严格校验且生产默认不变）；预检查与主题代码零改动。
