# 构建与测试（v0.7.7）

## 构建

插件没有编译步骤：`index.js` / `client.js` / `lib/*.js` 是 ESM，`assets/*.cjs` 是 CommonJS，`bin/*.ps1` 由 Windows PowerShell 5.1 运行，助手 UI 由 WPF + `bin/*.cs` 组成。

发布包：

```text
node bin/build-tgz.mjs      # 或使用 lib/tgz.js#packToTgz
```

产物 `dsh-environment-packer-0.7.7.tgz`，含 `package.json#files` 白名单内的文件（含 `bin/restore.mjs`、`lib/restore.js`、`lib/semver-lite.js`）。检查 TGZ 内容而不是只检查源码目录：

```powershell
tar -tzf dsh-environment-packer-0.7.7.tgz | Sort-Object
```

必须**不含**：`bin/*.exe`、恢复器脚本、Sandbox 数据、测试备份、真实密钥、私人日志。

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
node test\cold-retention-test.mjs    # 退役任务保留期
node test\tgz-test.mjs               # 发布打包
node test\v074-inode-precision.cjs   # NTFS 64 位文件编号
node test\v074-ps1-encoding.cjs      # 所有 .ps1 必须是 UTF-8 BOM
node test\v075-regression-manifest.mjs  # 清单自检
node test\v077-compat-test.mjs       # 0.3.0 兼容：exports/DSH_HOME/sameOrigin/webServer/版本解析
node test\v077-backup-integrity-test.mjs # 凭据误伤、Mnemon 运行时、插件入口缺口、覆盖完整性
node test\restore-test.mjs           # 恢复：同版本/历史备份、合并、冲突、映射、回滚、崩溃恢复、占用
```

### 真实沙箱宿主链路（v0.7.7）

需要一份**独立复制的** DSH 0.3.0-rc.4 安装目录（绝不能用正式安装目录，也不要读取正式 `DSH_HOME`）和构建好的 TGZ：

```powershell
$env:DSH_PACKER_TEST_APP_ROOT='<isolated copy of DSH 0.3.0-rc.4 install root>'
$env:DSH_PACKER_TEST_TGZ='<repo>\dist\dsh-environment-packer-0.7.7.tgz'
node test\restore-host-test.mjs
```

测试在独立 `DSH_HOME`/Profile/端口下安装 TGZ、备份合成环境、用 `bin/restore.mjs` 恢复到非空目标、启动沙箱宿主并验证恢复的 Packer 路由、客户端 boot 条目、烟雾插件、会话 `listSessions`/`readSession`、旧不兼容插件未被导入、进程检测不把无关正式 DSH 当作写入者。缺少上述环境变量时该测试打印 `SKIP` 并以 0 退出。

### 助手 UI（WPF）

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
2. 确认 **设置 → 环境备份** 显示 0.7.7，三个选项卡、卡片与文案符合 v0.7.7 说明。
3. 走一次完整冷备份：选择文件夹 → 助手接管 → 正常退出 → 完成 → 打开备份文件夹 / 复制恢复指令。
4. 在**另一个**隔离 DSH 中，只给 Agent 备份文件夹路径与自然语言指令，观察它是否先只读检查、是否集中提问、是否实际验证。
5. 截图必须来自真实运行界面，且不含真实私人数据、路径或密钥。

## 验收门禁

- 核心备份机制回归通过。
- 文件夹输出与容量跨越通过。
- 已识别 API Key 排除通过。
- Session 跨工作区路径场景通过。
- 新 DSH 在无恢复器情况下能理解并使用备份。
- UI 与冻结设计一致。
- TGZ 安装、版本、页面与助手正常。
- 无未解决的阻断性问题。
