> 说明：本文件为独立 Reviewer 原始报告的归档副本，已将本机绝对路径脱敏；不包含作者真实凭据或正式环境数据。

# Environment Packer v0.7.7 同版本纠偏候选 — 独立审查报告

- 审查日期：2026-12-20
- 审查对象：`E:\dsh-environment-packer-v077-fix`（本地 `main` = `e9643915df71219d825a9febdd854dd8dadf1346`，其父 `47c298f` 为被纠正的初始 v0.7.7，`0133770` 为 v0.7.6 基线）
- 发行候选：`dist\dsh-environment-packer-0.7.7.tgz`（220,871 字节，SHA-256 `a10daf0e227bc0478653e63690d5b211ed49f82c37c535c1af6eb17135407098`）
- 审查角色：未参与开发、恢复测试与证据生成的独立 Reviewer。仅写入本报告文件；未修改源码/测试/配置，未创建 git 提交，未启动或停止任何宿主进程。
- **结论：CHANGES_REQUESTED**（3 项必须修复：1 项中、1 项中低、1 项低；均为局部修复，不影响架构与产品定位结论）

> 审查期间观察到工作树被其他成员并发编辑：`evidence/v0.7.7/regression-v0.7.7.json:9` 由 `"isolatedRoot": "<test-root>"` 改为 `"<test-root>"`（详见非阻断建议 4）。本报告对该文件同时记录了 HEAD 状态与工作树状态；其余结论均基于 HEAD `e964391` 与未变化的文件。

---

## 一、结论摘要

1. **产品边界纠偏真实且完整**：`lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js`、`test/restore-test.mjs`、`test/restore-host-test.mjs` 已从工作树与 TGZ 删除；`index.js` 仅保留备份相关路由（`defaults`/`cold-backup`/`recover-cold-task`/`open-folder`）；`client.js`/`locale`/`package.json`/`assets/backup-scan.cjs`/文档不再提供恢复 CLI、`--apply`/`--force`、`.packer-restore` 功能；剩余提及均为「禁止/已撤销」说明或边界测试。永久规范已写入 `AGENTS.md`、`README.md`、`README.en.md`、`docs/AGENT-RECOVERY.md`、`docs/BACKUP-FORMAT.md` 及备份内指南（`lib/backup-docs.js`）。
2. **合法修复保留且基本正确**：`engines.dsh: "0.3.0-rc.4"`（无 `peerDependencies`）、`exports["./package.json"]`、`DSH_HOME` 规范化、`sameOrigin`（回环别名 + Origin/Host 一致，拒绝 DNS rebinding）、`webServer` 重注册、`resolveDshVersion`、进程范围化、凭据过滤根因修复、Mnemon `cliPath`、插件运行时覆盖审计、`coverage.complete`、历史 v0.7.6 备份读取、`lib/backup-docs.js` 新指南均已确认。
3. **独立 Agent 自然语言恢复证据真实**：场景 A/B/C 的目标目录、宿主日志、验证 JSON 与备份 checksums 已独立只读复核，全部吻合；备份文件夹 104/104、25/25 校验和保持通过且无多余文件；C 的夹具修正说明（`targetC` 非法嵌套 `.credentials.yaml` → `targetC2`）诚实合理。
4. **发行候选 TGZ 与工作树一致**：SHA-256、字节数、`dist\SHA256SUMS.txt` 一致；65 个文件为 `package.json#files` 白名单（64）+ 自动包含的 `package.json`，逐文件哈希与工作树一致；不含 `test/`、`evidence/`、`dist/`、`.research/`、恢复文件、凭据或真实数据。
5. **存在 3 项需要修正的缺陷/不一致**：其中 `coverage.audit` 计数错误为本轮新增审计功能的真实实现缺陷（与同文件 `credentials` 计数及文档矛盾），另有一项凭据排除回退/声明不符与一项审计范围文档夸大。详见第二节。

---

## 二、必须修复（按严重级别）

### [中] 1. `coverage.audit` 的凭据/写入计数错误，与 `credentials` 块及文档矛盾；`meta/coverage.json.audit` 缺少 `writtenFiles`

- 位置：
  - `lib/folder-backup.js:319-330`：`manifest.coverage.audit` 的 `excludedCredentialFiles` / `redactedConfigFiles` / `opaqueConfigFiles` 取自 `scan.credentials.*`（inventory 阶段的数组）。但 `redacted`/`opaque` 只在写入循环中填充（`lib/folder-backup.js:205-208, 237, 241, 251, 256`），`scan.credentials.redacted/opaque` 永远为空；`scan.credentials.excluded` 也不含 layout 级（`data/home` 根）排除与写入期排除。
  - `lib/folder-backup.js:419-424` 与 `:432-436`：`meta/coverage.json` 在写入 `audit.writtenFiles`（`:451`）**之前**序列化，因此该文件缺少 `writtenFiles`。
- 证据（实际备份产物，只读复核）：
  - `E:\dsh-v077-nl-test\backups\A-DSH-Backup-v077\manifest.json`：
    - `credentials = { excludedFiles: 1, redactedFiles: 2, opaqueFiles: 0 }`
    - `coverage.audit = { capturedFiles: 91, excludedCredentialFiles: 0, redactedConfigFiles: 0, opaqueConfigFiles: 0, ..., writtenFiles: 103 }`
    - `meta/coverage.json.credentials` 实际列出 `excluded.length=1`、`redacted.length=2`，与 `credentials` 块一致，但与 `manifest.coverage.audit` 的 0 直接矛盾。
  - `meta/coverage.json.audit` 无 `writtenFiles`，`manifest.coverage.audit.writtenFiles=103`。
- 为什么必须修：v0.7.7 本轮新增覆盖审计的核心目的就是让「校验通过 ≠ 覆盖完整/凭据已处理」可核查（`docs/RELEASE-0.7.7.md:51,57`、`CHANGELOG.md:9`「`coverage.audit` 汇总扫描/写入/凭据/跳过计数」、`docs/BACKUP-FORMAT.md`）。当前摘要计数系统性为 0，任何只读 `manifest.coverage.audit` 的 Agent/用户都会得到错误的「0 个凭据文件被排除、0 个配置被脱敏」结论；`test/v077-backup-integrity-test.mjs:132-136` 只断言 `cov.audit` 是对象，未断言数值，未发现该缺陷。
- 建议修复：
  1. 写入循环结束后（`:446-451` 附近）用最终 `credentials` 对象回填：`audit.excludedCredentialFiles = credentials.excluded.length`、`audit.redactedConfigFiles = credentials.redacted.length`、`audit.opaqueConfigFiles = credentials.opaque.length`、`audit.writtenFiles = records.length`；`capturedFiles` 若保留为 inventory 文件数，应在字段名或文档中说明其与 `writtenFiles` 的口径差异（或改为实际写入的采集源文件数）。
  2. 让 `meta/coverage.json` 使用回填后的 `audit`（在最终值确定后再写，或提前算好 `writtenFiles`）；保证 `meta/coverage.json.audit` 与 `manifest.coverage.audit` 完全一致。
  3. 在 `test/v077-backup-integrity-test.mjs` 增加断言：`manifest.coverage.audit.excludedCredentialFiles === manifest.credentials.excludedFiles`、`redactedConfigFiles === manifest.credentials.redactedFiles`、`meta/coverage.json.audit.writtenFiles === manifest.counts.files`（以及 `excluded/redacted` 与实际 fixture 数量一致）。

### [中低] 2. `node_modules` 内 `*.pem`/`*.key` 等私钥文件不再被排除（相对 v0.7.6 回退），且与多处「私钥即使位于 node_modules 下仍排除」的声明及代码注释不符

- 位置：
  - `assets/credentials.cjs:102-109`：`if (inNodeModules) return false;` 在 `CREDENTIAL_PATTERN` 匹配之前提前返回；`*.pem`/`*.key` 不在 `CREDENTIAL_FILES` 精确集合（`:21-26`，只有 `id_rsa`/`id_ed25519`/`id_ecdsa`），于是 `node_modules` 下按关键词命名的私钥文件不再被排除，也不会被脱敏（`isConfigPath` 对 `node_modules` 返回 false，`:123-126`）。
  - `assets/credentials.cjs:93-95` 注释明确声称 `.env, private keys, .credentials.*, auth.json` 即使在包目录内也仍排除——与实现不符。
  - 文档同类声明：`docs/COMPATIBILITY.md:44`、`docs/RELEASE-0.7.7.md:49`、`README.md:30`、`CHANGELOG.md:7`、`RELEASE_NOTES.md:21` 与 `:76`、`lib/backup-docs.js:353`、`evidence/v0.7.7/ASSESS-0.7.7.md:10`。
- 证据（`E:\dsh-v077-review-fix-root\edge-probe.js` 实测 `isCredentialFile`）：
  - `data/profile/node_modules/pkg/private-key.pem` → `false`
  - `data/profile/node_modules/pkg/server.key` → `false`
  - `data/profile/node_modules/pkg/.env` → `true`、`data/profile/node_modules/pkg/secrets.json` → `true`（精确集合仍生效）
  - `data/home/storages/pkg/private-key.pem` → `true`
  - 注释自身提到「a real profile contains `private-key.pem` and `session-cookie.json`」（`assets/credentials.cjs:47`），而 DSH 插件正位于 `data/profile/node_modules`；若该真实私钥位于某个插件包目录下，v0.7.6 会排除、v0.7.7 会原样复制。
- 为什么必须修：这是安全声明与实现不一致，且相对 v0.7.6 在 `node_modules` 范围内取消了「private key 文件名」排除。虽然典型真实存储（`.credentials.*`、`.env*`、`auth.json`、`secrets.json`、`id_rsa` 等）仍受保护、真实私钥通常不在 `node_modules`，但文档已把「私钥仍排除」写成保证，且 `private-key.pem` 出现在作者真实 profile 的线索使残余风险不可忽略。
- 建议修复（二选一，并补测试）：
  - **方案 A（收紧代码，推荐）**：在 `if (inNodeModules)` 分支内保留高置信度私钥/密钥存储判定，例如 `base` 匹配 `/\.(?:pem|key|p12|pfx|jks|keystore)$/i` 且 `CREDENTIAL_PATTERN.test(base)`（`private-key.pem`、`server.key`、`api-key.pem` 等命中），以及 `(^|[._-])(credential|credentials|secret|secrets|cookie|password|passwd|api[._-]?key)([._-]|$)` 的配置/数据扩展名文件；同时保留 `token.json`/`tokens.json`/`dsh-cost-meter/token.json` 例外（现有测试 `test/credentials-test.mjs:27-28` 明确要求保留）。在 `test/credentials-test.mjs:34-45` 和 `test/v077-backup-integrity-test.mjs` 增加 `node_modules/pkg/private-key.pem` 与 `node_modules/pkg/server.key` 排除断言。
  - **方案 B（仅改文档/注释）**：把各处「真实凭据存储（`.credentials.*`、`.env*`、`auth.json`、私钥、`secrets.json` 等）即使位于 `node_modules` 下仍排除」改为「精确文件名的凭据存储（`.credentials.*`、`.env*`、`auth.json`、`id_rsa`/`id_ed25519`/`id_ecdsa`、`secrets.json`、`credentials.json`、`cookies`、`.netrc`）在 `node_modules` 下仍排除；`node_modules` 内不再按文件名关键词排除，包括 `*.pem`/`*.key` 私钥文件」。同步修正 `assets/credentials.cjs:93-95` 注释。该方案不改变行为，但明确告知用户残余风险。

### [低] 3. 插件覆盖审计「检查 `icon`/图标」的文档与证据声明超出实现

- 位置：
  - `assets/backup-scan.cjs:531-537` 注释与实现：仅当 `exports === undefined` 时检查 `main`/`module`，始终检查 `dsh.bundle.patch` 与 `exports` 目标；**从不读取 `m.icon`**，且注释明确「Icons are display metadata, not a runtime entry, so a missing icon is not a critical coverage gap」。
  - 与实现不符的声明：`docs/COMPATIBILITY.md:29`（「`main`/`module`/`exports`/图标/`dsh.bundle.patch` 入口文件缺失会产生关键缺口」）、`docs/RELEASE-0.7.7.md:55`（「检查……`main`/`module`/`icon`/`dsh.bundle.patch`/`exports` 目标……缺失产生关键缺口 `PLUGIN_RUNTIME_FILE_MISSING`」）、`CHANGELOG.md:9`（「`main`/`module`/`exports`/图标/`dsh.bundle.patch` 入口文件缺失会产生关键缺口」）、`evidence/v0.7.7/ASSESS-0.7.7.md:14`（「`package.json`、`main`/`module`/`icon`/`dsh.bundle.patch`/`exports` 目标」）。
- 证据：`assets/backup-scan.cjs:518-565` 全文无 `m.icon`；仅当清单用 `exports["./icon"]` 显式导出图标时（如 Packer 自身）才会被 `visitExports` 检查。`docs/COMPATIBILITY.md:29` 把「图标」列为关键缺口来源与代码注释相反。
- 为什么必须修：发行说明/兼容性文档对新增覆盖审计的范围做了不准确的保证；虽然不影响运行，但属于「夸大或与实现不一致」，且用户可能据此以为缺失图标会阻断 `coverage.complete`。
- 建议修复：最小改动是统一文档，从上述 4 处移除 `icon`/「图标」（或注明「仅当通过 `exports` 导出图标时才检查；顶层 `icon` 元数据不参与关键缺口判定」）；若希望真正覆盖图标，则在 `assets/backup-scan.cjs` 增加顶层 `m.icon` 检查并明确其 `critical` 级别（建议非关键，与现有注释一致），同步更新 `docs/BACKUP-FORMAT.md`/`COMPATIBILITY.md` 与测试。

---

## 三、非阻断建议与观察

1. **「真实宿主页面 boot 条目已实测出现」在当前证据集中无对应记录**：`docs/COMPATIBILITY.md:27`、`docs/RELEASE-0.7.7.md:35`、`CHANGELOG.md:6`、`evidence/v0.7.7/ASSESS-0.7.7.md:19` 称已实测宿主页面 `__DSH_BOOT__.entries` 出现 `dsh-environment-packer`；但当前 `evidence/v0.7.7/nl-restore-verification.json` 只记录 `/plugins/dsh-environment-packer/defaults` 与 smoke 路由 200（`verify-nl-targets.mjs` 未抓取页面/ boot 条目），原先记录 boot 条目的 `test/restore-host-test.mjs` 已随恢复 CLI 撤销（仅在 `evidence/v0.7.7/history/ASSESS-0.7.7.md:11,24` 中提及）。客户端模块解析本身有 `test/v077-compat-test.mjs:15-29`（Node `require.resolve('dsh-environment-packer/package.json')`）与真实宿主路由/加载佐证，风险低；建议在下次宿主复核时把 `__DSH_BOOT__.entries` 或客户端 JS 资源 200 写入证据，或在文档中改为可追溯的表述。
2. **`nl-restore-verification.json` 字段 `credentialFileNotRestored` 命名易误读**：A 为 `false`（`evidence/v0.7.7/nl-restore-verification.json:12`）、B 为 `false`（`:101`）。该值是 `!exists(target/.credentials.yaml)`（`.research/verify-nl-targets.mjs:104,146`）；由于沙箱宿主启动时自行生成了 `.credentials.yaml`，所以为 `false`，并非「备份里的凭据被恢复」。`ASSESS-0.7.7.md:56` 已口头说明，但 JSON 字段本身读起来像相反结论。建议改名为 `backupCredentialAbsentBeforeHostBoot` 或记录 `hostCreatedOwnCredentialFile`，避免后续误读。
3. **不兼容插件停用措辞（DSH 0.3 行插件 vs bundle）**：`docs/AGENT-RECOVERY.md:110` 与 `lib/backup-docs.js:324` 写「可在用户同意下暂时从 `dsh.profile.bundles` 移除并标 `disabled: true`」。DSH 0.3 中普通插件是 `cordis.patch.yml` 的行（`disabled: true`），`dsh.profile.bundles` 是 bundle 层加载列表；场景 B 的独立 Agent 实际做法是保留 bundle 列表、在 patch 行上 `disabled: true`（`targetB2/.../cordis.patch.yml`），结果正确。建议改为「行插件在 `cordis.patch.yml` 对应条目设 `disabled: true` 或移除其行；bundle 层才从 `dsh.profile.bundles` 移除；均保留依赖、文件与原配置」，与 `docs/01-restore.md` 阶段 3 的表述保持一致。
4. **`evidence/v0.7.7/regression-v0.7.7.json` 的本地绝对路径**：HEAD `e964391` 中 `:9` 为 `"isolatedRoot": "<test-root>"`，属于本机测试根绝对路径（非私人账号或真实 DSH 数据，且不在 TGZ 内）。审查期间该行已被其他成员改为 `"<test-root>"`（工作树当前为未提交修改）。**请确保该脱敏修改随本次发行提交**；否则仓库 HEAD 仍带本机路径（低风险，仅隐私卫生）。
5. **标签/远端尚未切换（发行操作前提，非产品缺陷）**：当前 `git show-ref` 显示本地 annotated tag `v0.7.7`（对象 `1b11a3f…`）仍指向被纠正的 `47c298f`，`origin/main` 也仍在 `47c298f`，本地 `main` 领先 1 个提交（`e964391`）。而 `docs/RELEASE-0.7.7.md:9-10`、`RELEASE_NOTES.md:9` 已以完成时态写「旧 Release/Tag 已撤回并重建」。请在 PASS 后按文档执行：推送 `main`、force-update `v0.7.7` 到纠偏提交、重建 GitHub Release 并替换两个资产，最后从远端复核 `SHA256SUMS.txt` 与 `a10daf0e…`/220,871 字节一致；否则用户从 `v0.7.7` 标签/Release 下载到的仍是含恢复 CLI 的旧候选（`1ff70d50…`，240,703 字节）。`evidence/v0.7.7/RELEASE-IDENTITY-initial.json` 已正确记录旧资产身份，`docs/RELEASE-0.7.7.md:7-11`、`RELEASE_NOTES.md:5-9,62-66` 对旧/新哈希的透明记录一致。
6. **证据字节口径混用**：`evidence/v0.7.7/nl-restore-scenarios.json:13-14`、`:33-34` 与 `fixtures.json` 写 backup A `files: 104, bytes: 901904`；104 是 `checksums.sha256` 行数（含 `manifest.json`，不含 `checksums.sha256`），而 901,904 是 `index/summary.json` 的 `contentBytes`（91 个采集文件，不含生成的 docs/index/meta/README/manifest）。两者都是真实值但口径不同，建议标注 `files` 为 checksum 条目数、`bytes` 为 `contentBytes`（`manifest.counts.bytes=936,721` 为整目录口径），避免复核时误以为不一致。
7. **`test/credentials-test.mjs:154-158` 与 `:174-178` 重复了同一段断言（第 7 节）**：无害，建议删去一份。
8. **历史遗留（本轮范围外、仅报告）**：`docs/RELEASE-0.6.1.md:7`、`evidence/v0.7.6/ASSESS-0.7.6.md:21`、`evidence/v0.7.6/full-regression-v0.7.6.json` 等旧文件含 `C:\Users\37938\.dsh` 或 `E:\DSH-Test-Root` 等本机路径；`evidence/v0.7.7/history/ASSESS-0.7.7.md` 引用了已删除的 `test/restore-*.mjs`（历史记录，已明确标注为历史）。均为历史文件，不随 TGZ 发行，本轮不要求清理。
9. **`assets/backup-scan.cjs:42` 的 `PACKER-RESTORE-RESULT.json`**：经 `git show 0133770:assets/backup-scan.cjs` 核对，v0.7.6 基线即存在（备份任务结果文件忽略项），不是本轮新增的恢复 CLI 残留；`OMIT_HOME` 的 `.packer-restore` 项已按纠偏要求移除（`git diff 47c298f..e964391` 已确认，仅此一处变动）。
10. **`redactLineText` 对 YAML 块标量内容也会做流式映射匹配**（例如 `prompt: |` 正文中的 `{ token: "abc" }` 会被清空）：属于对 v0.7.6 行式行为的小幅扩大，输出仍是合法 YAML、不会泄漏；若希望保留此类正文，可在块标量范围内跳过匹配。非阻断。

---

## 四、实际检查的文件 / 测试 / 证据与结果

### 4.1 Git 与范围

| 检查 | 结果 |
|---|---|
| `git status` / `git log --oneline -6` | 开始时干净；HEAD `e964391`，父 `47c298f`（旧 v0.7.7，tag 仍在此），`0133770`（v0.7.6）。审查结束时 `M evidence/v0.7.7/regression-v0.7.7.json`（他人并发脱敏，见建议 4） |
| `git show --stat e964391` | 44 files changed, 1295 insertions(+), 3230 deletions(-)；删除 `lib/restore.js`(1441)、`lib/semver-lite.js`(197)、`bin/restore.mjs`(197)、`test/restore-test.mjs`(647)、`test/restore-host-test.mjs`(285)；新增 `AGENTS.md`(57)、`test/v077-scope-test.mjs`(60)、`evidence/v0.7.7/nl-restore-*`、`RELEASE-IDENTITY-initial.json` 等 |
| `git diff --stat 0133770..e964391 -- index.js client.js package.json lib assets bin locale docs test` | 29 files，+1223/-199；确认净改动仅为兼容/凭据/覆盖审计/指南/测试 |
| `git diff 47c298f..e964391 -- assets/backup-scan.cjs package.json client.js locale` | `OMIT_HOME` 移除 `.packer-restore`；`description` 不再含 restore CLI；`files` 增加 `AGENTS.md`；`client.js` 帮助改为自然语言恢复说明；locale 描述更新；`engines.dsh` 由范围改为精确 `0.3.0-rc.4` |
| 工作树恢复残留扫描（全部 `*.js/cjs/mjs/ps1/json/md/yml/txt`，排除 evidence/dist/.research/vendor） | 无 `bin/restore.mjs`、`lib/restore.js`、`semver-lite.js`、`restoreBackup`、`--apply`、`--force`、`.packer-restore` 功能残留；命中仅为禁止性说明（`AGENTS.md:37`、`CHANGELOG.md:5`、`RELEASE_NOTES.md:26,81`、`docs/RELEASE-0.7.7.md:66-67`）与边界测试（`test/v077-scope-test.mjs:22,31,44`、`test/v077-compat-test.mjs:28`、`test/v077-release-consistency-test.mjs:33`） |
| `index.js` 全文 | 路由仅 `defaults`(GET)、`cold-backup`(POST)、`recover-cold-task`(POST，冷备份任务锁恢复)、`open-folder`(POST)；`sameOrigin` 回环别名分支仅接受 loopback→loopback 且端口一致、Host 必须等于 Origin；`resolveDshHome` 与官方语义一致；`ensureRoute` 按 `routeServer` 实例重注册；`__internals` 导出 `resolveDshHome`/`sameOrigin` |
| `assets/credentials.cjs` 全文 + 相对 v0.7.6 diff | 根因修复成立：`node_modules`、代码/文档/媒体/二进制及未知扩展名不再按关键词误删；精确凭据存储（`.credentials.*`、`.env*`、`auth.json`、`secrets.json`、`id_rsa` 等）与 `prod.env` 仍排除；JSON/YAML 脱敏支持带引号键、单行流式映射（`!!js` 标签实测可重新解析）；>64 MiB 流式扫描分支存在；发现必须修复 2 |
| `assets/backup-scan.cjs` 全文 | Mnemon 优先 `cliPath`（`/mnemon/.test(e.id) && e.config.cliPath`；`entries()` 保证 `config` 为对象，无空引用风险），缺失写 `MNEMON_RUNTIME_NOT_CAPTURED`/`MNEMON_RUNTIME_SOURCE_MISSING`，来源不一致写 `MNEMON_RUNTIME_SOURCE_UNPROVEN`；插件运行时审计按 `package.json`/`main`/`module`/`dsh.bundle.patch`/`exports`（含通配）检查并写 `PLUGIN_RUNTIME_FILE_MISSING`(critical)；`isSecretKey`/`isCredentialFile` 调用点正常；发现必须修复 3（`icon` 声明） |
| `lib/folder-backup.js` 全文 | 凭据排除/脱敏/opaque/大配置记录写入 `credentials` 并进入 manifest 与 `meta/coverage.json`；YAML 脱敏后 `Y.load(..., {json:true})` 校验，失败 `CREDENTIAL_REDACTION_INVALID`；覆盖审计 `complete = !gaps.some(critical)` 正确；发现必须修复 1（audit 计数/写序） |
| `lib/backup-docs.js` 全文 | 指南覆盖完整性/缺口、版本差异、目标现有数据、同名与 SQLite 冲突不做文件级合并、保留目标凭据/模型配置、不兼容插件、缺失运行时、`.pre-restore` 保护、恢复后验证；明确「本指南是给 Agent 的指导，不是 Packer 的功能清单」「Packer 不提供恢复命令」；生成的备份 A `docs/01-restore.md`–`05-limits.md`/`README.md` 无 `restore.mjs`/`--apply`/`--force`/`lib/restore` |
| `lib/collect-version.js`、`bin/cold-processes.ps1` | 与 v0.7.6 diff 一致；`resolveDshVersion` 依次尝试显式根/`DSH_DESKTOP_ROOT`/`dirname(execPath)`/argv 内嵌 `app.asar`；进程判定 `$sameRuntime -or ($isDesktopName -and ($referencesHome -or $targetIsDefaultHome)) -or $referencesHome`，语义与 `docs/COMPATIBILITY.md:33,46` 一致；`cold-processes.ps1` PowerShell 解析 0 错误 |
| `client.js`（相对 v0.7.6） | 仅版本 0.7.7、结果卡覆盖缺口警示（`details?.complete===false`）、帮助页自然语言恢复说明；`恢复` 相关文案仅为复制自然语言指令/`COLD_RECOVERED` 冷任务恢复，无恢复按钮/命令 |
| `cordis.patch.yml` | 仅 `insert: environment-packer / dsh-environment-packer`，无恢复相关配置 |

### 4.2 文档与规范

| 文件 | 结果 |
|---|---|
| `AGENTS.md`（新增） | 永久规范完整：备份/自然语言恢复边界、禁止清单（含 `--apply`/`--force`、恢复事务日志）、合法修复保留、`engines.dsh` 精确版本、独立 Agent 隔离恢复验证、最高安全纪律。`test/v077-scope-test.mjs` 仅检查其含「不得/禁止/唯一正式支持」及不含 `node bin/restore.mjs` |
| `README.md` / `README.en.md` | 包含永久规范引用、0.3.0-rc.4 精确声明、凭据/覆盖审计/Mnemon 说明；下载链接指向 v0.7.7 Release；无恢复 CLI；与英文版内容对应 |
| `docs/AGENT-RECOVERY.md`、`docs/BACKUP-FORMAT.md` | 覆盖任务要求的全部恢复指南要点；声明是 Agent 指南而非 Packer 功能；恢复侧约定明确「不属于 Packer 功能」；仅「不兼容插件从 bundles 移除并标 disabled」措辞可优化（建议 3） |
| `docs/COMPATIBILITY.md`、`docs/RELEASE-0.7.7.md`、`CHANGELOG.md`、`RELEASE_NOTES.md` | 与实现总体一致且透明记录纠偏与旧/新哈希；发现必须修复 3 与建议 1 |
| `dist/RELEASE-NOTES-0.7.7.md` 与 `RELEASE_NOTES.md` | SHA-256 完全相同（`Get-FileHash` 相等） |
| `docs/UPGRADE-ROLLBACK.md`、`docs/CLEANUP.md`、`docs/PROVENANCE.md`、`docs/ui-design.md`、`docs/BUILD-TEST.md` | diff 已核对；无恢复 CLI；`PROVENANCE` 如实记录初始候选曾新增恢复引擎/SemVer 子集并已全部移除；`BUILD-TEST` 列出新测试与自然语言恢复验证流程 |

### 4.3 实际运行的测试（均在隔离根 `DSH_PACKER_TEST_ROOT=E:\dsh-v077-review-fix-root`，`TEMP/TMP` 指向其 `temp` 子目录；未运行容量测试）

| 命令 | 结果 |
|---|---|
| `node test\v077-scope-test.mjs` | PASS，`checks: 8`，`productBoundary: backup-only / natural-language restore` |
| `node test\v077-compat-test.mjs` | PASS，`checks: 5` |
| `node test\v077-backup-integrity-test.mjs` | PASS，`checks: 3`（约 3.8s） |
| `node test\credentials-test.mjs` | PASS，`checks: 7` |
| `node test\v077-release-consistency-test.mjs` | PASS，`bytes: 220871`，`sha256: a10daf0e…7098`，`files: 65`，`checks: 7` |
| `node test\v075-regression-manifest.mjs` | PASS，`formalEntries: 21`，`nodeEntries: 15`，`powerShellEntries: 6`，`checks: 8` |
| `node test\folder-backup-test.mjs`（可选） | PASS，`files: 24`，`bytes: 35447`，`sessions: 2`，`redacted: 2`，`checks: 10` |
| `node test\client-bundle-test.mjs`（可选） | PASS，`checks: 30`，`tabs: 3` |
| `node test\session-index-test.mjs`（可选） | PASS，`sessions: 4`，`mismatched: 1`，`checks: 7`，`files: 22` |

说明：`test/v077-backup-integrity-test.mjs` 使用 `os.tmpdir()`（受 `TEMP` 环境变量约束，已指向隔离根），其余使用 `DSH_PACKER_TEST_ROOT`；未运行 `folder-capacity-test.mjs`、`ui-overview-test.mjs`、`cold-retention-test.mjs`、`tgz-test.mjs`、`v074-*`、`run-regressions.mjs`（证据 `regression-v0.7.7.json` 声称 14 项通过，本次独立复核其中 9 项，含全部 4 个 v077 测试）。

### 4.4 发行候选 TGZ 独立核对

- `Get-FileHash dist\dsh-environment-packer-0.7.7.tgz -Algorithm SHA256` = `A10DAF0E227BC0478653E63690D5B211ED49F82C37C535C1AF6EB17135407098`，长度 220,871 字节，与 `dist\SHA256SUMS.txt` 及任务期望一致。
- 独立解析 gzip→ustar：74 个条目（含目录），65 个文件；含 `package/AGENTS.md`、`package.json`、`index.js`、`client.js`、`lib/*`、`assets/*`（含 `credentials.cjs`/`backup-scan.cjs`）、`bin/*`（无 `restore.mjs`）、`docs/*`（含 `AGENT-RECOVERY.md` 与 `RELEASE-0.7.7.md`）、`locale/en.json`/`zh.json`、`vendor/js-yaml.LICENSE`/`vendor/js-yaml.mjs`、`icon.svg`、`cordis.patch.yml`；**不含** `test/`、`evidence/`、`dist/`、`.research/`、`bin/restore.mjs`、`lib/restore.js`、`lib/semver-lite.js`、任何凭据/真实数据/日志/`.exe`。
- 白名单双向核对（`E:\dsh-v077-review-fix-root\tgz-whitelist-check.js`）：`package.json#files` 展开 64 个文件全部在 TGZ 中；TGZ 仅多出 npm 自动包含的 `package.json`（65 个）。
- `v077-release-consistency-test.mjs` 解包后逐文件 SHA-256 与工作树 65/65 一致，并核对 `package.json` 的 `version`/`engines.dsh`/`exports`。

### 4.5 证据与真实目标目录（只读复核 `E:\dsh-v077-nl-test`）

| 检查 | 结果 |
|---|---|
| 备份 `A-DSH-Backup-v077` | `checksums.sha256` 104 行全部匹配、0 缺失、0 额外文件（仅多 `checksums.sha256` 自身）；`manifest`: packer 0.7.7、sourceDsh 0.3.0-rc.4、`coverage.complete=true`、`gaps=[]`、`credentials.excludedFiles=1/redactedFiles=2`；`coverage.audit` 计数错误见必须修复 1；源合成假密钥 `sk-synthetic-FAKE-0123456789abcdef` 在该备份出现 0 次；`data/home/.credentials.yaml` 被排除（`meta/coverage.json` 记录） |
| 备份 `B2-DSH-Backup-v076` | 25/25 checksum 通过、无额外文件；`packer.version 0.7.6`、`source.dshVersion 0.2.2-rc.5`、无 `coverage.complete` 字段（旧格式）；源假密钥 0 次 |
| `targetA/home` | `profiles/targetweb`：bundles `[dsh-base, dsh-web-app, dsh-environment-packer, packer-smoke-plugin]`（旧插件不在 bundles）；`node_modules` 含 `dsh-environment-packer`(含 `assets/credentials.cjs`)、`packer-smoke-plugin`、`packer-old-plugin`；deps 保留 `packer-old-plugin`；`sessions`: `session-host1`、`session-skip2`；`workspace.json` 为 `w-source-a`（path/title/sessionIds 与备份一致）；`memory` 两份 `.md`（含 cookie 关键词文档）已恢复；`cordis.patch.yml` smoke `marker=source-smoke`、`model=source-model`、`apiKey=""`；`.pre-restore-20261220-145500` 存在；`.credentials.yaml` 为沙箱宿主自行生成的授权记录（非备份内容，源假密钥 0 命中） |
| `targetB2/home` | bundles 仅 `[dsh-base, dsh-web-app]`；`plugin-good`/`plugin-old` 文件均在 `node_modules`；`cordis.patch.yml` 中 `plugin-good` 行启用（`label=legacy-good`、`apiKey=""`）、`plugin-old` 行 `disabled: true` 且 `config.keep=legacy-old-config` 保留；`sessions`: `session-v076`；`workspace.json` 为 `w-legacy`（path/title/sessionIds 保持）；`memory/legacy-memory.md`、`storages/legacy/state.json` 存在；`.pre-restore-20261220-225033` 存在；源假密钥 0 命中 |
| `targetC2/home` | `sessions` 仅 `session-host1`、`session-target-only`（无 `session-skip2`）；`workspace.json` 保留目标 `w-target-c`（title `Target Workspace C`、原时间戳）并合并 `session-host1` 到 `sessionIds`；`AGENTS.md` 保留目标原文，冲突副本在 `agent-work/conflicts/AGENTS.md.from-backup`；`memory` 保留 `target-memory.md` 并恢复两份备份文档；`.credentials.yaml` 保留目标 `refs.TARGET_KEEP_API_KEY=sk-target-fake-KEEP-DO-NOT-CHANGE`（另含宿主追加的 `records` 授权，属 DSH 行为）；`cordis.patch.yml` 保留目标 `marker=target-smoke-KEEP`、`model=target-current-model-KEEP`、`apiKey=sk-target-fake-KEEP-DO-NOT-CHANGE` 并合并备份 `smokePreset`；`packer-old-plugin` 文件保留、不在 bundles；`.pre-restore-20261220` 快照存在；全目标源假密钥 0 命中 |
| 宿主真实运行痕迹 | `targetA/agent-work/host.stdout.log`：`dsh web: http://127.0.0.1:4811/?token=…`；`targetC2/agent-work/run4-defaults.json`/`run4-smoke.json` 记录 `HTTP=200` 及 `version 0.7.7`/`dshVersion 0.3.0-rc.4`、C 的 smoke 配置与会话读取 `ok:true`；`targetB2/agent-work/legacy-good-response.txt` 记录 `HTTP/1.1 200 OK` 与 `plugin-good`/`session-v076` 读取 `ok:true`；`nl-restore-verification.json` 由 `.research/verify-nl-targets.mjs` 从实际目录读取并启动沙箱宿主后写出，非手写 |
| 场景 C 夹具修正 | `targetC/home/.credentials.yaml` 当前内容为非法嵌套 `targetKeep:\n  apiKey: …`，与 `ASSESS-0.7.7.md:55`、`nl-restore-scenarios.json:109` 描述一致；`fixtures-c2.json` 存在；`targetC2` 为重跑后的干净目标。说明诚实、合理，非 Packer 缺陷 |
| `ASSESS-0.7.7.md`、`COMPAT-AUDIT-0.3.0-rc.4.md`、`RELEASE-IDENTITY-initial.json`、`history/` | 当前根目录为纠偏后记录；旧错误范围记录仅在 `history/`；旧 TGZ 240,703 字节/`1ff70d50…` 与 `RELEASE-IDENTITY-initial.json` 一致；审计文档已脱敏本地路径并在开头注明纠偏后注 |

### 4.6 额外探针（脚本放在隔离根 `E:\dsh-v077-review-fix-root`，不进入仓库）

- `edge-probe.js`：验证 `isCredentialFile` 在 `node_modules` 内的 `.env`/`secrets.json`/`id_rsa` 仍排除，但 `private-key.pem`/`server.key` 不排除（必须修复 2）；验证 `redactJsonText` 对 `dependencies` 中名为 `token`/`cookie` 的包名会把版本字符串清空（极端场景，DSH Profile 依赖为插件名，暂不构成实际风险）；验证 YAML 块标量内流式映射会被清空（建议 10）。
- `yaml-js-probe.js`：含 `!!js dshHomePath(...)` 与 `!!js process.env.X === "1"` 的 `cordis.patch.yml` 在脱敏 `apiKey`/`token` 后以 `{json:true}` 和默认 schema 重新解析均成功。
- `tgz-whitelist-check.js`：TGZ 与 `package.json#files` 白名单双向核对（无缺失，仅多 `package.json`）。

---

## 五、安全边界确认

- **未访问正式环境**：未读取、写入、修改、停止或重启 `C:\Users\37938\.dsh`、`D:\DSH-Data`、正式 DSH 安装目录或任何正式 DSH 进程；未按进程名查询/结束 DSH；未使用 `cmd.exe`；未启动/停止宿主（因此没有任何 PID 需要清理）。
- **未改动受保护内容**：除本报告 `E:\dsh-environment-packer-v077-fix\.research\REVIEW-v077-correction.md` 外，未修改仓库任何源码/测试/配置/证据，未创建 git 提交；对 `E:\dsh-v077-nl-test` 仅做只读列目录/读取；`review-check.js` 等探针脚本只写在隔离测试根 `E:\dsh-v077-review-fix-root`。
- **隔离测试**：所有运行的测试均设置 `DSH_PACKER_TEST_ROOT=E:\dsh-v077-review-fix-root`、`TEMP`/`TMP=E:\dsh-v077-review-fix-root\temp`；测试代码使用合成数据与 `mkdtemp` 临时目录，未设置正式 `DSH_HOME`。
- **敏感数据检查**：当前轮新增/修改的生产代码、文档、证据未发现作者真实凭据、真实会话/记忆、个人邮箱或 `C:\Users\37938\.dsh` 等私人路径；TGZ 内不含凭据、真实数据或测试产物。仅发现：
  1. HEAD 的 `evidence/v0.7.7/regression-v0.7.7.json:9` 为本机测试根路径 `E:\dsh-v077-fix-test-root`（已被并发修改为 `<test-root>`，待提交；见建议 4）；
  2. 历史文件 `docs/RELEASE-0.6.1.md:7`、`evidence/v0.7.6/*` 含 `C:\Users\37938\.dsh`/`E:\DSH-Test-Root`（v0.7.6 既有，非本轮新增，不在 TGZ 内）；
  3. 空/测试用假密钥（`sk-synthetic-FAKE-…`、`sk-target-fake-KEEP-DO-NOT-CHANGE`）仅存在于隔离测试夹具与目标/证据中，属合成数据；`nl-restore-verification.json` 的宿主日志 token 已脱敏为 `<ephemeral>`。
- 未发现任何正式环境访问风险或真实敏感数据泄漏；`evidence/v0.7.7/history/` 保留旧范围记录且不含真实凭据/路径（除公开的 GitHub 账号名）。

---

## 六、审查局限

1. 未自行启动沙箱宿主；A/B/C 宿主行为依据实际目标目录、宿主 stdout/stderr、`run*-defaults/smoke.json`、`legacy-good-response.txt`、`verify-nl-targets.mjs` 与 `nl-restore-verification.json` 的交叉核对，未重新抓取页面/DOM 或 `__DSH_BOOT__.entries`（因此建议 1 的 boot 条目声明无法由本次独立复核证实）。
2. 未运行容量测试 `folder-capacity-test.mjs`、`cold-retention-test.mjs`、`ui-overview-test.mjs`、`tgz-test.mjs`、`v074-inode-precision.cjs`、`v074-ps1-encoding.cjs` 及 `cold-*` PowerShell UI 测试；对 `regression-v0.7.7.json` 的 14 项结论只独立复核了其中 9 项（含全部 v077 与凭据/回退相关测试）。
3. 未访问 GitHub 远端/Release API，无法确认旧 Release 是否已撤回、`SHA256SUMS.txt` 远端内容是否已替换；仅根据本地 Git 状态确认 `v0.7.7` 标签与 `origin/main` 仍指向旧提交（建议 5）。
4. 按安全边界未检查作者真实 `DSH_HOME`，因此无法确认真实环境中 `private-key.pem` 等文件的具体位置；必须修复 2 的风险判断基于 `assets/credentials.cjs` 注释给出的真实 profile 线索与代码路径推演。
5. 审查期间工作树存在他人并发修改（`regression-v0.7.7.json`），最终提交内容以主 Agent 提交为准；若后续其他文件再改动，需重新核对 TGZ 与工作树一致性。
