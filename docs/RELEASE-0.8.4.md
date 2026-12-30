# v0.8.4 — Performance & Theme Fix（性能与主题修复）

发布日期：2026-12-30  
适用宿主：DSH 0.4.0-rc.1（Windows x64）  
备份格式：`dsh-environment-backup/1`（与 v0.7.6 / v0.7.7 / v0.8.0 / v0.8.1 / v0.8.2 / v0.8.3 兼容）

> Packer 负责备份，恢复由目标 DSH 中的 Agent 按自然语言指令完成。本版本仅修复备份预检查性能与设置页主题适配，未新增恢复 CLI、恢复器、一键恢复按钮、ZIP 归档或增量备份。

## 预检查卡顿根因

在 v0.8.1–v0.8.3 中，设置页预检查（`lib/preflight-core.js`）虽然放在 Worker 线程执行，但其核心仍直接调用正式备份的全量盘点 `SCAN.inventory()`：

1. **全量递归盘点**：遍历整个 Profile（含 `node_modules`，真实环境约 12.4 万个文件）和 Home 用户数据目录；每个目录递归时反复调用 `C.noLinks()`（从盘符根开始逐级 `lstatSync` + `realpathSync.native`），并叠加多次 `lstatSync`、`identityExact` 与路径安全校验。
2. **不必要的读取与哈希**：`discover()` 读取并解析会话文件内容提取 `cwd`；盘点过程还计算本地 `.tgz` 安装包与 `mnemon.exe` 原生运行时的 SHA-256，并对声明插件的通配符导出与全量文件集合做逐一匹配。
3. **锁与排队放大**：`/preflight` 与其他 POST 路由（包括打开原生选目录对话框的 `/choose-folder`）共用全局 `busy` 锁——预检运行期间选目录或其他操作返回 429，打开选目录对话框或执行其他操作时预检也直接 429；不同目标预检在单 Worker 串行队列中排队，最长等待 300 秒超时。结果表现为「预计大小/文件数/会话」长时间显示未知、预检反复失败或看似卡死。

## 本次修改（机制减法）

- **预检不再做全量盘点**：完全移除预检中的 `SCAN.inventory()` 调用，不读取会话正文、不计算文件哈希、不解析配置文件 YAML，也不引入缓存、增量扫描或后台任务系统。
- **移除 Worker 与队列框架**：`lib/preflight.js` 直接执行毫秒级轻量检查；仅保留同参数在途请求的 Promise 合并（完成后立即释放，不做结果缓存），删除 `lib/preflight-worker.js`、串行队列与 300 秒超时机制。
- **保留必要的检查**（全部只读、零写入、不创建备份文件夹）：
  - 源目录与 Profile 存在、可读、非重解析点，Profile `package.json` 存在；
  - 目标为绝对路径、长度 ≤ 240、父目录存在且为文件夹、父目录非重解析点、文件夹名称安全、目标不在源目录内、父目录可写、最终目标不存在（`TARGET_EXISTS` 仍阻断）；
  - `statfs` 读取目标磁盘可用字节数（能读取即通过；不再因大小未知误报「磁盘空间未知」）；
  - 会话数：仅按目录项枚举匹配 `session.v4.jsonl`（含 `.zstd`），不打开文件、不跟随符号链接、目录访问硬上限 20,000（超限或异常返回未知，绝不无限遍历）；
  - 凭据与 Home 提示：仅读取 Home 顶层目录名给出非阻断提示。
- **统计口径说明**：预检立即给出会话数与路径/安全/空间检查结论；预计大小、预计文件数及三类细分容量不在预检阶段计算，界面明确显示「未知」，留待正式备份完整盘点统计。
- **路由锁隔离**：`/preflight` 不再占用也不受全局 `busy` 锁限制，不会因选目录对话框或其他操作返回 429。前端发起新预检时中止上一次未完成的请求，取消或切换页面时中止在途请求。
- **主题与皮肤统一**：取消设置页独立主题体系与「切换主题」按钮，删除 `.ep-dark` 和硬编码蓝灰/深灰色板，全部样式映射到宿主 `--dsw-alias-*` 设计 Token，自动适配 DSH 浅色、深色与第三方皮肤（含 Claude Style），宿主切换主题/皮肤时实时更新，无需重开设置页。独立离线备份助手在 DSH 退出后独立运行，不在本次设置页主题适配范围内，保持原样。

## 正式备份与安全边界保持不变

- `lib/folder-backup.js`、`assets/backup-scan.cjs`、`assets/backup-core.cjs`、`assets/credentials.cjs`、`lib/cold-task.js`、`lib/cold-retention.js`、`lib/task-guard.js`、`bin/cold-backup.mjs` 与离线助手脚本均未修改。
- 正式备份仍执行原有完整盘点、工作区会话路径解析、插件运行时覆盖审计、凭据文件排除与字段脱敏、流式复制、Manifest 与 `checksums.sha256` 生成以及全量逐文件重读 SHA-256 校验。
- 启动正式备份前仍需阅读备份前须知、勾选明确授权（`authorized: true`）并在独立助手引导下正常退出全部 DSH 实例。
- 宿主声明保持 `engines.dsh: "0.4.0-rc.1"`，仅支持 DSH 0.4.0-rc.1，不宣称兼容 rc.2 或 0.4.1 Alpha。

## 验证结果

- **代表性真实数据量耗时对比**（同一真实只读源环境：`C:\Users\37938\.dsh` 与桌面 Profile，约 12.4 万个源文件）：
  - 优化前（v0.8.3 代码）：`runPreflight`（经 Worker 全量盘点）连续两次实测 **186,270 ms** 与 **171,744 ms**（约 3 分钟）；单独 `SCAN.inventory()` 阶段 **169,682 ms**。
  - 优化后（v0.8.4 代码）：连续 10 次预检中位数 **5.23 ms**（区间 4.69–12.25 ms），`runPreflightCore` 单次约 **4.15–5.03 ms**；模拟连续进出页面的 10 路并发预检合计 **45.65 ms**，完成后在途任务数为 0，源目录零改动、目标文件夹未创建。
- **定向自动化测试**（隔离测试根 `DSH_PACKER_TEST_ROOT`）：`preflight-test`、`preflight-async-test`、`preflight-lifecycle-test`（验证不调用 `SCAN.inventory`、目录计数精确、不读损坏/编码正文以外的文件内容、只读、并发合并、卸载清理与零监听器泄漏）、`client-bundle-test`（含无主题按钮、无 `ep-dark`/旧色板断言）、`history-layout-test`、`v081-route-test`、`v077-compat-test`、`v077-scope-test` 全部通过；正式备份 `folder-backup-test`、`credentials-test`、`v077-backup-integrity-test`、`v081-coldflow-test` 全部通过（注：开发会话的宿主函数钩子拦截 `icacls.exe`，隔离测试在进程内存中仅替换外部 ACL 调用，未改磁盘源码；正式备份文件与基线逐字节一致）。
- **真实宿主隔离界面验收**：在独立 `DSH_HOME` 与独立端口的真实 DSH 0.4.0-rc.1 Web 宿主中加载本插件安装包，验证设置页打开、创建备份、重复进出页面预检即时响应、浅色主题、深色主题与 Claude Style 皮肤下实际渲染及宿主主题实时切换，截图见仓库 `docs/images/`。
- **构建与安装**：`bin/build-tgz.mjs` 构建发行包并通过 `v077-release-consistency-test`（包内文件与工作树逐字节一致、白名单与相对链接/图片自检、无测试/证据/构建工具泄漏）；正式安装包 SHA-256 以 GitHub Release 的 `SHA256SUMS.txt` 为准，并通过官方 `dsh plugin --profile desktop add` 完成本机安装验收。

## 下载与安装

发行资产与校验值见 [GitHub v0.8.4 Release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.4)：`dsh-environment-packer-0.8.4.tgz` 与 `SHA256SUMS.txt`。

升级步骤：

1. 保存工作并通过正常插件管理流程安装 `dsh-environment-packer-0.8.4.tgz`；已配置 CLI 时可使用：

   ```text
   dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
   ```

2. 按宿主提示重启或重新加载插件后，在 **设置 → 环境备份** 确认版本为 `0.8.4`（无需退出 DSH 即可先打开设置页验证主题与快速预检；正式离线备份仍需正常退出 DSH）。

回退与更多兼容性说明见 [升级与回退](UPGRADE-ROLLBACK.md) 与 [兼容性与验收边界](COMPATIBILITY.md)。升级不会修改已有备份文件夹或其他插件配置；如退回旧版本，预检慢速扫描与独立主题行为会随旧版恢复。
