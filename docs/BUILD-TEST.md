# 构建与测试（v0.8.5）

## 构建

插件没有编译步骤：`index.js` / `client.js` / `lib/*.js` 是 ESM，`assets/*.cjs` 是 CommonJS，`bin/*.ps1` 由 Windows PowerShell 5.1 运行，助手 UI 由 WPF + `bin/*.cs` 组成。

发布包：

```text
node bin/build-tgz.mjs      # 或使用 lib/tgz.js#packToTgz
```

产物 `dsh-environment-packer-<version>.tgz`，仅包含 `package.json#files` 白名单（支持 `!` 排除项）匹配的文件。发行包只收录运行代码、独立助手及其依赖、用户/恢复/格式/安全/兼容/升级回滚文档、README/CHANGELOG/LICENSE、当前版本发行说明、第三方许可证与用户帮助；历史发行说明（`docs/RELEASE-0.6.*`–`0.8.0`）、`docs/BUILD-TEST.md`、`docs/ui-design.md`、`DESIGN.md`、`bin/build-tgz.mjs` 与 `lib/tgz.js` 只在 GitHub 仓库保留，不随安装包分发。`docs/` 采用显式文档白名单，新增历史文档不会自动进入安装包；新增运行文件时同步更新白名单并运行 `v077-release-consistency-test`（校验 TGZ 与工作树一致、文档白名单、无开发文件、文档相对链接均指向包内文件）。

```powershell
tar -tzf dsh-environment-packer-0.8.3.tgz | Sort-Object
```

必须**不含**：`bin/*.exe`、恢复器或恢复 CLI 脚本、Sandbox 数据、测试备份、真实密钥、私人日志。

## 测试

### 环境要求

- Windows x64，Node 22（DSH 自带运行时或系统 Node 均可）。
- 必须设置隔离测试根目录，避免写入日常环境：

  ```powershell
  $env:DSH_PACKER_TEST_ROOT = 'E:\DSH-Test-Root'
  $env:TEMP = "$env:DSH_PACKER_TEST_ROOT\temp"; $env:TMP = $env:TEMP
  ```

- 用 PowerShell 通道运行 Node 测试（某些沙箱会拦截 `whoami.exe` 或把 `unlink` 重定向到回收站，导致伪失败）。

### 单测

```powershell
node test\folder-backup-test.mjs     # 结构、凭据排除、索引、校验、不覆盖、中断
node test\credentials-test.mjs       # 凭据文件/字段策略与误删边界
node test\session-index-test.mjs     # projectKey 真/假、未压缩、v3、字节不改写
node test\ui-overview-test.mjs       # 任务投影有界、只读、不伪造成功
node test\client-bundle-test.mjs     # 设置页结构、冻结文案、接口契约
node test\cold-retention-test.mjs    # 退役任务最近 5 条上限与安全否决机制
node test\tgz-test.mjs               # 发布打包
node test\v074-inode-precision.cjs   # NTFS 64 位文件编号
node test\v074-ps1-encoding.cjs      # 所有 .ps1 必须是 UTF-8 BOM
node test\v075-regression-manifest.mjs  # 清单自检
node test\v077-compat-test.mjs       # 0.4.0-rc.1 兼容：exports/DSH_HOME/sameOrigin/webServer/版本解析/RC SemVer
node test\v077-backup-integrity-test.mjs # 凭据误伤、Mnemon 运行时、插件入口缺口、覆盖完整性
node test\v077-scope-test.mjs        # 产品边界：只负责备份、无恢复 CLI/引擎残留
node test\v077-release-consistency-test.mjs # TGZ 与工作树一致、字段与 SHA256SUMS
node test\v080-compat-test.mjs      # semver 范围与声明级兼容判定
node test\v080-agent-layer-test.mjs # 数据专用 README、增强索引、关系与验证契约
node test\v080-hardening-test.mjs   # bundle patch 路径边界、.bak 凭据、启用状态契约
node test\preflight-test.mjs         # 轻量只读预检、不调用全量盘点、会话目录计数与未知值
node test\v081-route-test.mjs        # 路由契约、授权强制、现代文件夹选择器自检
node test\v081-coldflow-test.mjs     # 阶段/计数/逐文件校验进度、校验中断清理、历史记录
node test\history-layout-test.mjs     # 记录与帮助：合成 0/1/3/10/100 条记录的滚动容器/帮助位置/操作保留
```

### 真实沙箱宿主与自然语言恢复验证（v0.8.0）

自然语言恢复是唯一正式恢复方式，测试分两步：

1. **备份链路**（隔离宿主）：在一份**独立复制的** DSH 0.3.0-rc.4 安装目录中初始化隔离 Profile、安装 TGZ、生成合成环境并用 Packer 自身的文件夹写入器生成备份；也可用只读的 v0.7.6 基线写出合成历史备份。绝不能用正式安装目录，也不要读取正式 `DSH_HOME`。
2. **恢复链路**（独立恢复 Agent）：只把备份文件夹路径、隔离目标 `DSH_HOME` 与自然语言恢复需求交给一个未参与开发的独立 Agent；由它读取备份与恢复指南、校验 `checksums.sha256`、判断版本差异与冲突并完成恢复。之后重新启动沙箱宿主验证 Packer 路由与客户端 boot 条目、兼容插件路由、会话列表与实际读取、不兼容插件未被加载、目标已有数据与凭据保留。

恢复 Agent 可以为本次测试使用普通文件操作或临时脚本，但这些脚本只属于测试证据，不作为 Packer 产品功能发行。

### 助手 UI（WinForms 自绘）

```powershell
powershell -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File test\cold-view-test.ps1 -TestRoot E:\DSH-Test-Root
# 另有 appearance-controls / cold-paint-log / final-layout / result-state / v070-motion
```

### 容量（真实跨越旧上限，约 10–15 分钟）

```powershell
node test\folder-capacity-test.mjs
```

真正创建 130 MiB 单文件、约 2.05 GiB 的批量文件与 60,010 个小文件，验证复制、索引、校验都跨越旧上限，且抽检哈希与源一致。

测试需要测试根目录所在磁盘有 **≥8 GB** 空闲（夹具 + 备份约 4.4 GB），运行约 12–18 分钟。测试结束按文件逐条删除夹具；若你的环境拦截批量删除，请手动清掉 `packer-capacity-*` 目录。

### 全量回归

```powershell
$env:DSH_PACKER_TEST_ROOT='E:\DSH-Test-Root'; $env:TEMP="$env:DSH_PACKER_TEST_ROOT\temp"; $env:TMP=$env:TEMP
node test\run-regressions.mjs
```

结果写入 `DSH_PACKER_EVIDENCE_DIR` 或 `../evidence-round2/full-regression-latest.json`，含每条用例的 stdout/stderr、耗时与源码哈希。

## 真实宿主验证

1. 用隔离 `DSH_HOME`（如 `E:\DSH-Test-Home`）启动 DeepSeek Harness，安装 TGZ。
2. 确认 **设置 → 环境备份** 显示 0.8.5，两个入口、备份准备与快速预检、授权、记录与帮助文案及助手文案符合 v0.8.5 说明，设置页跟随宿主主题与皮肤；慢速存储下正式备份不因总时长或单次探针超时中止。
3. 走一次完整冷备份：选择文件夹 → 助手接管 → 正常退出 → 完成 → 打开备份文件夹 / 复制恢复指令。
4. 在**另一个**隔离 DSH 中，只给 Agent 备份文件夹路径与自然语言指令，观察它是否先只读检查、是否集中提问、是否实际验证。
5. 截图必须来自真实运行界面，且不含真实私人数据、路径或密钥。

## 验收门禁

- 核心备份机制回归通过。
- 文件夹输出与容量跨越通过。
- 已识别 API Key 排除通过。
- Session 跨工作区路径场景通过。
- 新 DSH 中的独立 Agent 只凭备份文件夹与自然语言指令即可完成同版本、跨版本与选择性恢复，且不依赖任何 Packer 恢复命令。
- UI 与冻结设计一致。
- TGZ 安装、版本、页面与助手正常。
- 无未解决的阻断性问题。
