> 说明：本文件由独立只读兼容性审计生成，已将本机绝对路径脱敏；结论基于官方 0.3.0-rc.4 公开 npm 包与官方桌面安装包内源码，不包含任何作者真实数据或凭据。
>
> **纠偏后注**：本审计完成于初始候选阶段。审计期间工作区里并发出现的 `bin/restore.mjs`、`lib/restore.js`、`lib/semver-lite.js` 已随同版本纠偏完整撤销；关于 `engines.dsh` 的建议范围已被作者要求收敛为实际验证过的精确版本 `"0.3.0-rc.4"`。其余兼容性发现仍然有效。

# Environment Packer × DSH 0.3.0-rc.4 只读兼容性审计（v0.7.7 项目）

- 审计日期：2026-12-20；审计角色：只读兼容性审计员（未修改任何仓库源码，未创建 git 提交）。
- 审计基线：`<repo>` git `HEAD` = `0133770`（v0.7.6 基线）。
  - 审计过程中有其他成员并发修改工作区（`git status` 显示 `assets/backup-*.cjs`、`assets/credentials.cjs`、`bin/cold-processes.ps1`、`lib/folder-backup.js`、`lib/ui-overview.js` 及新增 `bin/restore.mjs`、`lib/restore.js`、`lib/semver-lite.js`）。标注 `HEAD:` 的行号指 v0.7.6 基线；`index.js`、`client.js`、`package.json`、`lib/*.js` 未被并发改动。
- 官方 0.3.0-rc.4 证据：
  - `.research\asar-extract\`（先前提取的官方源码，版本均为 `0.3.0-rc.4`）；
  - 从本机已安装 0.3.0-rc.4 Desktop 的 `<DSH-install>\resources\app.asar`（只读）提取到 `.research\asar-extra\` 的源码；该 asar 内 `dsh/package.json` 版本为 `0.3.0-rc.4`；
  - `.research\dsh-0.3.0-rc.4\package\docs\`（官方 CLI 包携带的文档/持久化目录）与 `.research\dsh-0.2.2-rc.5\package\docs\` 对比。
- 未读取/修改 `<formal-DSH_HOME>`、`<external-DSH-data-root>` 或任何正式 DSH 数据/进程。

## 结论总览

| # | 主题 | 结论 | 级别 |
| --- | --- | --- | --- |
| A1 | `package.json` `exports` 缺 `"./package.json"`，0.3.0 客户端加载器找不到本包清单，设置页不会出现 | **已确认需修改** | 高 |
| A2 | 0.3.0 将 `settings.yaml` 迁入 profile 补丁并重命名为 `.imported`：备份仍覆盖，恢复知识需更新 | 需修改（文档/恢复说明） | 中低 |
| A3 | `DSH_HOME` 解析未按官方 `resolveDshHome` 处理空白值与 `~` | 需修改（边界输入） | 低中 |
| A4 | `cold-processes.ps1`（HEAD）把所有 `DeepSeek Harness.exe` 当写入者，0.3.0 Desktop 多进程同 exe，隔离备份会被无关实例阻塞；工作区已有修复 | 工作区已修复，需保留 | 中 |
| A5 | 非 Desktop（node CLI/web）下 `readAsarVersion` 返回 null，冷备份报 `DSH_VERSION_REQUIRED` | 建议修改 | 低中 |
| A6 | `sameOrigin` 用 `getOrigin()` 对比，浏览器经 `localhost` 等别名访问 web profile 时 POST 被 403 | 建议修改 | 低中 |
| A7 | `webServer` 服务替换后 `routeDispose` 失效，不会在新实例重注册 | 建议修改（健壮性） | 低 |
| B1 | `ctx.get('webServer')`、`server.register({kind:'prefix',path,handler})`、`getOrigin()`、`WebRoute.auth` 默认 `required`、handler 签名 | 正常，无需修改 | — |
| B2 | `webserver/index-inject` 行格式、事件 filter/global 语义、与 `/plugins` 通配路由的最长前缀匹配 | 正常，无需修改 | — |
| B3 | `ctx.effect`、`ctx.on('internal/service')`、Cordis 4.2.x 事件签名 | 正常，无需修改 | — |
| B4 | `client.js` 的 `window.__ModuleLoader__.load`、`factory(require)`、返回 `{inject,apply}`、`dsh.client` 声明字段 | 正常（以 A1 修复为前提） | — |
| B5 | `ctx.slots.inject('settings.section', ...)` / `register` / slot 选项与渲染契约 | 正常，无需修改 | — |
| B6 | `engines.dsh` / `peerDependencies` 规则与推荐声明 | 当前无声明即被接受；推荐显式声明 `engines.dsh`，不需要 peer | — |
| B7 | `DSH_HOME` 默认值、profile 结构、session 文件与 `projectKey`、`workspace.json` | 结构与算法未变，均匹配 | — |
| B8 | Desktop 启动、`process.execPath`、`ELECTRON_RUN_AS_NODE`、`DSH_DESKTOP_ROOT`、`resources/app.asar` 布局 | 正常，无需修改 | — |
| B9 | 插件安装/打包 `dsh.bundle.patch`、`dsh.manifestVersion`、icon 导出、`private` | 正常，无需修改 | — |

---

## A. 已确认的不兼容 / 建议修改

### A1【高 · 已确认失效】`exports` 未导出 `./package.json`，0.3.0 客户端模块加载器无法把 Packer 识别为客户端行

- 证据：
  - `package.json:7-12`：`exports` 只有 `"."`、`"./client"`、`"./locale/*.json"`、`"./icon"`，没有 `"./package.json"`。
  - `.research\asar-extra\dsh-client-modules\src\index.ts:937-957`（`resolveMeta`）、`:970-1005`（`locatePkgJson`）、`:1112-1119`（`resolveSource`）：0.3.0 的 `client-modules` 对每个 Loader 行调用 `locatePkgJson(loaderName, baseUrl)`，无论是 Node 内部 ESM 解析（`internal.resolveSync('dsh-environment-packer/package.json', …)`，L994-1003）还是回退的 `createRequire(baseUrl).resolve('dsh-environment-packer/package.json')`（L983-991），解析失败都会 `return undefined`，于是 `resolveMeta` 返回 `null`，该行被静默视为“非客户端行”。
  - 本机 Node v22.23.4 实测（`.research\audit-tmp\resolve-test`，复制本包 `package.json` 后）：
    `require.resolve('dsh-environment-packer/package.json')` → `ERR_PACKAGE_PATH_NOT_EXPORTED Package subpath './package.json' is not defined by "exports"`。
  - 官方客户端包均导出清单，例如 `@deepseek-ai/dsh-client-ui-settings/package.json` 的 `exports` 含 `"./package.json": "./package.json"`（app.asar 内）；`dsh-client-ui-settings-general`、`dsh-client-ui-slots` 同样。
- 结论：0.3.0-rc.4 中 Packer 的 `index.js`/HTTP 路由可工作（与已知实测一致），但 `client.js` 的客户端行不会被发现，`__DSH_BOOT__.entries` 中不会出现 `dsh-environment-packer`，设置页的“环境备份”分区不会加载。该失效是源码级必现；0.2.2-rc.5 的 `client-modules` 源码不在本次材料中，无法对比其旧行为。
- 建议修复：在 `package.json` 的 `exports` 增加 `"./package.json": "./package.json"`（与官方所有含 `dsh.client` 的包一致）。如并发改动中的 `backup-scan.cjs` 导出完整性检查把 `package.json` 纳入精确集合，新增该导出不会造成缺文件告警。
- 验证方式：
  1. 静态：在隔离目录建立 profile 模拟，执行 `createRequire('<profile>/package.json').resolve('dsh-environment-packer/package.json')`，修复前报 `ERR_PACKAGE_PATH_NOT_EXPORTED`，修复后返回真实路径。
  2. 真实宿主（隔离 0.3.0-rc.4 沙箱，勿用正式数据）：安装新 TGZ 后打开页面，检查 `window.__DSH_BOOT__.entries.some(e => e.id === 'dsh-environment-packer')` 为 true；设置面板出现“环境备份”；启动审计无该行失败；`GET /plugins/dsh-environment-packer/defaults` 仍为 200。

### A2【中低 · 数据模型变化，需更新恢复知识】`settings.yaml` 在 0.3.0 被移除并迁入 profile 补丁

- 证据：
  - `.research\asar-extra\dsh-settings\src\index.ts:200-206`（`LEGACY_SECTION_ENTRIES`：“removed `settings.yaml` sections”）、`:238-258`（`importLegacyDocument`：启动后把 `$DSH_HOME/settings.yaml` 重命名为 `settings.yaml.imported`，逐节写入当前 profile 的配置补丁 `ctx.update(ns, values)`）；`:290-298`（当前文档为 `configEditor.documentPath`，即 profile `cordis.patch.yml`）。
  - `.research\dsh-0.3.0-rc.4\package\docs\architecture.md` / `dsh-app-boot\README.md:65`：用户补丁层为每 profile `cordis.patch.yml` 与 home 级 `$DSH_HOME/cordis.patch.yml`。
  - `HEAD:assets\backup-scan.cjs:29-36`：`USER_HOME` 仍含 `settings.yaml`、`settings.yaml.imported`、`cordis.patch.yml`；profile 整树也会被采集（`data/profile`），因此数据本身不会丢。
- 结论：备份覆盖没有问题；但 0.3.0 起用户设置的真实位置是“当前 profile 的 `cordis.patch.yml`（覆盖项）+ `$DSH_HOME/cordis.patch.yml`（共享项）”，`settings.yaml` 只在首次启动被导入一次后改名。`docs/AGENT-RECOVERY.md` 与备份内 `docs/`（`lib/backup-docs.js`）若仍按旧模型描述，目标 Agent 可能找错位置；把旧备份恢复到 0.3.0 时，`settings.yaml` 会被自动导入，这一点应在恢复说明中写明。
- 建议修复：更新 `docs/AGENT-RECOVERY.md`、`lib/backup-docs.js` 的“设置/Profile 配置”段落：0.3.0 设置位于 profile `cordis.patch.yml` 与 home `cordis.patch.yml`；`settings.yaml.imported` 是历史遗留。无需改 `USER_HOME`。
- 验证方式：构造含 `$DSH_HOME/settings.yaml`、profile `cordis.patch.yml`、home `cordis.patch.yml` 的隔离 DSH_HOME，执行 v0.7.6 备份，确认三者都进入 `data/home/` 或 `data/profile/` 且索引/文档说明一致。

### A3【低中】`DSH_HOME` 解析与官方 `resolveDshHome` 语义不一致

- 证据：
  - `index.js:139-140`、`index.js:158-160`：`process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')`。
  - `.research\asar-extra\dsh-home-paths\src\index.ts:87-109,135-137`：官方规则为“空或全空白的 `DSH_HOME` 视为未设置；支持 `~`、`~/`、`~\` 展开；最后 `path.resolve` 规范化”。
- 结论：当 `DSH_HOME=""` 或全空白时，Packer 得到空/相对路径（`path.join('', ...)` 变为相对路径），而 DSH 使用 `~/.dsh`；当 `DSH_HOME="~\\..."` 时 Packer 不展开 `~`，导致 `profileDirectory()`、`PACKER-CLIENT-PREFERENCES.json`、`.packer-cold` 位置与 DSH 不一致。默认桌面安装（未设置或已规范化的绝对路径）不受影响。
- 建议修复：抽出 `resolveDshHome()` 辅助函数：读取 `process.env.DSH_HOME`，`trim()` 后为空则回退 `path.join(os.homedir(), '.dsh')`；按官方规则展开 `~`/`~/`/`~\`；最后 `path.resolve`。`profileDirectory()`、`dshHomeDirectory()` 共用。
- 验证方式：单测 `DSH_HOME=""`、`"   "`、`"~\\dsh-home-test"`、相对路径四种输入，断言与 `resolveDshHome()` 同结果；在隔离环境验证 `defaults.profileDirectory`。

### A4【中】`cold-processes.ps1`（v0.7.6 HEAD）对 0.3.0 Desktop 的同 exe 多进程过于保守；工作区已修复，需保留回归

- 证据：
  - `HEAD:bin\cold-processes.ps1:108-115`：`$dsh = $p.Name -ieq [IO.Path]::GetFileName($RuntimePath) -or $p.Name -ieq 'DeepSeek Harness.exe'`，任何同名进程都记入 `writers`。
  - 0.3.0 Desktop：主进程/渲染进程/GPU/工具进程以及 Host 子进程（`<DSH-install>\DeepSeek Harness.exe`，见 app.asar `lib/main.js:17932-17957`、`node: process.execPath` 在 `lib/main.js:25875`；`.research\asar-extract\dsh-desktop-host\lib\index.js:709-746`）都使用同一 exe 名。
  - 当前工作区 `git diff -- bin/cold-processes.ps1` 已改为 `$sameRuntime` + `$isDesktopName -and ($referencesHome -or $targetIsDefaultHome)`（工作区版本 `bin\cold-processes.ps1:115-130`）。
- 结论：HEAD 版本在用户正常运行正式 Desktop 时，会把它机其他 `DeepSeek Harness.exe`（其他安装/其他实例）都当作源环境写入者，使隔离 DSH_HOME 的冷备份无法通过“静默”检查；0.3.0 Desktop 的进程模型放大了该问题。工作区的新判定对“同一安装 exe”仍保守阻塞、对无关安装仅在命令行引用源根或目标是默认 home 时阻塞，适合 0.3.0。
- 建议修复：保留工作区修复；补一条 PowerShell 回归：`RuntimePath` 指向 `<DSH-install>\DeepSeek Harness.exe`、`HomePath` 为隔离目录时，另一路径/无引用 home 的同名进程不应出现在 `writers`；同 exe 的进程必须出现。
- 验证方式：隔离环境分别跑 `bin\cold-processes.ps1`（只读查询），对照 `Get-CimInstance Win32_Process` 的 `ExecutablePath/ParentProcessId/CommandLine`。

### A5【低中】非 Desktop 运行时无法从 `resources/app.asar` 读取 DSH 版本

- 证据：`lib\collect-version.js:12-41`（只读 `asarPath/dsh/package.json` 或 asar 头）；`index.js:238,271`（`path.join(process.env.DSH_DESKTOP_ROOT || path.dirname(process.execPath), 'resources', 'app.asar')`）；`lib\cold-task.js:58`（`dshVersion` 必须为 SemVer，否则 `DSH_VERSION_REQUIRED`）。
- 事实：0.3.0 Desktop 中 `process.execPath` 是安装根下的 `DeepSeek Harness.exe`，`<DSH-install>\resources\app.asar` 内 `dsh/package.json` 的 `version` 确为 `0.3.0-rc.4`（本次直接从 app.asar 头读取验证）；Desktop 主进程未设置 `DSH_DESKTOP_ROOT`（app.asar `lib/main.js` 全文无此变量），走 `process.execPath` 回退路径即可。但在 `@deepseek-ai/dsh` CLI/web profile 下 `process.execPath` 是 node，`resources/app.asar` 不存在，`dshVersion` 为 `null`，无法发起冷备份（除非外部设置 `DSH_DESKTOP_ROOT`）。
- 建议修复：`readAsarVersion` 失败时回退到从安装/运行时解析 `@deepseek-ai/dsh-app-boot/package.json`（其 version 与 DSH 运行时一致，见 `plugin-compatibility.ts:44-49`）或 `@deepseek-ai/dsh-desktop-runtime`/`@deepseek-ai/dsh` 的 `package.json`；仍失败才返回 null。
- 验证方式：在无 `DSH_DESKTOP_ROOT` 的纯 node 隔离 web profile 中请求 `GET /plugins/dsh-environment-packer/defaults`，`dshVersion` 应为 `0.3.0-rc.4` 而非 `null`。

### A6【低中】`sameOrigin` 与 0.3.0 `getOrigin()` 的 authority 对比在 `localhost` 别名下误拒 POST

- 证据：`index.js:67-74`（`new URL(origin).origin === new URL(server.getOrigin()).origin`）、`index.js:208-216`；`.research\asar-extract\dsh-host-webserver\src\index.ts:505-512`（`getOrigin()` 由绑定地址 + 实际端口构成）；`.research\asar-extra\dsh-client-connection\src\rpc-host.ts:87-95,133-136` 与 `api-request-trust.ts:121-151`（0.3.0 的 `webserver/authorize` 已按 `Host` 与 `Origin` 同 authority 做 Host/Origin/sec-fetch-site 围栏）。
- 结论：Desktop 页面 URL 由 `dsh-desktop-host\lib\index.js:888-889` 固定为 `http://127.0.0.1:<port>/`，与 `getOrigin()` 一致；但 web profile 若通过 `http://localhost:<port>`（或反向代理/`trustedHosts` 主机名）访问，DSH 自身放行，Packer 对带 `Origin` 的 POST（`/cold-backup`、`/open-folder`、`/recover-cold-task`）返回 403 `Cross-origin request refused`。GET `/defaults` 不带 Origin 通常不受影响，所以现有 200 实测覆盖不到这一点。
- 建议修复：改为比较 `new URL(origin).host` 与 `request.headers.host`（与 0.3.0 `isSameAuthorityOrigin` 一致），或依赖 0.3.0 `webserver/authorize` 的 Host/Origin 围栏并删除重复判定；保留 `sec-fetch-site` 检查。
- 验证方式：隔离 web profile 绑定 127.0.0.1，用 `http://localhost:<port>` 登录后页面点击“创建完整环境备份”，修复前应看到 403，修复后进入目录选择/确认流程。

### A7【低】`webServer` 服务替换后不会重新注册路由

- 证据：`index.js:173,190-193,314-324`（`routeDispose` 只要非空就 `return`；仅在插件卸载时清空）；`.research\asar-extract\dsh-host-webserver\src\index.ts:520-527`（路由表按 WebServer 实例保存）；`.research\asar-extra\cordis\src\reflect.ts:380-386`（`internal/service` 在服务提供/移除时都会发出）。
- 结论：正常启动/卸载无问题；若 `webServer` 被插件重载替换，新实例上没有 Packer 路由，旧 `routeDispose` 仍指向旧实例。低概率，但修复成本低。
- 建议修复：记录 `routeServer` 实例；`ensureRoute` 发现 `ctx.get('webServer') !== routeServer` 时先调用旧 disposer、清空后对新实例重新 `register`。
- 验证方式：单测 stub 两代 `webServer`：移除第一代并 `internal/service` 触发后提供第二代，断言路由注册到第二代。

---

## B. 正常 / 无需修改（含核对依据）

### B1 WebServer 接口与 `auth` 默认值
- `ctx.get('webServer') ?? ctx.get('httpServer')`（`index.js:192`）：0.3.0 服务名仍为 `webServer`（`dsh-host-webserver/src/index.ts:473` `super(ctx,'webServer')`）；未提供时 `ctx.get` 返回 `undefined`（`cordis/src/reflect.ts:280-290`），不会抛错。
- `server.register({kind:'prefix',path:'/plugins/dsh-environment-packer',handler})`（`index.js:195-198`）：匹配 `WebRoute`（`index.ts:117-125`）与 `register`（`520-527`）；前缀匹配为 `pathname === p || pathname.startsWith(p + '/')` 的最长前缀（`796-806`），优先于 `/plugins` 通配路由（`dsh-client-modules/src/index.ts:729-738`），两者不冲突。
- `WebRoute.auth` 缺省 `required`（`index.ts:123-124`）：`authorize()`（`780-794`）在 `required` 下调用 `webserver/authorize`；`dsh-client-connection` 同时校验 Host/Origin 围栏与本机认证 cookie（`rpc-host.ts:87-95`），未登录请求在到达 Packer handler 前被 401/403/503 拒绝。这与已知实测“带认证 cookie 返回 200”一致，属于预期且安全。可选改进：显式写 `auth: 'required'`（与 0.2.2-rc.2 之前默认值区分，便于阅读），不写也不影响 0.3.0。
- handler 签名 `(req, res, peer?) => void | Promise<void>`（`index.ts:122`），调用处 `await responder.handler(req, res, admission.peer)`（`643`）：Packer 的 `async (request, response) => {}` 完全匹配；Packer 用 handler 而非 resource，POST 不受 resource 的 GET/HEAD 限制（`365-366,817-824`）；Packer 内部捕获异常并写 JSON，符合“handler 拥有完整响应生命周期”。
- `server.getOrigin()`（`index.ts:505-512`）：存在且返回 `协议//host:port`；仅 A6 的别名比较需注意。

### B2 `webserver/index-inject` 行格式与事件语义
- Packer 推送 `{kind:'script', placement:'head', text}`（`index.js:177-188`），文本内 `<` 已转义为 `\u003c`，不含 `</script`。`IndexInjection` 的 `script` 行正是 `{kind:'script'; placement:'head'|'body'; text}`（`dsh-host-webserver/src/injections.ts:15-31,58-59`），`renderIndexInjections` 将 `head` 行插入 `<head>` 之后并按表顺序渲染（`96-118`）。有效。
- 事件：`collectIndexInjections(peer)` 每次 `ctx.emit(this, 'webserver/index-inject', table, peer)`（`index.ts:854-858`）。Packer 的回调只取 `table` 一个参数，忽略 `peer`，同步 `table.push`，符合 `emit` 模式。行顺序不敏感：Packer 脚本只写 `localStorage`，不读取 `__ModuleLoader__`/`__DSH_BOOT__`；并且包含原始 `<script type="module">` 的入口是延迟执行的，任意 head 内联经典脚本都先于客户端插件读取偏好。
- filter/global 语义：`emit` 以 WebServer 实例为 subject，普通监听器按 `Service[Context.filter]`（`service.ts:64-66`）比较 `webServer` 的 isolation（`events.ts:184-194`）；`{ global: true }` 可跳过比较（`events.ts:124-126`）。Packer 作为普通 root 行与 `webServer` 同 isolation，能收到事件（官方 `dsh-client-modules` 也用普通 `ctx.on`，`index.ts:736-738`）。仅当未来把 Packer 放进隔离组时才需 `{ global: true }`；当前无需修改。

### B3 `ctx.effect` / `internal/service` / Cordis 版本
- `ctx.effect(callback, label?)` 接受返回 disposer 的回调（Packer `index.js:314-324` 用法；Cordis 4.2.x `fiber.effect` 同约定）。
- `'internal/service'(this: Context, name: string, value: any)` 事件存在（`cordis/src/events.ts:398`），`notify()` 在服务提供/撤回时发出（`reflect.ts:380-386`）；`ctx.on` 返回可调用的 disposer（Packer `off?.()`）。语义匹配。

### B4 客户端模块格式与 `dsh.client`
- 全局加载器：0.3.0 仍在 `<head>` 注入 `window.__ModuleLoader__ = { mode:"queue", load(registration){pendingQueue.push(registration)}, create(...) }`（`dsh-client-modules/src/index.ts:620-643`）；类型见 `manifest.ts:456-467`。`client.js:1-3` 的 `window.__ModuleLoader__.load({id:'dsh-environment-packer', factory(require){...}})` 格式兼容。
- `id` 必须等于包名：`entries` 以 `entry.options.name`/包名作为行 id（`index.ts:944-956,1112-1119`），Packer L20 `name: dsh-environment-packer` 与 `cordis.patch.yml` 的 `name: dsh-environment-packer` 一致。
- 工厂与插件导出：`factory(require)` 在首次物化时调用并缓存（`system.ts:471-476`）；Packer 只 `require('react')`（基线共享模块，0.3.0 客户端为 React 19，`createElement`/hooks 均可用），返回 `{inject:['slots'], apply(ctx){...}}`，与 Cordis 插件形状一致（`dsh-client-ui-settings/src/client/index.ts` 同为 `export const inject` + `export function apply` 的等价对象形态）。`client.js` 未导出 `Config`，不会触发 `client-modules` 对“同时导出 Config schema + 同步配置”的拒绝（`entries.ts:116-127`）。
- `dsh.client` 声明：`{platform:'web', immediately:true, inject:['@deepseek-ai/dsh-client-ui-settings']}` 被 `parseDshClient` 接受（`manifest.ts:238-258`；`dsh-package-manifest/src/types.ts:87-100`）。“inject”是包名依赖边，缺失行会被跳过（`system.ts:433-436`），而 `@deepseek-ai/dsh-client-ui-settings` 是 0.3.0 web 组合的真实行（`dsh-web-app/cordis.patch.yml:384`），不会报错。
- `immediately:true`：0.3.0 中它只是 stage-one 预取标记（`manifest.ts:101-104,118-119`）；真正 parser-blocking bootstrap 批次只含 `@deepseek-ai/dsh-client-modules`（`index.ts:606-607,861-871`），所以不会让 Packer 的 28KB 脚本阻塞解析；保留或去掉都不破坏，建议按普通插件去掉以贴合语义（可选）。
- 结论：客户端代码本身兼容；能否被加载取决于 A1。

### B5 `ctx.slots` 与 `settings.section` 契约
- `ctx.slots` 服务由 `@deepseek-ai/dsh-client-ui-renderer` 提供（`dsh-client-ui-renderer/src/client/registry.ts:179` `super(ctx,'slots')`；`index.ts:67-75` 注册），具备 `inject(key, callback)`（`registry.ts:228-290`：槽未声明时等待，声明后同步执行回调并把注册挂到调用方 fiber，卸载自动撤销）与 `register`（核心实现 `dsh-client-ui-slots/src/client/index.ts:1268-1300`）。
- `settings.section` 是 `root` scope 的 list 槽（`dsh-client-ui-settings/src/client/contract/slots.ts:67-80`），由 `@deepseek-ai/dsh-client-ui-settings-general` 的 `registerFactory('settings.section.view', children:{'settings.section':...})` 声明（`asar-extra/dsh-client-ui-settings-general/src/client/index.ts:313-317`，官方自身在 `318-355` 用同样的 `ctx.slots.inject('settings.section', () => ctx.slots.register({...}, Component))`）。
- Packer 传 `{name:'settings.section', id:'environment-packer', order:60, label:'环境备份'}`（`client.js:374`）：list 槽只要求 `id`（`ui-slots:1294-1300`），`order/label` 进入 `StoredEntry.options`（`1336-1344`），`label` 允许字符串（`resolveSlotLabel`，`926-928`），id 唯一不会冲突（官方用 `general` 等）。组件 `Section` 无参、忽略 owner props `close`，React 函数组件合法。
- Packer 插件的 `inject:['slots']` 只等待服务，不依赖激活顺序；`settings.section` 由 `slots.inject` 等待声明。CSS 变量 `--dsw-alias-*`、`--dsw-focus-ring-color`、`--ds-font-family-code` 在 0.3.0 `dsh-client-ui-theme` 中仍存在（`AppearanceRow.module.css`、`design-platform.css`、`focus.css` 命中）。
- 结论：契约兼容，无需修改。

### B6 `engines.dsh` / `peerDependencies` 与 SemVer 规则
- 规则（`.research\asar-extract\dsh-app-boot\src\plugin-compatibility.ts:51-74,87-102`；`README.md:54,56`）：
  - 有 own `engines.dsh` 时**只**由它决定，`peerDependencies` 被忽略；
  - 否则检查所有 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` peer 范围（`workspace:^/~/*` 等价于运行时版本）；
  - 两者都没有 → 不施加约束（直接接受）；
  - 匹配使用 `semver.satisfies(runtime, range, { includePrerelease: true })`；空/非法范围（包括 `engines.dsh` 里写 `workspace:`）视为不兼容；`engines` 非对象或 `engines.dsh` 非字符串是清单格式错误。
  - 同一检查既用于行插件（`compatibility-preflight.ts:101-113`，拒绝时置 `disabled:true` 并 stderr），也用于 bundle 本身（`profile.ts:791-809`，拒绝或失败时跳过该 bundle 层并列入 `skippedBundles`）；`dsh-plugin-manager` 安装/启用/版本列表也调用它（`dsh-plugin-manager/src/index.ts:625,756,942,1165,1356`、`operations.ts:373,523`）。
- 用 app.asar 内真实 `semver` 按 `includePrerelease:true` 实测：

  | `engines.dsh` | 0.2.2-rc.5 | 0.3.0-alpha.1 | 0.3.0-rc.4 | 0.3.0 | 0.4.0-alpha.1 |
  | --- | --- | --- | --- | --- | --- |
  | 未声明（当前） | 接受 | 接受 | 接受 | 接受 | 接受 |
  | `^0.3.0` | 否 | 否 | **否** | 是 | 否 |
  | `>=0.3.0` | 否 | 否 | **否** | 是 | 是 |
  | `^0.3.0-rc.4` | 否 | 否 | 是 | 是 | 否 |
  | `>=0.2.2-rc.5 <0.4.0` | 是 | 是 | 是 | 是 | **是**（prerelease 也满足 `<0.4.0`） |
  | `>=0.2.2-rc.5 <0.4.0-0` | 是 | 是 | 是 | 是 | 否 |
  | `>=0.2.2-rc.5 <0.2.3 \|\| >=0.3.0-rc.4 <0.4.0` | 是 | 否 | 是 | 是 | 否 |

- 结论：当前 `package.json` 无 `engines` 也无 DSH peer，0.3.0-rc.4 **直接接受**，不需要为“被接受”而加任何字段。若按项目意图显式声明：**只加 `engines.dsh`，不要加 `@deepseek-ai/dsh*` peerDependencies**（加了 peer 且不加 engines 时每个 peer 都必须满足；加了 engines 时 peer 被忽略、徒增噪声）。
  - 仅支持 0.3.0-rc.4 及以后 0.3.x：`"engines": { "dsh": ">=0.3.0-rc.4 <0.4.0" }` 或 `"^0.3.0-rc.4"`。
  - 同时保留已验证的 0.2.2-rc.5 与 0.3.0-rc.4、排除未测试的 0.2.3-alpha 与 0.3.0-alpha/rc.1-3：推荐 `">=0.2.2-rc.5 <0.2.3 || >=0.3.0-rc.4 <0.4.0"`；若接受全部中间预发布，用 `">=0.2.2-rc.5 <0.4.0-0"`。
  - 注意 `^0.3.0` / `>=0.3.0` 在 `includePrerelease` 下**不匹配** `0.3.0-rc.4`（rc 小于 0.3.0），这是最容易写错的点。
- 验证方式：安装/启动隔离 profile 时无 `incompatible` 日志；或用 `evaluatePluginCompatibility(pkg, {}, '0.3.0-rc.4')`（从 `dsh-app-boot` 导入）对 `package.json` 断言返回 `undefined`。加 `engines.dsh` 后，`dsh plugin` 安装列表与启动均不应出现拒绝/`skippedBundles`。

### B7 数据路径 / 会话 / 工作区（与 0.2.2-rc.5 对比）
- **`DSH_HOME` 默认值**：官方默认仍是 `~/.dsh`（`dsh-home-paths/src/index.ts:70-72,135-137`），仅空白/`~` 规范化不同（A3）。
- **Profile 结构**：仍为 `$DSH_HOME/profiles/<name>`，含 `package.json`（`dsh.profile.bundles`）、`cordis.patch.yml`、`node_modules`（`dsh-app-boot/src/profile.ts:5,41,195,774-816`；`upgrade-guide/README.md` 中 0.2.2-rc.5→0.3.0-rc.4 条目无 profile 目录/清单结构破坏性变更）。0.3.0 运行期解析新增 `$DSH_HOME/profiles/node_modules` 映射目录（`dsh-app-boot/README.md:142`），Packer 的 `profileOwningThisModule`（`index.js:108-137`）以 `realpath(profile/node_modules/dsh-environment-packer)` 与自身 realpath 比对，pnpm 实体链接/目录均能匹配；映射目录不含 `package.json`，不会误判。
- **Session 文件与 `projectKey`**：
  - 根目录仍 `$DSH_HOME/sessions`（`asar-extra/dsh-base/cordis.patch.yml:142-145`，`session-persistence-jsonl` 的 `root: !!js dshHomePath('sessions')`）。
  - `projectKey()` 算法逐字符同构（0.3.0 `dsh-session-persistence-jsonl/src/format.ts:228-248` vs Packer `assets/backup-data.cjs:25-35`：`/ \ :` 折叠为单 `-`、`~` 与其他字符转 `~XXXX`、去首部 `-`、空则 `root`、截断 251、`--…--`）；`_no-cwd` 只影响无 `cwd` 会话的目录名，Packer 递归扫描不依赖目录名。
  - 头行仍 `{type:'session', version:4, id, createdAt, isSeeded, delegationDepth, cwd?…}`（`persistence-catalog.md:4933-4949`；`format.ts:84-99,160-189`），Packer `decodeSession`（`backup-data.cjs:38-62`）只校验子集（type/version/id/cwd 绝对），新增字段不触发失败。
  - 事件集合对比 0.2.2-rc.5 vs 0.3.0-rc.4：**无删除**，仅新增 `action-cards/decision` 与 `workspace-root/change`；`working-directory/change` 仍 `data:{cwd:string}`（0.3.0 `persistence-catalog.md:10062-10072`），Packer `sessionPaths`（`backup-data.cjs:65-79`）对 version 4 逐行解析 `data.cwd` 仍成立。
  - 文件名：0.3.0 生成名带 `vN`（`format.ts:59-61`），但仍以 `.jsonl` 或 `.jsonl.zstd` 结尾；Packer `sessions()` 递归匹配 `/\.jsonl(?:\.zstd)?$/`（`HEAD:assets/backup-scan.cjs:152-163`）仍发现全部会话日志。默认后端仍是 `session-persistence-jsonl`（SQLite 为 opt-in，`v0.2.3-alpha.2/sqlite-event-rows` 指南），且即使启用 SQLite，`storages/` 也整树在 `USER_HOME` 内被备份。
- **`workspace.json`**：
  - 存储根仍 `$DSH_HOME/storages`（`dsh-base/cordis.patch.yml:196-199`，`storage-json root: !!js dshHomePath('storages')`）。
  - workspace 域仍是单文档布局（domain 未声明 `layout:'per-record'`，默认 `single`：`dsh-storage/src/backend.ts:57-64`、`dsh-storage-json/src/index.ts:69-71`、`format.ts:27-37`），文档形如 `{unit:{name:'workspace',version:2}, global:{…}, tables:{workspaces:{…}}}`；记录仍含 `path/title/sessionIds/createdAt/updatedAt`（`dsh-workspace/src/spec.ts:24-30,57-84`）。
  - Packer `discover()` 读 `storages/workspace.json` 的 `j.tables.workspaces` 取 `r.path`（`HEAD:assets/backup-scan.cjs:132-136`）仍匹配；文件缺失也只影响工作区发现，不影响备份。
- **Home 其他条目**：0.3.0 新增/引用的 `dsh-runtimes`（已在 `OMIT_HOME`，`HEAD:backup-scan.cjs:39-40`；`dsh-base` 里运行时目录 `dshHomePath('dsh-runtimes','dsh-primary-runtime')`）、`state/`（exec-host-ssh `known_hosts`）、`office-kit/` 等未在 `USER_HOME` 的项会按现有设计落入 `data/inbox/<name>` 并 `needsReview`（`backup-scan.cjs:386-406`），数据保留、不激活，不构成接口失效；如需更好分类可后续补充 `KNOWN_PLUGIN_HOME`。
- 结论：session/workspace/profile 目录格式均继续匹配，无需修改代码；仅 A2 文档与 A3 规范化需处理。

### B8 Desktop 启动 / `process.execPath` / `DSH_DESKTOP_ROOT` / `app.asar`
- 0.3.0 Desktop 安装：`<DSH-install>\DeepSeek Harness.exe`；`resources\app.asar`（约 245 MB）内 `dsh/package.json` 为 `@deepseek-ai/dsh-desktop-runtime@0.3.0-rc.4`，顶层 `package.json` 为 `@deepseek-ai/dsh-desktop@0.3.0-rc.4`（本次直接读 asar 头验证）；`resources\runtime\primary-runtime` 等目录存在。
- Desktop 主进程以 `node: process.execPath`（`app.asar lib/main.js:25875`）和 `ELECTRON_RUN_AS_NODE=1`、参数 `--expose-internals <runtimeDir>/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js …`（`lib/main.js:17932-17957`）启动 Host 子进程；`dsh-desktop-host/lib/index.js:709-746` 用 `runProfile` 启动 Web 应用（`--host 127.0.0.1 --port 0`），`:888-889` 通过 `ctx.webServer.collectIndexInjections(peer)` 取注入行。因此在 Packer（Host 内）里 `process.execPath` 仍是 `DeepSeek Harness.exe`，`path.dirname(process.execPath)/resources/app.asar` 正确，`readAsarVersion` 返回 `0.3.0-rc.4`（有效 SemVer，`validateJob` 通过）。
- 冷备份 worker：`lib/cold-task.js:87` 记录 `runtime: process.execPath`；`bin/cold-window.ps1:252-255` 在 `Start-Process` 前设置 `$env:ELECTRON_RUN_AS_NODE = '1'`，因此用 Electron exe 以 Node 模式跑 `--expose-internals cold-backup.mjs` 可成立；`bin/cold-processes.ps1` 的父命令断言字符串（`:23,40`）与实际启动参数一致。无需修改（A4 的检测逻辑除外）。
- `DSH_DESKTOP_ROOT`：0.3.0 Desktop 主进程未设置该变量（`app.asar lib/main.js` 无引用），Packer 自动走 `process.execPath` 回退；该变量继续作为测试/沙箱覆盖开关有效。非 Desktop 场景的限制见 A5。

### B9 安装 / bundle / 清单
- `dsh.bundle.patch: "./cordis.patch.yml"` 为合法的 `string | string[]`（`dsh-package-manifest/src/types.ts:71-78`）；补丁 `insert` 行 `{id: environment-packer, name: dsh-environment-packer}` 与 Loader 行格式一致，插件管理器安装本地 TGZ 后按 bundle 层应用。已知实测在 0.3.0-rc.4 沙箱 web profile 安装后路由生效，说明 bundle 装载通过。
- `dsh.manifestVersion` 未声明：0.3.0 只读取、不强制（`dsh-package-manifest/README.md:95`）。`private: true` 只影响 npm 发布。`icon.svg` 通过 `exports["./icon"]` 暴露，0.3.0 的 `package-meta.ts:41,161-162` 支持 `<specifier>/icon`。`locale/*.json` 导出与官方插件一致。
- 结论：无需修改。

---

## 附：建议的最小改动清单（按优先级）

1. `package.json`：`exports` 增加 `"./package.json": "./package.json"`（A1，必改）。
2. `index.js`：`DSH_HOME` 解析按 `resolveDshHome` 规范化（A3）；`sameOrigin` 改为与 `request.headers.host` 对比或依赖 0.3.0 围栏（A6）；`ensureRoute` 处理 `webServer` 实例替换（A7）。
3. `lib/collect-version.js` / `index.js`：`app.asar` 不可读时回退到 `@deepseek-ai/dsh-app-boot/package.json` 获取版本（A5）。
4. 文档：`docs/AGENT-RECOVERY.md` 与 `lib/backup-docs.js` 更新 0.3.0 设置位置与 `settings.yaml.imported`（A2）。
5. `package.json`：可选声明 `"engines": { "dsh": ">=0.2.2-rc.5 <0.2.3 || >=0.3.0-rc.4 <0.4.0" }`（或 `^0.3.0-rc.4`），不添加 `@deepseek-ai/dsh*` peerDependencies（B6）。
6. 保留工作区对 `bin/cold-processes.ps1` 的同 exe 判定修复并补回归（A4）。
