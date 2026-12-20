> 说明：本文件为独立 Reviewer 原始报告的归档副本，已将本机绝对路径脱敏；不包含作者真实凭据或正式环境数据。

# Environment Packer v0.7.7 同版本纠偏候选 — 最终独立审查报告

- 审查日期：2026-12-20
- 审查对象：`E:\dsh-environment-packer-v077-fix`（本地 `main` = `3b238203af08386086faab10ed8a125415795193`，父 `e964391`，其父 `47c298f` 为被纠正的初始 v0.7.7，`0133770` 为 v0.7.6 基线；工作树干净）
- 发行候选：`dist\dsh-environment-packer-0.7.7.tgz`（**221,675 字节**，SHA-256 `0629e5145335ce38cff337e387f099f1fd41019856df8fa4dcf027bb4394a271`）
- 前次审查：`.research\REVIEW-v077-correction.md`（对 `e964391` 给出 CHANGES_REQUESTED，3 项必须修复）
- 审查角色：未参与开发、恢复测试与证据生成的独立 Reviewer。仅写入本报告；未修改源码/测试/配置/证据，未创建 git 提交，未启用/停止任何宿主进程。
- **结论：PASS**（前次 3 项必须修复全部关闭；本轮未发现新的阻断或高风险缺陷；另有若干低风险非阻断建议，见第四节）

---

## 一、前次必须修复逐项状态

### 1. `coverage.audit` 计数与 `meta/coverage.json` 写序 — **已关闭**

- 实现（`lib/folder-backup.js`）：
  - `:435-447`：写入循环与生成文档之后，取 `finalAudit = manifest.coverage.audit`，用**写入期最终** `credentials` 回填 `excludedCredentialFiles`/`redactedConfigFiles`/`opaqueConfigFiles`，并设 `writtenFiles = records.length + 1`（即含随后写出的 `meta/coverage.json`）。此时 `meta/coverage.json` 才首次序列化并写出（原提前放入 `jsons` Map 的条目已删除），因此其 `audit` 与 `manifest.coverage.audit` 引用同一最终值；`credentials` 块同样取自最终数组。
  - `:457-462`：`manifest.counts.files`/`verification.files` 在 `records` 定稿（含 coverage.json、不含 manifest.json/checksums）后赋值；随后断言 `manifest.coverage.audit.writtenFiles === records.length`，不符即 `COVERAGE_AUDIT_COUNT_MISMATCH`（`lib/folder-backup.js:462`）。
  - `:321-329`、`:325`：`capturedFiles` 保留 inventory 阶段候选数，并新增 `capturedFilesNote` 明确口径（"inventory-stage candidates; writtenFiles is the final content-file count (generated docs/index/meta included, manifest.json and checksums.sha256 excluded)"）。
- 测试：`test/v077-backup-integrity-test.mjs:143-154` 实际断言 `cov.audit deepEqual manifest.coverage.audit`、`writtenFiles === manifest.counts.files`、audit 三项计数分别等于 `manifest.credentials.*Files` 与 `cov.credentials.*.length`，并对 `excluded >= 5`、`redacted >= 2`、`opaque === 1` 做数值断言，且检查 `private-key.pem` 以 `credential-file` 记入 `credentials.excluded`。
- 独立复核：运行该测试 PASS（`checks: 3`）；另在隔离根运行自写探针 `E:\dsh-v077-review-final-root\probe.mjs` 生成小型合成备份并核对产物：
  - `manifest.counts.files=27`、`manifest.coverage.audit.writtenFiles=27`；
  - `manifest.coverage.audit` 与 `meta/coverage.json.audit` **完全相等**，且含 `writtenFiles: 27`；
  - `excludedCredentialFiles=4=manifest.credentials.excludedFiles=cov.credentials.excluded.length`，`redactedConfigFiles=2`、`opaqueConfigFiles=0` 同样一致；
  - `capturedFiles=15`（inventory 候选），与 `writtenFiles=27` 的口径差异已由 `capturedFilesNote` 解释。
- 结论：原缺陷（计数恒为 0、`meta/coverage.json` 缺 `writtenFiles`、两者不一致）已消除，测试能真实拦截回归。

### 2. `node_modules` 内私钥/密钥库排除 — **已关闭**（保留一项低风险边界，见第四节建议 2）

- 实现（`assets/credentials.cjs`）：
  - `:65` `KEY_STORE_EXTENSION = /\.(?:pem|key|p12|pfx|jks|keystore)$/i`；`:66` `PUBLIC_KEY_FILE = /^(?:public|pub|cert|certificate|ca|chain|root)([._-]|$)/i`；`:117-121` 在 `inNodeModules` 分支内改为 `if (KEY_STORE_EXTENSION.test(base) && !PUBLIC_KEY_FILE.test(base)) return true; return false;`。
  - 精确凭据集合（`.credentials.*`、`.env*`、`auth.json`、`secrets.json`、`id_rsa` 等）判断仍在 `node_modules` 分支之前，不受影响。
  - 注释 `:61-64`、`:113-116` 与实现一致；文档（`docs/COMPATIBILITY.md:44`、`docs/RELEASE-0.7.7.md:49`、`README.md:30`、`README.en.md:30`、`CHANGELOG.md:7`、`RELEASE_NOTES.md:21,76`、`evidence/v0.7.7/ASSESS-0.7.7.md:10,27`）声明"真实凭据存储（含私钥）即使位于 `node_modules` 下仍排除"，与实现相符。
- 测试：`test/credentials-test.mjs:29-31` 保留 `public.pem`/`ca-cert.pem`/`cert.pem`，`:48-50` 排除 `private-key.pem`/`server.key`/`certs/client.p12`；`test/v077-backup-integrity-test.mjs:55-60` 夹具与断言覆盖 node_modules 私钥与公开证书。
- 独立复核（探针 `isCredentialFile` + 真实合成备份）：
  - 排除：`node_modules/pkg/private-key.pem`、`server.key`、`certs/client.p12`、`store.pfx`、`app.jks`、`app.keystore`、`rootCA.pem`、`pkg/.env`、`secrets.json`、`id_rsa`、`home/node_modules/pkg/.credentials.yaml`；备份产物中确实不存在 `private-key.pem`、`server.key`、`client.p12`、`.credentials.yaml`。
  - 保留：`node_modules/.../assets/credentials.cjs`、`lib/webdav-secret.js`、`lib/token.mjs`、`dsh-cost-meter/token.json`、`public.pem`、`ca-cert.pem`、`cert.pem`、`certificate.pem`、`chain.pem`、`root.pem`、`pub.pem`、`public-key.pem`，以及 `memory/cookie-notes.md`；备份产物中上述文件均存在。
  - `credentials-test.mjs` 实际 PASS（`checks: 7`）。
- 残留边界：因公开前缀例外作用于所有密钥扩展名，`node_modules/pkg/ca.key`、`root.key`、`cert.key` 不排除且内容进入备份（探针实测 `ca.key` 的假密钥材料出现在备份中）。经 `git show 0133770:assets/credentials.cjs` 实测，v0.7.6 **同样**不排除这些名字（非本轮回归），且当前文档明确写出了 `public/cert/ca/chain/root` 前缀例外，文档与实现一致。列为非阻断加固建议。

### 3. 覆盖审计 `icon` 夸大声明 — **已关闭**

- `assets/backup-scan.cjs` 实现不变（`:531-537` 注释：顶层 icon 是展示元数据，缺失不算关键缺口；仅 `exports` 目标被检查）。
- 文档已移除"顶层 icon 缺失产生关键缺口"的表述并与实现对齐：
  - `docs/COMPATIBILITY.md:29`："…入口文件缺失（以及通过 `exports` 导出的图标路径缺失）…；顶层 `icon` 元数据仅用于展示，不参与关键缺口判定。"
  - `docs/RELEASE-0.7.7.md:55`："…顶层 `icon` 展示元数据不参与关键缺口判定，仅当通过 `exports` 导出图标时检查。"
  - `CHANGELOG.md:9`："…（含通过 `exports` 导出的图标路径；顶层 `icon` 仅作展示元数据）…"
  - `evidence/v0.7.7/ASSESS-0.7.7.md:14`（并新增 `:28` 修复记录）同口径。
- 全仓（排除 `history/`、旧版本 release notes、UI 样式与 `docs/ui-design.md` 的界面图标描述、`PROVENANCE.md` 的第三方图标说明）不再有"顶层 icon 缺失→关键缺口"的声明；TGZ 内文档与工作树逐文件一致（`v077-release-consistency-test.mjs` PASS）。

---

## 二、前次非阻断建议的处理情况

| 前次建议 | 状态 | 证据 |
|---|---|---|
| 1. 真实宿主 boot 条目/客户端 bundle | **已落实**（A、C） | `.research/verify-nl-targets.mjs` 新增 `checkClientBoot()`：抓取真实宿主 `GET /` 页面 HTML，正则匹配 `"id":"dsh-environment-packer","url":"…"`，再请求该 bundle URL 并检查响应含 `__ModuleLoader__`；`evidence/v0.7.7/nl-restore-verification.json` 的 `A.clientBoot`/`C.clientBoot` 记录 `pageStatus:200, clientBootEntry:true, clientBundleStatus:200, clientBundleHasModuleLoader:true`；`nl-restore-scenarios.json:65-66,132-133` 与结论同步。旁证：`targetA/home/.credentials.yaml` 内宿主自生成授权记录含 `directory: http:5165`，与 JSON `A.hostLogTail` 端口 5165 一致，说明该 JSON 确由真实宿主重启产生。B 未记录 `clientBoot`（脚本未对 B 调用），见第四节建议 4 |
| 2. `credentialFileNotRestored` 字段易误读 | **已替换** | 已改为 `hostGeneratedCredentialsFile: true` 与 `sourceFakeKeyHitsInTargetHome: 0`（A `:12-13`、B `:108-109`、C `:175-176`）；全仓（除前次审查报告本身）无 `credentialFileNotRestored` 残留；值由脚本实际计算（`exists(home/.credentials.yaml)`、全文扫描合成假密钥） |
| 3. 不兼容插件停用措辞 | **已落实** | `docs/AGENT-RECOVERY.md:110` 与 `lib/backup-docs.js:324` 均改为"普通行插件在 `cordis.patch.yml` 对应条目设 `disabled: true` 或移除其行；bundle 层才从 `dsh.profile.bundles` 移除；均保留文件、依赖与原配置"；用最终代码生成的合成备份 `docs/04-plugins.md` 实测输出该新措辞；全仓无"从 bundles 移除并标 disabled"旧表述 |
| 4. `regression-v0.7.7.json` 本地路径脱敏随发行提交 | **未处理** | HEAD `3b23820` 的 `evidence/v0.7.7/regression-v0.7.7.json:9` 仍为 `"isolatedRoot": "<test-root>"`；根因是 `.research/collect-evidence.mjs:8,56` 默认写入该绝对路径。属低风险隐私卫生（非凭据、非正式环境路径、不在 TGZ 内），按非阻断遗留记录，见第四节建议 1 |
| 5. 标签/远端切换 | 发行操作前提 | 当前 `refs/heads/main=3b23820`，`refs/remotes/origin/main=47c298f`，`refs/tags/v0.7.7=1b11a3f`（仍指向旧 `47c298f`）。PASS 后仍需按 `docs/RELEASE-0.7.7.md:10`、`RELEASE_NOTES.md:5-9` 推送 `main`、重建/force-update tag 与 Release、替换资产，并从远端复核 `SHA256SUMS.txt` 与 `0629e514…`/221,675 字节一致；否则从 tag/Release 下载到的仍是含恢复 CLI 的旧候选（`1ff70d50…`/240,703 字节） |
| 6. 证据字节口径 | 已澄清 | `nl-restore-scenarios.json:13-15` 改为 `checksumEntries: 104, contentBytes: 901904, bytesBasis: "…"`；B2 改为 `checksumEntries: 25` |
| 7. `credentials-test.mjs` 重复断言 | 未复核重复段 | 该文件本轮 PASS（checks: 7），重复段落非阻断，未再深究 |
| 8. 历史文件本机路径 | 沿用记录 | 仍存在（如 TGZ 内 `docs/RELEASE-0.6.1.md:7` 的 `C:\Users\37938\.dsh\profiles\desktop`、`docs/BUILD-TEST.md:29,66,83` 的 `E:\DSH-Test-Root`）；属 v0.6.x/v0.7.6 既有历史文件，本轮未改动，不在本轮修复范围 |
| 9. `PACKER-RESTORE-RESULT.json` 忽略项 | 确认非新增 | 同前次结论，v0.7.6 基线即有 |
| 10. `redactLineText` 块标量 | 未改动 | 同前次结论，非阻断 |

---

## 三、整体最终确认

### 3.1 产品边界
- 工作树与 TGZ 均无 `lib/restore.js`、`bin/restore.mjs`、`lib/semver-lite.js`，无恢复 CLI、`--apply`/`--force` 执行功能、`.packer-restore` 功能残留；全仓扫描命中的 `bin/restore.mjs`/`lib/restore.js`/`semver-lite`/`--apply`/`--force` 仅出现在禁止性说明（`AGENTS.md:37`、`CHANGELOG.md:5`、`RELEASE_NOTES.md:26,81`、`docs/RELEASE-0.7.7.md:66-67`）、边界测试（`test/v077-scope-test.mjs:22,31,44`、`test/v077-compat-test.mjs:28`、`test/v077-release-consistency-test.mjs:33`）与发布说明中。
- `3b23820` 相对 `e964391` 未触碰 `index.js`、`client.js`、`package.json`、`AGENTS.md`、`README*.md`、`test/v077-scope-test.mjs` 等边界文件（`git diff --stat` 为空），故前次已确认的路由仅 `defaults`/`cold-backup`/`recover-cold-task`/`open-folder`、无恢复按钮等结论继续成立。
- 永久规范仍在 `AGENTS.md`、`README.md`/`README.en.md`、`docs/AGENT-RECOVERY.md`、`docs/BACKUP-FORMAT.md` 与备份内指南（`lib/backup-docs.js`）；`v077-scope-test.mjs` PASS（8 项，`productBoundary: backup-only / natural-language restore`）。
- 合法修复保留：`engines.dsh: "0.3.0-rc.4"`、`exports./package.json`、`DSH_HOME` 规范化、`sameOrigin`、`webServer` 重注册、`resolveDshVersion`、Mnemon `cliPath`、凭据过滤/脱敏/覆盖审计、历史 v0.7.6 备份读取（`v077-compat-test.mjs` PASS 5 项、`v075-regression-manifest.mjs` PASS 8 项）。

### 3.2 发行候选 TGZ
- `Get-FileHash dist\dsh-environment-packer-0.7.7.tgz -Algorithm SHA256` = `0629E5145335CE38CFF337E387F099F1FD41019856DF8FA4DCF027BB4394A271`，长度 221,675 字节，与 `dist\SHA256SUMS.txt`（99 字节，单行）和任务期望一致；`dist\RELEASE-NOTES-0.7.7.md` 与 `RELEASE_NOTES.md` SHA-256 相同（`6A794E45…`），均记录新 TGZ 221,675 字节/`0629e514…` 与旧候选 240,703 字节/`1ff70d50…`。
- 解包到隔离根复核：65 个文件（72 个 tar 条目含目录）；无 `test/`、`evidence/`、`dist/`、`.research/`、`bin/restore.mjs`、`lib/restore.js`、`lib/semver-lite.js`、无 `.credentials.yaml`/`.env`/真实数据或凭据；解包内容与工作树逐文件哈希由 `v077-release-consistency-test.mjs` 实测 PASS（`bytes:221675, sha256:0629e514…, files:65, checks:7`）。

### 3.3 证据一致性与诚实性
- `evidence/v0.7.7/nl-restore-verification.json` 结构与 `.research/verify-nl-targets.mjs` 实际写出逻辑一致（A/B/C 字段逐一对应；`work`、`defaults`、`clientBoot`、`smoke`、`hostLogTail`），时间顺序合理（TGZ 23:16:08 → regression 23:17:27 → verification 23:17:48 → 提交 23:17:59）。
- 只读复核 `E:\dsh-v077-nl-test`：备份 A `checksums.sha256` 104 条全部匹配、B2 25 条全部匹配（0 损坏/缺失）；`targetA`/`targetB2`/`targetC2` 全文扫描合成假密钥 `sk-synthetic-FAKE-0123456789abcdef` 命中数均为 0；抽查关键文件存在性与 `cordis.patch.yml` 值（targetC2 `marker=target-smoke-KEEP`、`model=target-current-model-KEEP`、`apiKey=sk-target-fake-KEEP-DO-NOT-CHANGE`；targetB2 `label: legacy-good`、`disabled: true`、`keep: legacy-old-config`；targetC2 `state.json` 的 `apiKey: ""` 且 `token/theme` 保留）与证据一致。
- 场景 C 夹具修正说明（`ASSESS-0.7.7.md:63`、`nl-restore-scenarios.json:112`）诚实且合理：非法嵌套 `.credentials.yaml` 导致宿主启动失败，改为合法 0.3 凭据文档并新建 `targetC2` 重跑，属测试夹具问题而非 Packer 缺陷。
- `nl-restore-scenarios.json:148` 的 `candidateNote` 说明自然语言恢复用首个纠偏候选（`a10daf0e…`/220,871 字节）执行、后续修复属备份侧、最终 TGZ 由回归与释放一致性测试单独验证——总体合理且必要；仅"do not change restore-guide instructions"一句略不精确（`lib/backup-docs.js` 确实改了生成指南 `docs/04-plugins.md` 的一句措辞），见第四节建议 3。
- `ASSESS-0.7.7.md:22-29` 如实记录前次独立审查发现的 3 项问题与修复；`RELEASE-IDENTITY-initial.json` 记录旧 Release/资产身份（240,703/`1ff70d50…`、`SHA256SUMS.txt` 99 字节/`4c78d519…`）；`history/` 保留旧范围记录。未发现作者真实凭据、真实会话内容、个人邮箱或正式环境路径泄漏到本轮新增/修改文件或 TGZ（合成假密钥仅存在于隔离夹具/证据）。

### 3.4 实际运行的测试（隔离根 `DSH_PACKER_TEST_ROOT=E:\dsh-v077-review-final-root`，`TEMP/TMP` 指向其 `temp` 子目录；未运行容量测试）

| 命令 | 结果 |
|---|---|
| `node test\v077-scope-test.mjs` | PASS，`checks: 8`，`productBoundary: backup-only / natural-language restore` |
| `node test\v077-compat-test.mjs` | PASS，`checks: 5` |
| `node test\credentials-test.mjs` | PASS，`checks: 7` |
| `node test\v077-backup-integrity-test.mjs` | PASS，`checks: 3`（约 4.2s） |
| `node test\v077-release-consistency-test.mjs` | PASS，`bytes: 221675`，`sha256: 0629e514…4a271`，`files: 65`，`checks: 7` |
| `node test\v075-regression-manifest.mjs` | PASS，`formalEntries: 21`，`nodeEntries: 15`，`powerShellEntries: 6`，`checks: 8` |
| `node test\folder-backup-test.mjs`（可选） | PASS，`files: 24`，`bytes: 35790`，`sessions: 2`，`redacted: 2`，`checks: 10` |
| `node E:\dsh-v077-review-final-root\probe.mjs`（自写探针） | 审计计数/一致性全部通过；`ca.key` 边界见第四节；无其他异常 |

---

## 四、新发现（均为非阻断，按风险从高到低）

1. **[低｜遗留未处理] `evidence/v0.7.7/regression-v0.7.7.json:9` 仍含本机测试根路径**
   - `"isolatedRoot": "<test-root>"`（HEAD `3b23820` 中）。前次建议 4 曾要求脱敏随发行提交，本轮未落实；`.research/collect-evidence.mjs:8,56` 默认写入该绝对路径，重跑会把脱敏覆盖回去。
   - 影响：仅隐私卫生（本机测试目录名，非正式 DSH 路径、非凭据，且不在 TGZ 内）。建议在推送前用 `collect-evidence.mjs` 写入 `<test-root>` 占位符（或改脚本为 `path.basename`/占位符）并提交；此改动不涉及 TGZ，无需重打包。不阻断 PASS。

2. **[低｜安全加固] `assets/credentials.cjs:66` 公开前缀例外的范围覆盖了 `.key`/`.p12`/`.pfx`/`.jks`/`.keystore`**
   - `PUBLIC_KEY_FILE` 对 `ca.key`、`root.key`、`cert.key`、`cert.p12` 等同样生效；探针实测 `node_modules/pkg/ca.key`（内容 `FAKE-CA-KEY`）未被排除且进入备份，`ca.key`/`root.key`/`cert.key` 的 `isCredentialFile` 均为 `false`。
   - 经 `git show 0133770:assets/credentials.cjs` 实测，v0.7.6 对这三个名字同样为 `false`（非本轮回归），且文档已写明前缀例外，实现与声明一致；仅当第三方包恰好把 CA/根/证书私钥命名为 `ca.key`/`root.key`/`cert.key`/`cert.p12` 时才会漏排。
   - 建议（可随下次修订）：把公开例外限制为证书类——例如仅对 `.pem`/`.crt`/`.cer` 应用 `ca|chain|root|cert` 前缀，`.key` 只允许 `public`/`pub` 前缀，`.p12/.pfx/.jks/.keystore` 一律不例外；并补 `ca.key` 排除断言。不阻断 PASS。

3. **[低｜证据措辞] `evidence/v0.7.7/nl-restore-scenarios.json:148` `candidateNote` 的"do not change restore-guide instructions"略不准确**
   - `lib/backup-docs.js:324` 在后续修复中改动了生成备份内 `docs/04-plugins.md` 的一句不兼容插件停用措辞（属恢复文档内容），只是不改变恢复步骤与结果。建议改为"不改变恢复步骤/结果；仅修正生成指南 `docs/04-plugins.md` 一句停用措辞"。不阻断。

4. **[低｜证据完整性] 场景 B 未记录 `clientBoot`**
   - `.research/verify-nl-targets.mjs` 只对 A、C 调用 `checkClientBoot()`，`nl-restore-verification.json` 的 `B` 无 `clientBoot` 字段；而 `nl-restore-scenarios.json:147` 结论句写"Independent host restarts confirmed restored Packer (defaults route, client boot entry and client bundle 200)"覆盖三个场景。B 实际只复核了 `/plugins/legacy-good`。建议在结论处注明 boot 条目/bundle 200 由 A、C 复核，或补测 B。不阻断。

5. **[极低｜测试卫生] `test/v077-backup-integrity-test.mjs:55-60` 夹具重复写同名文件**
   - `private-key.pem`、`server.key`、`public.pem` 各 `put` 两次（后写覆盖前写，内容为合成假密钥/占位）。无害，建议删除前一组三行。

6. **[极低｜文档精确性] `docs/RELEASE-0.7.7.md:47` 仍写"文件级排除只针对配置/数据区域的凭据存储"**
   - 现实现同时排除 `node_modules` 内密钥库扩展名（且 `:49` 已单独说明）。两行合读不矛盾，可在 `:47` 补一句"以及 `node_modules` 内私钥/密钥库扩展名"。

---

## 五、实际检查的文件 / 证据

- Git：`git status`（干净）、`git log --oneline -8`、`git show --stat 3b23820`（16 files，+133/-55）、`git show 3b23820 -- <各文件>`、`git diff e964391 3b23820 --stat -- dist index.js client.js package.json AGENTS.md README*.md docs/RELEASE-0.6.1.md`（空）、`git show 0133770:assets/credentials.cjs`（v0.7.6 基线行为对比）、`git show-ref`（本地/远端/tag 状态）。
- 源码：`lib/folder-backup.js:180-499`、`assets/credentials.cjs:1-180`、`assets/backup-scan.cjs`（凭据排除调用点与插件审计注释）、`lib/backup-docs.js:324` 及函数边界、`.research/verify-nl-targets.mjs` 全文、`.research/collect-evidence.mjs` 全文。
- 测试：`test/v077-backup-integrity-test.mjs`（git diff 与行号 55-60、143-154）、`test/credentials-test.mjs`、`test/folder-backup-test.mjs`（夹具结构参考）；实际运行 7 个测试文件（见 3.4）。
- 文档：`docs/RELEASE-0.7.7.md` 全文、`docs/COMPATIBILITY.md`、`docs/AGENT-RECOVERY.md`、`docs/PROVENANCE.md`（icon 字样核对）、`CHANGELOG.md`、`RELEASE_NOTES.md`、`README.md`、`README.en.md`、`dist/RELEASE-NOTES-0.7.7.md`、`dist/SHA256SUMS.txt`、`docs/BUILD-TEST.md`。
- 证据：`evidence/v0.7.7/` 下 `ASSESS-0.7.7.md`、`nl-restore-scenarios.json`、`nl-restore-verification.json`、`regression-v0.7.7.json`、`RELEASE-IDENTITY-initial.json`、`COMPAT-AUDIT-0.3.0-rc.4.md`、`history/` 清单。
- 目标/备份（只读）：`E:\dsh-v077-nl-test\backups\{A-DSH-Backup-v077,B2-DSH-Backup-v076}` 校验和全量复核；`targetA`/`targetB2`/`targetC2` 假密钥扫描与文件/Patch 抽查。
- 探针（仅写在隔离根，不进入仓库）：`E:\dsh-v077-review-final-root\probe.mjs`（分类器用例 + 合成备份产物核验）。

---

## 六、安全边界确认

- **未访问正式环境**：未读取、写入、修改、停止或重启 `C:\Users\37938\.dsh`、`D:\DSH-Data`、正式 DSH 安装目录或任何 DSH 进程；未按进程名查询/结束任何进程；未使用 `cmd.exe`；未启动/停止任何宿主（未执行 `verify-nl-targets.mjs`）。
- **未改动受保护内容**：除本报告 `E:\dsh-environment-packer-v077-fix\.research\REVIEW-v077-final.md` 外，未修改仓库任何源码/测试/配置/证据，未创建 git 提交；`git status --porcelain` 审查结束时为空。对 `E:\dsh-v077-nl-test` 仅做只读列目录/读取/哈希计算；所有探针、解包与测试产物仅位于 `E:\dsh-v077-review-final-root`（含 `temp`）。
- **隔离测试**：所有测试设置 `DSH_PACKER_TEST_ROOT=E:\dsh-v077-review-final-root`、`TEMP`/`TMP` 指向其 `temp`；未运行容量测试、未启动宿主、未设置正式 `DSH_HOME`。
- **敏感数据**：本轮新增/修改的生产代码、文档、证据未发现真实凭据、真实会话/记忆、个人邮箱或正式环境路径；合成假密钥仅在各隔离夹具/证据中。

---

## 七、审查局限

1. 依安全边界未启动任何沙箱宿主，未重新抓取页面 HTML 或复现 `clientBoot` 实测；该结论依据 `.research/verify-nl-targets.mjs` 的真实抓取逻辑、`nl-restore-verification.json` 记录与目标目录旁证（如 `targetA/.credentials.yaml` 中端口 5165 授权记录），未独立重跑。
2. 未重跑 `folder-capacity-test.mjs`、`cold-retention-test.mjs`、`ui-overview-test.mjs`、`tgz-test.mjs`、`v074-*`、`client-bundle-test.mjs`、`session-index-test.mjs` 及 `regression-v0.7.7.json` 全量 14 项；独立运行了其中 7 项（含全部 4 个 `v077-*`、凭据、回退清单、folder-backup），`session-index`/`client-bundle`/`ui-overview` 等未重跑（`3b23820` 未改动其相关生产代码，仅 `folder-backup`/`credentials` 变更）。
3. 未访问 GitHub 远端或 Release API，无法确认旧 Release/资产是否已撤回或替换；仅据本地引用确认 `origin/main` 与 `v0.7.7` tag 仍指向旧提交（见第二节第 5 项）。
4. 未检查作者真实 `DSH_HOME`，无法确认真实环境中是否存在 `ca.key`/`root.key` 等命名；第四节建议 2 的残余风险基于代码路径与通用惯例。
5. `.research` 为未跟踪目录；本报告的判断基于 HEAD `3b23820` 与工作树干净状态。
