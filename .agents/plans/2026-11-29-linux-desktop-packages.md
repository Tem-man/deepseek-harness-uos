# Linux x86_64 Electron 桌面端打包计划（Electron 22，deb + 免安装包）

> 状态：方向重定，**工作树已有半成品实施**，待继续与复核。本文是实施计划，不是 Agent Note，也不是 `docs/` 下的对外文档；实施时把稳定决策沉淀为 `proposed/process/` Agent Note 三件套，并更新 `apps/desktop/packaging/README*.md`、`apps/desktop/publishing/README*.md` 双语对。
> 创建日期：2026-11-29　最后修订：2026-12-05　适用范围：`apps/desktop`、`apps/cli`、`packages/**`、`scripts/**`、`.github/workflows`。

## 0. 摘要与方向变更

**目标**：由 GitHub Actions 在 Linux x86_64 上产出真正的 Electron 桌面端应用，两个产物：`deepseek-harness-<version>-linux-amd64.deb` 与 `deepseek-harness-<version>-linux-x64-portable.tar.gz`，面向统信 UOS 20 1070。

**方向变更链**：

1. 最初方案：沿用仓库固定的 `electron: ^44.11.5` 打 Linux deb + 免安装包。
2. 用户实测 **UOS 20 1070 上 Electron 44 不受支持、Electron 22 支持最好** → 判定 No-Go。
3. 折中方案：去掉 Electron 壳，改做 `dsh web` + 系统浏览器的 Web 版发行包。该方案已实现并在 CI 上跑通大部分链路。
4. **本次决策（用户拍板）**：Web 版「不理想」，**仍要真正的 Electron 桌面端应用**，采用 **Electron 22**。

**核心判断**：采用 Electron 22 **不是改一个版本号**，而是「重写子系统 + 全平台回归」的中大型工程。Electron 22 = Node 16.17.1 / Chromium 108 / V8 10.8 / Node-API 8（2023-10 EOL），而仓库桌面端代码、运行时依赖与发布链路全部围绕 Electron 44 / Node 24 / Chromium 152 构建。

**推荐主线**：macOS / Windows 保持 Electron 44 不变；Linux 单独下载 Electron 22.3.27 经 `electronDist` 传入，通过**兼容层**让同一份桌面壳源码同时支持两者，并让随包 Host / CLI 使用**独立 Node 24** 而非 Electron 内嵌 Node 16。这样不牺牲已发布平台，也不维护两份完整桌面壳。

### 0.1 当前工作树状态（重要，实施时不要重做）

工作树里已有一批 Electron 22 实施改动（`git status` 可见），以下为**已落地**部分：

| 已落地 | 位置 |
|---|---|
| `electron-builder-config.mjs` 的 `packagesLinux` 分支：跳过 policy/update、`electronFuses` 在 Linux 置 `undefined`、`linux.target: ['deb']`、`deb.artifactName` / `deb.depends`（Debian 10 库清单）/ `deb.afterInstall` / `afterRemove`、`linux.desktop`、图标改用 `resources/icon.png`、Office 引擎后缀 `linux-x64-glibc` | `apps/desktop/scripts/electron-builder-config.mjs:71,73,109,135,173,268,282-290` |
| 兼容层：新增 `deferred.ts`（替代 `Promise.withResolvers`）、`desktop-view.ts`（`WebContentsView` ↔ `BrowserView` 抽象）、`preload-app.ts` 的 `File.path` 回退、`web-document.ts` 的 BOOT 改写 | `apps/desktop/src/deferred.ts`、`desktop-view.ts`、`file-drag.ts`、`policy-test-auth.ts`、`shared-texture/transfer.ts`、`platform-view.ts`、`update-overlay.ts`、`preload-app.ts`、`web-document.ts`、`tsconfig.client.json:24` |
| Linux 独立 Node 24 Host/CLI：`main.ts` 的 `node` 指向 `resources/runtime/primary-runtime/dependencies/node/bin/node`；新增 `cli/dsh-linux`（无 `ELECTRON_RUN_AS_NODE`）；`prepare-cli.ts` / `prepare-dsh.ts` 的 Linux 分支 | `apps/desktop/src/main.ts:212-214`、`apps/desktop/cli/dsh-linux`、`apps/desktop/scripts/prepare-cli.ts:11-16`、`prepare-dsh.ts:48-49` |
| 平台类型与测试：`client-metadata.ts` 加 `desktop-linux` 头；`preload-app.spec.ts` / `web-document.spec.ts` / `client-headers.spec.ts` 补用例 | `packages/account/deepseek-account/src/client-metadata.ts` 等 |
| `desktop-build-paths.mjs` / `.d.mts` 已加入 `linux-x64` target 与 `{ platform:'linux', arch:'x64' }` | `apps/desktop/scripts/desktop-build-paths.mjs:7,14,29,40,73-82` |
| 独立打包脚本与资源：`scripts/linux-desktop-distribution/build.mjs`（从 `linux-unpacked/` 产出 portable tar.gz + 可选 `dpkg-deb` deb）、`abi-gate.mjs`、`resources/`（`postinst`、`postrm`、`control.in`、`run.sh`、`dsh`、`deepseek-harness.desktop*`、`install-desktop-entry.sh`、`README.txt`） | `scripts/linux-desktop-distribution/**` |

**尚未落地（当前真正的阻塞）**：

- `apps/desktop/scripts/package-target.ts` **仍没有** `linux-x64` target（`grep linux-x64` 无匹配），打包主入口走不通。
- `apps/desktop/package.json` 与根 `package.json` **没有** `package:linux:x64*` 脚本；根里只有上一版 Web 方案的 `package:linux:web*`。
- `.github/workflows/linux-desktop-package.yml` **不存在**。
- `apps/desktop/src/web-document.ts` 仍是 `serveWebDocument(request: Request): Promise<Response>` + 全局 `fetch` / `Response`；`main.ts:837` 仍是 `protocol.handle` —— **Electron 22 下整个自定义协议服务子系统不可用，这是最大头，尚未动**。
- renderer（Chromium 108）缺 `Promise.withResolvers` / `URL.canParse` / `AbortSignal.any` 等运行时 API，`apps/desktop/renderer/**` 与 `packages/client/**`、`packages/api/**` 里仍有直接使用，未做 Linux 专用 Vite 构建或 polyfill。
- `prepare-runtime.ts:30`、`smoke-packaged-runtime.ts:13-18`、`smoke-runtime.ts` / `smoke-prepared-runtime.ts` 仍以 Electron RunAsNode / `.app` / `win-unpacked` 为前提。
- `node-environment.ts:15` 仍无条件注入 `ELECTRON_RUN_AS_NODE=1`；`runtime/bin/node` 包装器在 Linux 仍指回 Electron；`versions.json` 的 node 版本会写成 16.17.1 而非 24.22.3。
- 门禁 spec 仍把 `linux-x64` 当非法：`desktop-build-paths.spec.ts:82/91/92`、`package-target.spec.ts:29/32`、`installer-packaging.spec.ts:21/28`、`shell-file-selection.spec.ts:31-32,90`、`desktop-package-forms.spec.ts:7`、`desktop-package-source.spec.ts:8`。
- 文档未改：`apps/desktop/packaging/README.md:100` / `.zh.md:100` 仍写「Linux 不是受支持的 Desktop 发布目标」；`apps/desktop/README.md:127` 仍写 `ELECTRON_RUN_AS_NODE=1`。
- **两套 Linux 入口并存**：上一版 Web 方案的 `scripts/linux-web-distribution/**`、`.github/workflows/linux-web-package.yml`、Web 版 Agent Note 三件套、Release 标签 `linux-web-latest` 全部仍在（见 §1.4）。

> 注：`electron-builder-config.mjs:289-290` 引用的 `scripts/linux-desktop-distribution/resources/postinst|postrm` **已存在**，不是悬空引用；真正缺失的是 `package-target.ts` 的 target、npm 脚本与 workflow。

## 1. 目标与产物

### 1.1 产物定义

| 产物 | 文件名 | 内容 | 使用方式 |
|---|---|---|---|
| deb 安装包 | `deepseek-harness-<version>-linux-amd64.deb` | `/opt/DeepSeek Harness/` 应用树（Electron 22 Linux x64 + `app.asar` / `app.asar.unpacked` + 独立 Node 24 / CPython 运行时）、`/usr/bin/dsh`、`.desktop`、hicolor 图标 | `sudo dpkg -i`；应用菜单点击图标启动**原生窗口**；终端用 `dsh` |
| 免安装包 | `deepseek-harness-<version>-linux-x64-portable.tar.gz` | electron-builder `--dir` 的 `linux-unpacked/` 内容 + `run.sh` / `dsh` 启动脚本 + `install-desktop-entry.sh` + `README.txt` | 解压到任意用户目录，执行 `./run.sh`；不需要 root |
| 校验与诊断 | `SHA256SUMS`、`abi-report.json`、`linux-package-logs-<run_id>-<attempt>` | SHA-256、ABI 报告、构建日志、`dpkg-deb` 元数据 | 随 Actions Artifacts 留存 14 天 |

`<version>` 沿用现有 `--build-version` 规则（产品版本或 `.YYYYMMDD.*` / `-test.*` 扩展版本），不新增版本体系。文件名由打包脚本显式固定并在 CI 断言。

### 1.2 目标系统（用户真机实测）

| 项 | 实测值 |
|---|---|
| 系统 | 统信 UOS Desktop 20 Professional 1070（x86_64），`ID=uos` / `VERSION_ID=20` / `VERSION_CODENAME=eagle` |
| 底座 | Debian 10 系，glibc **2.28** |
| C++ ABI 上限 | `GLIBCXX_3.4.25` / `CXXABI_1.3.11` |
| 编译器 | `gcc (Uos 8.3.0.13-deepin1) 8.3.0` |
| 内核 | 4.19，DDE / X11 |
| Electron 兼容性 | Electron 44 不受支持；**Electron 22 支持最好**（用户实测） |

UOS 20 全系（1050 / 1060 / 1070）同为 Debian 10 底座 / glibc 2.28，`eagle` 不能区分小版本。CPU 架构只做 `x86_64`（amd64）。

### 1.3 非目标

- 不做 Web 版发行包（`dsh web` + 系统浏览器）：上一版方案整体废弃，见 §1.4。
- 不接入 COS / 官网 / 自动更新 feed / release tag / 审批 Environment / 代码签名；本期只上传 Actions Artifacts。
- 不改 macOS / Windows 已发布版本的 Electron 版本与打包结果（仅做回归验证其未被兼容层破坏）。
- 不做 AppImage（UOS 常缺 libfuse2）、snap、flatpak、rpm、应用商店。
- 不做 ARM64 / LoongArch / MIPS。
- 不做需要 `DEEPSEEK_API_KEY` 的模型联网 e2e；本期只验证离线启动、原生窗口与本地能力。

### 1.4 上一版 Web 方案的处理（现状：并存，需清理）

以下文件是 Web 版方案产物，采用 Electron 22 桌面端方案后**整体废弃或另存为回退分支**，不得与主线混用：

- `scripts/linux-web-distribution/**`（`build.mjs`、`prepare-linux-web-ci.mjs`、`resources/**`、`README.md` / `.zh.md` / `.i18n.yaml`）
- `.github/workflows/linux-web-package.yml`
- 根 `package.json` 的 `package:linux:web`、`package:linux:web:check`
- `.agents/notes/proposed/process/2026-11-29-linux-web-distribution.md` / `.zh.md` / `.i18n.yaml`（按 `.agents/notes/README.md` 走 rejected 或删除流程）
- 已发布的 GitHub Release 标签 `linux-web-latest`（转历史归档或删除）

**可保留复用的部分**（不必整体删）：`scripts/linux-web-distribution/build.mjs` 的 `manylinux_2_28` 容器编排与 ABI 门禁常量（`GLIBC_FLOOR` / `GLIBCXX_FLOOR` / `CXXABI_FLOOR`）、`resources/postinst|postrm` 建/清 `/usr/bin/dsh` 的做法、`dpkg-deb --build` + `tar -czf` 归档流水线、失败时把错误行打到 Annotations 的诊断步骤。这些能力已在新脚本 `scripts/linux-desktop-distribution/build.mjs` 中独立实现，清理时以新脚本为准。

废弃动作须与 Electron 22 实现**在同一个 PR/变更里**完成，避免仓库里同时存在两套 Linux 构建入口。

## 2. Electron 22 降级的真实代价

### 2.1 版本事实

| | Electron 44（现状） | Electron 22（目标） |
|---|---|---|
| Chromium | 152 | 108.0.5359.62 |
| Node | 24.18.1 | 16.17.1 |
| V8 | — | 10.8 |
| Node-API | 10 | 8 |
| 支持状态 | 活跃 | **2023-10 已 EOL（用户已接受）** |

判定依据：直接抓取 `electron@22.3.27/electron.d.ts` 逐项核对，而非凭印象。Electron 22 的 Chromium 108 对应 Debian 10 / glibc 2.28 时代的系统库，这是它能在 UOS 20 1070 上运行的原因。

### 2.2 三个运行时必须分开看

| 运行时 | 版本 | 适用范围 |
|---|---|---|
| ① 主进程 / preload | Electron 22 内嵌 **Node 16.17.1 / V8 10.8** | `apps/desktop/src/**` 打进 `lib/main.js`、`lib/preload-*.cjs` 等（`apps/desktop/tsdown.config.ts:35-113`） |
| ② renderer | **Chromium 108 / V8 10.8** | `apps/desktop/renderer/*.js`、`apps/web/dist`（`apps/web/vite.config.ts:180` `target:'es2022'`）、所有 `packages/client/*/src/client/**` |
| ③ 宿主构建脚本 / 测试 | CI **Node 24.22.3**（根 `package.json:8-10`） | `apps/desktop/scripts/**`、`apps/desktop/tests/**`、`scripts/**` — **不受降级影响，不要误改** |

### 2.3 硬阻塞：Electron 22 中不存在的 API（① 主进程/preload）

| API | 首次出现 | 位置 | Electron 22 替代 | 当前树 |
|---|---|---|---|---|
| `WebContentsView` / `View` / `contentView.addChildView` / `view.setVisible` | **30.0.0** | `platform-view.ts:4,44,143,171-172,187,226`、`update-overlay.ts:2,41,66,70-71` | `BrowserView` + `addBrowserView/removeBrowserView/setBrowserView/setTopBrowserView` | ✅ 已用 `desktop-view.ts` 抽象 |
| `webUtils.getPathForFile` | **32.0.0** | `preload-app.ts:6,117` | `File.path`（22 里存在） | ✅ 已回退 |
| **`protocol.handle(scheme, handler)`** | **25.0.0** | `main.ts:837`；`mandatory-update-window.ts:47`、`update-dialog.ts:42` 注释 | `protocol.registerStreamProtocol` / `registerBufferProtocol` / `registerFileProtocol` / `registerHttpProtocol`（回调签名 `(request, callback)`，不是 `Request→Response`） | ❌ **未动，最大头** |
| **全局 `fetch` / `Request` / `Response` / `Headers` / ReadableStream** | Node 18+ / Electron 25+ | `web-document.ts:22,37,83-98`（`serveWebDocument` / `forwardWebRequest`）、`main.ts:845,849`、`file-actions.ts:161-179`、`welcome-backend.ts:49`、`mandatory-update-policy.ts:152` | `node:http`/`https` 或 `net.request` + `stream.PassThrough` | ❌ **未动** |
| `session.fetch()` / `net.fetch()` | 25.0.0 / 26~28 | `policy-test-auth.ts:62` | `net.request` / `webRequest`，或注入全局 fetch | ❌ 未动 |
| `webContents` 事件 `will-frame-navigate` | **25.0.0** | `browser-guests.ts:120-122` | `will-navigate` + `will-redirect`；22 上该事件**静默不触发**，导航白名单会失效，属安全回归 | ❌ 未动 |
| `sharedTexture` 模块导入 | 33/34+ | `shared-texture/preload.ts:2,88`、`presenter.ts:6,157`、`transfer.ts:7,72`、`probe.ts:84,88-99` | 已有 `unsupported-platform` 优雅降级；须确认 `import { sharedTexture } from 'electron'` 取到 `undefined` 不会在模块加载期抛错 | ⚠️ 需实测 |
| `Promise.withResolvers()` | Node **22.0.0** | `file-drag.ts:55`、`policy-test-auth.ts:71`、`web-document.ts:10`、`shared-texture/transfer.ts:81` | 显式 `new Promise((resolve, reject) => ...)` | ✅ 已改（`deferred.ts`） |
| `URL.canParse()` | Node 18.17 / Chrome 119 | `browser-guests.ts:157` | `try { new URL(v) } catch` | ❌ 未动 |
| `AbortSignal.any()` | Node 20.3 / Chrome 116 | `file-actions.ts:160` | 手写 abort 组合 / `AbortController` 转发 | ❌ 未动 |
| `await using`（`Symbol.dispose`） | TS 5.2，编译后依赖 Symbol | `operation-history.ts:106`、`operation-journal.ts:176`；`tsdown.config.ts:39,48,94,108` 全为 `target:'es2024'` | 需实测 esbuild 降级 helper 在 V8 10.8 是否可用 / 加 polyfill | ❌ 未动 |

**Electron 22 中已存在、不用改的**（已用 22.3.27 的 `.d.ts` 实证）：`setWindowOpenHandler`、`HandlerDetails.postBody`（`browser-guests.ts:111`）、`webContents.close({waitForBeforeUnload})`、`session.closeAllConnections()`、`registerSchemesAsPrivileged`、`ipcMain.handle` / `ipcRenderer.invoke`、`nativeTheme`、`app.getPath` / `getAppPath` / `getVersion` / `getLocale` / `setAppLogsPath` / `getPreferredSystemLanguages()`（22.0.0）、`setAboutPanelOptions`、`setAsDefaultProtocolClient`、`powerMonitor`、`Menu` / `Tray` / `Notification` / `nativeImage` / `clipboard` / `dialog` / `shell`、`openDevTools({mode:'detach'})`、`WebFrameMain`、`preload-error` / `render-process-gone`、`contextBridge`。`screen`、`utilityProcess` 全仓桌面端未使用。

### 2.4 硬阻塞：renderer（Chromium 108）运行时 API 缺口（②）

`apps/web/vite.config.ts:180` 的 `target:'es2022'` 只转译**语法**，不 polyfill **运行时 API**。以下源码会打进 `apps/web/dist` 并在 Chromium 108 里执行：

- `apps/desktop/renderer/mandatory-update-frame.js:8,36` — `Promise.withResolvers()`（**当前树仍未改**）。
- `packages/client/product-analytics/src/index.ts:76,84`、`environment-query.ts:28`
- `packages/client/ui-agent-preset/src/client/section-store.ts:103`、`seat-store.ts:232`
- `packages/client/ui-approval/src/client/index.ts:56`、`contract/slots.ts:119`
- `packages/client/ui-file-actions/src/client/files.ts:53` — `URL.canParse`
- `packages/api/workspace-files/src/client/change-feed.ts:29`
- `packages/api/gateway/src/client/stream-client.ts:217`、`remote-stream.ts:111`、`remote-events.ts:130,159`、`index.ts:494,545` — `AbortSignal.any`

→ 需要 **Linux 专用 Vite 构建 + polyfill 注入**（`Promise.withResolvers`、`URL.canParse`、`AbortSignal.any`、`Array.prototype.toSorted/with`、`Object.groupBy` 等），或全仓改写这些客户端源码。这是与协议子系统并列的第二大头。

### 2.5 两个必须重写的子系统（工作量最大的部分）

1. **自定义协议服务**：`web-document.ts` 的 `serveWebDocument(request: Request): Promise<Response>` 与 `forwardWebRequest()` 整体建立在 `protocol.handle` + Fetch API 之上。Electron 22 下必须用 `register*Protocol` + `net.request` / `node:http` + 流**重写整个子系统**，不是改一行。
2. **前端运行时**：Chromium 108 缺上述运行时 API，需要 Linux 专用构建产物 + polyfill，或全仓改写客户端源码。二者都会影响 macOS / Windows 的共享代码，须一起回归。

### 2.6 推荐解法：兼容层 + 独立 Node 24 Host（工作树已部分落地）

1. **视图抽象**：`desktop-view.ts` 收敛 `WebContentsView` ↔ `BrowserView` 差异 ✅ 已落地。
2. **路径兼容**：`preload-app.ts` 在 22 下走 `File.path` ✅ 已落地。
3. **Promise 语法**：`deferred.ts` 替代 `Promise.withResolvers()` ✅ 主进程已落地；renderer 侧仍缺（§2.4）。
4. **Host / CLI 不走 Electron 内嵌 Node**：`main.ts:212-214` 让 Linux 打包态 `node` 指向 `resources/runtime/primary-runtime/dependencies/node/bin/node`（独立 Node 24）；`cli/dsh-linux` 用该 Node 直接跑 `dsh-desktop-host/lib/cli.js`，无 `ELECTRON_RUN_AS_NODE` ✅ 已落地。**仍需补**：`prepare-runtime.ts:30-33`（Linux 可执行文件是 `electron` 不是 `.app`）、`versions.json` 的 node 版本应写 24.22.3、`node-environment.ts:15` 的 Linux 例外、`runtime/bin/node` 包装器、README 的例外说明。
5. **Electron 22 二进制**：用 `@electron/get` 或同类机制下载 `electron-v22.3.27-linux-x64.zip`，经 `electronDist` 传入；不改 `apps/desktop/package.json:78` 的 `electron: ^44.11.5`（Q14）。
6. **协议服务与前端运行时**：按 §2.5 重写，这是剩余主要工作量。

### 2.7 原生模块

| 组件 | N-API / 编译目标 | Electron 22 下处置 |
|---|---|---|
| `@deepseek-ai/node-addon-system` `system.node` | **N-API 8**（`native/system/packages/linux-x64/prebuilds.json:9-22`、`native/system/scripts/build.ts:57,62`） | 理论兼容，须实测 glibc ≤ 2.28 |
| `landlock-run` | 静态 musl | 与 Node ABI 无关，只受内核 4.19 Landlock ABI 影响 |
| `node-pty@1.2.0-beta.15` | N-API prebuild | 需在 `quay.io/pypa/manylinux_2_28_x86_64` 内 `npm_config_build_from_source=true` 重编（`scripts/prepare-linux-node-pty.sh` 扩展为 Electron 22 目标）；`runtime-file-policy.ts:38-44` 已按 `linux-x64` 过滤 prebuilds |
| `koffi@3.1.1` | **N-API 8 / node 16 基线**（`cnoke: { api: vendor/node-api-headers, node: 16, napi: 8 }`） | ABI 兼容；重点查 glibc 符号 |
| `sharp@0.35.5` | `engines.node >=20.9.0`，libvips 预编译 | **只能留在独立 Node 24 Host 侧**；若被 Electron 22 主进程加载直接失败 |
| `fs-ext` | 传统 node-gyp / NAN | 需在 manylinux 2.28 容器内重编，ABI 与 Node 16 绑定 |
| `sherpa-onnx-node@1.13.8` | 预编译要求 **GLIBC_2.32** | **Q10 降级**：Linux 剔除该原生库，本地语音识别不可用，云端 `deepseek-asr` 兜底 |
| `@vscode/ripgrep` 的 `rg` | Go 静态 | 与 Node ABI 无关，只需 ABI 门禁 |
| `@deepseek-ai/libreoffice-kit-linux-x64-glibc` | 可执行文件/数据 | 只需 glibc 2.28；引擎名 `linux-x64-glibc` 与 target 名 `linux-x64` **不可混用** |
| `shared-texture` / `frame-forwarding.node` | 仅 darwin/win32 构建 | Linux 不分发，已有优雅降级，无需改动 |

glibc 2.28 校验先例可复用：`scripts/ssh-helper/native.ts:61-63`、`.gitlab-ci.yml:50-60`、`.github/workflows/build-exe-for-python-sdk.yml:226-262`、`scripts/linux-web-distribution/build.mjs:27-29`。

### 2.8 构建工具链（已实证，结论乐观）

| 检查项 | 结论 |
|---|---|
| `app-builder-lib@26.17.0` `computeElectronVersion` | **不拒绝 22**，只要求固定版本（非 range）；`getElectronVersionFromInstalled` 读 `node_modules/electron/package.json`。若改 `apps/desktop/package.json:78` 必须钉死版本或显式设 `electronVersion` |
| `ElectronFramework.selectElectron()` | 支持 zip / 目录 / 已解包目录三种 `electronDist` — 正好用于「mac/win 用 44、Linux 用另下载的 22.3.27」 |
| Linux target 版本门槛 | `isElectronVersionGreaterOrEqualThan` **只用于 snap**（core18/20/22、core24）；**deb / tar.gz / dir 没有版本门槛**，`linuxPackager.js:36-63` 正常分派 `deb` |
| `electronFuses: { runAsNode: true }` | `FuseVersion.V1` 在 Electron 22 上安全（`RunAsNode` fuse 自 Electron 12 引入）；但 builder 会过滤 undefined 项且注释警告旧版可能报 "fuse wire not long enough"。当前树保守地在 Linux 置 `undefined`（注释：22 默认已启用 runAsNode，不用新版 builder 去 patch），**保持这个决定** |
| `asar` / `electronDist` / `artifactName` / `deb.depends` | 与 Electron 版本无关；builder 默认 deb 依赖只有 9 项，缺 `libgbm1/libdrm2/libx11-xcb1/libxkbcommon0/libcups2/libasound2/ca-certificates`，当前树 `electron-builder-config.mjs:284-288` 已补齐 |
| `patches/app-builder-lib@26.17.0.patch` | 只加 DMG `ULMO`，与 Linux 无关，无需改 |
| `electron-updater@6.8.9` | 无 `engines`、无 electron peer；Linux 分支（`AppImageUpdater` / `DebUpdater`）在无 `APPIMAGE` 时只 warn 不崩；运行时只依赖 Electron 22 都有的 `net.request` / `session.fromPartition` / `autoUpdater` / `Notification` / `app.getVersion`。本期 Linux 不启用更新，当前树已把 `update` 置 `undefined`（`publish: null`、不生成 `app-update.yml`） |
| `verified-versions.json` / `check-versions.mjs` | 只记录 windows/macos 的 `44.11.5`；「Linux 专用 22」路线下不变红，整仓降 22 才需要处理 |

### 2.9 全平台回归范围

兼容层改动落在 `apps/desktop/src`、`packages/account/deepseek-account`、`tsconfig.client.json`，被 macOS / Windows 构建共用。必须回归：

- macOS arm64 / x64 的签名、公证、DMG/ZIP 双 lane（`package-target.ts:533-551`）。
- Windows x64 的 NSIS、EV 签名、签名缓存（`package-target.ts:446-480`）。
- 现有 `apps/desktop/tests/*.spec.ts`（已有不少 Linux 用例：`main-startup.spec.ts:873,1212,1334,1375,1477`、`keyboard.spec.ts:84,324,714,835`、`microphone-permissions.spec.ts:63`、`fatal-recovery.spec.ts:54`）与 `scripts/desktop-package-forms.spec.ts`。

若不愿承担全平台回归，可退到「Linux 专用分支」双代码线（Q13 备选）。

## 3. 技术设计

### 3.1 构建基线与容器

沿用仓库既有 glibc 2.28 惯例：`quay.io/pypa/manylinux_2_28_x86_64` 容器内编译原生模块并校验符号版本；归档可在宿主 `ubuntu-24.04` 完成。

**ABI 门禁**：遍历最终包内全部 ELF，用 `readelf --version-info` 汇总并断言 `GLIBC_* ≤ 2.28`、`GLIBCXX_* ≤ 3.4.25`、`CXXABI_* ≤ 1.3.11`，`readelf --file-header` 确认 `Advanced Micro Devices X86-64`，`ldd -r` 无未解析符号。`scripts/linux-desktop-distribution/abi-gate.mjs` 已实现；门禁必须能拒绝注入高版本符号的非法用例。全树扫描结果写入 `abi-report.json` 并随免安装包分发；可选原生模块越界时按 Q10 降级，不因静态误报阻断（例如 `node-pty` 有 `prebuilds/` fallback）。

### 3.2 打包链路：两条路径需二选一（Q15）

工作树里目前**并存**两条 deb 产出路径：

| 路径 | 实现 | 状态 |
|---|---|---|
| A. electron-builder 原生 `deb` target | `electron-builder-config.mjs:268` `linux.target: ['deb']` + `deb.afterInstall/afterRemove` 指向 `scripts/linux-desktop-distribution/resources/postinst|postrm` | 已配置，但依赖 `package-target.ts` 的 `linux-x64` target（尚未加） |
| B. 独立脚本 `dpkg-deb --build` | `scripts/linux-desktop-distribution/build.mjs` 从 electron-builder `--dir` 的 `linux-unpacked/` 产出 portable tar.gz + 可选 deb（手写 `control.in` / `postinst` / `postrm`） | 已实现，与上一版 Web 方案验证过的归档流水线一致 |

**建议**：统一走 **B**——electron-builder 只负责 `--dir` 产出 `linux-unpacked/`，由独立脚本产出 deb 与 portable 两个产物。理由：两个产物来自同一棵树、命名与校验集中、避免 builder 26 的 fuse/版本差异、且上一版已跑通 `dpkg-deb --build`。若采用此建议，把 `linux.target` 调整为 `['dir']`（或保留 `['deb']` 但完整打包路径不再使用），并删掉重复的 `deb.afterInstall/afterRemove` 配置。**这是一项待拍板决策（Q15）**，确定后再改代码，避免两条路径产出不一致的 deb。

### 3.3 `package-target.ts` 的 `linux-x64` target（最大剩余阻塞）

在现有 `package-target.ts` 最小扩展：

- `DesktopPackageTargetName` / `TARGETS` / `DesktopPackageTarget.platform` / `builderPlatform` 加 `linux-x64` / `'linux'` / `'--linux'`（`:51,56,58,62-84`）。
- `resolveDesktopPackageTarget()` 放宽宿主校验（`:172-194`）；`--skip-notarization` 改为「非 darwin 一律拒绝」（`:242`）。
- `main()` 环境选择与 `packConcurrency` 增加 Linux 分支，避免回退到 `resolveWindowsPackageSettings`（`:341-351,381-391,426-428`）。
- Linux 走「无签名、无公证、无 update 配置、无 release record」路径：`createElectronBuilderConfig` 已把 `update` / `policy` 置空，需在 `package-target.ts` 跳过 `writeReleaseRecord` 与 `resolveDesktopAutoUpdateConfig` / `desktopBuildRecordFilename` 调用（`:430,441-447,565-567`），从而绕开 `apps/desktop-publisher` 三平台枚举（Q4）。
- `desktop-package-environment.mjs` 增加 Linux 配置来源与「无签名/无公证」校验分支，避免落入 `else` 分支的 Apple 凭据校验（`:61,68,124-157`）；`.d.mts` 放宽 `'win32'|'darwin'`。
- `desktop-toolchain-preflight.ts` 类型放宽到 linux，补 `fpm` / `dpkg-deb` / `ar` / `readelf` / `xvfb-run` 探测。
- `prepare-runtime.ts:30-33`（Linux 可执行文件 `electron`、`versions.json` 写 24.22.3）、`smoke-packaged-runtime.ts:13-18`（`linux-unpacked`、小写 `resources`、根目录 `deepseek-harness`）、`smoke-prepared-runtime.ts` / `smoke-runtime.ts`（Linux 用独立 Node 24）补 Linux 分支。
- `apps/desktop/package.json` 与根 `package.json` 加 `package:linux:x64` / `:dir` / `:portable` / `:check`；**不加** `upload:*`（本期不发布）。

### 3.4 deb 与免安装包

- `postinst` 建 `/usr/bin/dsh` 符号链接、`postrm` 只清理指向 `/opt/DeepSeek Harness` 内部的链接；`.desktop` 提供 `Name` / `Exec` / `Icon` / `Terminal=false` / `Categories=Development;Utility;`。本期**不注册 `dsh://` 协议**（`.desktop` 不处理 URL 位置参数）。
- hicolor 图标由 `apps/desktop/resources/icon.png` 生成 16/32/48/64/128/256/512 尺寸。
- 免安装包附加 `run.sh`、`dsh` launcher、`install-desktop-entry.sh`（无 root 写 `~/.local/share/applications`）、`.desktop` 模板、`README.txt`、`SHA256SUMS`、`abi-report.json`。脚本 `chmod 0755`，CI 校验 tar 成员可执行位；解压到含空格与中文的路径也要能启动。
- 所有启动脚本一律 LF（仓库 `.gitattributes` 已有 `* text=auto eol=lf`）。

### 3.5 沙箱与系统依赖

- Electron 22 / Chromium 108 在 Debian 10 需要：`libgtk-3-0`、`libnss3`、`libnotify4`、`libxss1`、`libxtst6`、`libatspi2.0-0`、`libsecret-1-0`、`libgbm1`、`libdrm2`、`libx11-xcb1`、`libxkbcommon0`、`libcups2`、`libasound2 | libasound2t64`、`xdg-utils`、`ca-certificates`（外加 `libc6 >= 2.28`、`libstdc++6`）。当前树 `electron-builder-config.mjs:284-288` 与 `resources/control.in` 已按此写。相对 Electron 44 / Chromium 152，22 不需要 t64 重命名库与较新内核特性。
- deb 走 `postinst` 把 `chrome-sandbox` 设为 `root:root` + **4755**；UOS 内核 4.19 若关闭非特权 userns，这是启动必需。免安装包无法 setuid，提供显式 `DSH_DISABLE_SANDBOX=1`（由 `run.sh` 转 `--no-sandbox`），**不默认静默关闭沙箱**，并在 `README.txt` 说明安全含义。仓库已有 userns 先例：`.github/workflows/sandbox.yml:84-90`、`scripts/prepare-ci-bubblewrap.sh:36-37`。
- DDE / X11 与 Wayland 会话分别实测；必要时记录 `--ozone-platform` 取值。

### 3.6 冒烟

- 容器内 `xvfb-run` 启动 Electron 22 应用，确认**原生窗口**创建（不是浏览器标签）、首页加载、Host 起停、`dsh --version`。
- `smoke-packaged-runtime.ts` 扩展 Linux 分支：`linux-unpacked`、`resources`、`app.asar` / `app.asar.unpacked`、Office 转换、ripgrep 搜索、bundled Python 相关能力。
- 自定义协议服务（`dsh-app://`）在 Electron 22 下必须单独冒烟，因为它是重写的子系统（§2.5）。
- 不做模型联网 e2e。

## 4. Workflow 设计（`.github/workflows/linux-desktop-package.yml`，尚未创建）

```
name: Package Desktop · Linux · x64 (Electron 22)
on: workflow_dispatch (inputs: source_ref, preset, version_mode, build_version,
                                compression_level, portable)
      + push (branches: [master])   # 默认分支是 main，手动 dispatch 无法注册新 workflow
permissions: contents: read
concurrency: { group: linux-desktop-package, cancel-in-progress: false }

jobs:
  package:            # runs-on: ubuntu-24.04
    steps:
      1. checkout@v7.0.1、校验 source_ref
      2. pnpm/action-setup@v5.0.0 + setup-node@v7.0.0 (^24.22.3)
      3. pnpm install --frozen-lockfile
      4. prepare-linux-desktop-ci.mjs：解析版本、写 Step Summary
      5. 下载 electron-v22.3.27-linux-x64.zip 到 <staging>/electron22
      6. manylinux_2_28 容器内重编 node-pty / 原生模块（prepare-linux-node-pty.sh 扩展）
      7. pnpm run package:desktop:linux:x64 --check --build-version <version>
      8. pnpm run package:desktop:linux:x64:dir --build-version <version>  # linux-unpacked
      9. scripts/linux-desktop-distribution/build.mjs --version <version> --deb  # deb + tar.gz
     10. ABI 门禁全树扫描 + dpkg-deb -I/-c + 文件名/可执行位断言 + SHA256SUMS
     11. upload-artifact@v7.0.1 ×3（archive: false、retention-days: 14、
         if-no-files-found: error）；if: always() 上传诊断日志
     12. 失败时 Surface build failure lines：打印 build.log 尾部并以 ::error:: 输出错误行
```

版本解析复用平台无关的 `apps/desktop/scripts/desktop-ci-version.mjs`；若纳入 `scripts/desktop-package-forms.spec.ts`，须与现有三个 Desktop 打包 workflow 的前 7 个输入同序同默认值（`scripts/desktop-package-source.spec.ts:8` 也要补 Linux 用例）。

## 5. 文件清单（标注当前状态）

### 5.1 已落地（不要重做，只需复核）

`apps/desktop/scripts/electron-builder-config.mjs`、`desktop-build-paths.mjs` / `.d.mts`、`prepare-cli.ts`、`prepare-dsh.ts`；`apps/desktop/src/deferred.ts`、`desktop-view.ts`、`file-drag.ts`、`main.ts`、`mandatory-update-policy.ts`、`platform-view.ts`、`policy-test-auth.ts`、`preload-app.ts`、`shared-texture/transfer.ts`、`update-overlay.ts`、`web-document.ts`（BOOT 部分）；`apps/desktop/cli/dsh-linux`；`packages/account/deepseek-account/src/client-metadata.ts` 与测试；`tsconfig.client.json`；`scripts/linux-desktop-distribution/**`。

### 5.2 必须补（当前阻塞）

`apps/desktop/scripts/package-target.ts`、`desktop-package-environment.mjs` / `.d.mts`、`desktop-toolchain-preflight.ts`、`prepare-runtime.ts`、`smoke-packaged-runtime.ts`、`smoke-prepared-runtime.ts`、`smoke-runtime.ts`、`node-environment.ts`（Linux 例外）、`runtime/bin/node` 包装器；`apps/desktop/package.json` 与根 `package.json` 的 linux 脚本；`.github/workflows/linux-desktop-package.yml`；`prepare-linux-desktop-ci.mjs`；`apps/desktop/resources/` 的 hicolor 图标集。

### 5.3 必须重写（§2.5 两个硬阻塞）

`apps/desktop/src/web-document.ts`（`serveWebDocument` / `forwardWebRequest` 改为 `register*Protocol` + `net.request`/`node:http` + 流）、`main.ts:837`（`protocol.handle`）、`main.ts:845,849`、`file-actions.ts:161-179`、`welcome-backend.ts:49`、`mandatory-update-policy.ts:152`、`policy-test-auth.ts:62`（全局 fetch / `ses.fetch`）、`browser-guests.ts:120-122,157`（`will-frame-navigate` / `URL.canParse`）、`file-actions.ts:160`（`AbortSignal.any`）、`operation-history.ts:106` / `operation-journal.ts:176`（`await using`）；renderer 与客户端源码的运行时 API 缺口（§2.4）——Linux 专用 Vite 构建 + polyfill 或全仓改写。

### 5.4 门禁与测试

`apps/desktop/tests/desktop-build-paths.spec.ts:82/91/92`、`package-target.spec.ts:29/32`、`installer-packaging.spec.ts:21/28`、`shell-file-selection.spec.ts:31-32,90`、`scripts/desktop-package-forms.spec.ts:7`、`scripts/desktop-package-source.spec.ts:8`；`apps/desktop/src/command-manager-entry.ts:37`（Linux 的 CLI 安装需优雅禁用，deb 由 `postinst` 建链接）。`scripts/verify-application-entrypoints.ts` 的 `SOURCE_PATTERNS` 不含 `scripts/**`，且 `cli/dsh-linux` 是无扩展名 sh 脚本，低风险；仅在新增带 shebang 的 `apps/**/*.js|mjs` 或 `packages/**/*.js|mjs` 时才需登记 `EXECUTABLE_SOURCE_ALLOWLIST`。

`apps/desktop-publisher/**` 本期不发布，可不动（Linux 走「无 update / 无 release record」路径绕过三平台枚举）；若将来放宽 publisher，则需同步 `desktop-auto-update-environment.mjs:36,77-84,91-95,105-113`、`.d.mts:8` 与一批 publisher 测试。`apps/desktop/src/updates/electron-updater/provider.ts:13,46-50` 在完全关闭 Linux update 时不触发。

### 5.5 文档

`apps/desktop/packaging/README.md` / `README.zh.md`（删除 L100「Linux 不是受支持的 Desktop 发布目标」，补 Electron 22 打包、两种产物、沙箱/依赖/无自动更新、glibc 矩阵、语音降级）、`apps/desktop/publishing/README*.md`、`apps/desktop/README*.md`（L127 的 `ELECTRON_RUN_AS_NODE` 加 Linux 例外）、新增 `scripts/linux-desktop-distribution/README*.md` 双语对、`proposed/process/` Agent Note 三件套。

### 5.6 明确不动

`apps/desktop-publisher/**`（本期不发布）、`patches/app-builder-lib@26.17.0.patch`、`packages/experimental/speech-to-text-sensevoice/**`（降级由打包排除实现，不改实验包行为）、macOS / Windows 专属签名公证模块、`apps/desktop/package.json:78` 的 `electron: ^44.11.5`（Q14）。

## 6. 分阶段实施与验收

| 阶段 | 内容 | 验收标准 |
|---|---|---|
| **P0 · 可行性门禁** | ① UOS 20 1070 真机或等价 Debian 10 容器跑通 Electron 22.3.27 最小窗口；② 确认 Chromium 108 能加载 `apps/web/dist`（polyfill 前先测基线）；③ 确认 `app-builder-lib@26.17.0` 接受 `electronDist` 指向 22.3.27 并产出 `linux-unpacked/`；④ 确认 `sharedTexture` 模块导入在 22 上不抛错 | 四项全通过才进入 P1；③ 已由源码实证（§2.8），④ 需实测 |
| **P1 · 兼容层（部分完成）** | 已完成：视图抽象、`File.path` 回退、`deferred.ts`、独立 Node 24 Host/CLI、平台类型、部分测试。**待补**：协议服务子系统重写（§2.5.1）、renderer / 客户端 polyfill（§2.4 / §2.5.2）、`URL.canParse` / `AbortSignal.any` / `await using` / `will-frame-navigate` / 全局 fetch、`node-environment.ts` 与 `runtime/bin/node` 的 Linux 例外、`versions.json` | 同一份源码在 Electron 44（macOS/Windows 回归）与 Electron 22（Linux）下都能启动；`dsh-app://` 协议服务在 22 下可用；现有单测与快照通过 |
| **P2 · Linux target** | `package-target.ts` 加 `linux-x64`、Linux 配置分支、工具链预检、`prepare-runtime` / smoke 的 Linux 路径、npm 脚本、Q15 二选一定稿 | `--check` 通过；`package:linux:x64:dir` 产出 `linux-unpacked/`；`smoke-packaged-runtime` Linux 分支通过；`dsh --version` 通过；ABI 门禁通过且能拒绝非法用例 |
| **P3 · 两种产物与 CI** | 独立打包脚本产出 deb + portable、workflow、表单门禁、负例测试 | 手动 dispatch 成功且三个 artifact 齐全；文件名断言、tar 可执行位、`dpkg-deb -I/-c`、SHA256SUMS 校验通过 |
| **P4 · 废弃 Web 方案** | 删除 §1.4 清单、清理 Release 标签与 Agent Note | 仓库只剩一套 Linux 构建入口；文档 gate 全通过 |
| **P5 · 全平台回归与真机** | macOS arm64/x64、Windows x64 打包回归；UOS 20 1070 按 §6.1 验收；双语文档与 Agent Note；按 `dsh-pre-push-checks` 跑聚焦检查 | 见下 |

### 6.1 真机冒烟清单

1. `sudo dpkg -i <deb>`，应用菜单出现图标并启动**原生 Electron 窗口**（不是浏览器标签）；`dpkg -r` 干净卸载，`/usr/bin/dsh`、`.desktop` 无残留。
2. 首次启动（断网）不崩溃；登录 / 本地 profile 创建；`~/.dsh` 可写。
3. `dsh://` 协议本期不注册（文档明示）；`dsh --version`、CLI 启动器可用；`dsh-app://` 自定义协议服务可用（重写后的专项验证）。
4. 中文输入法（DDE/搜狗）、高 DPI 缩放、X11 与 Wayland 分别验证。
5. 托盘缺失不导致启动失败（Linux 无托盘为既有行为）；关闭 / 重启应用正常。
6. `chrome-sandbox` setuid 生效；若 userns 关闭，deb 仍能启动；免安装包在 `DSH_DISABLE_SANDBOX=1` 时给出明确提示。
7. 免安装包解压到含空格中文路径可启动；`install-desktop-entry.sh` 无 root 写入 `~/.local/share/applications`。
8. 离线场景：Office 转换、ripgrep 搜索、bundled Python 相关能力按现有 smoke 覆盖；记录哪些能力降级。
9. 语音输入专项：云端 `deepseek-asr` 可用；本地 SenseVoice 给出可操作的「不可用」提示，不拖垮主进程；包内不残留 `sherpa-onnx` 原生二进制。
10. 安全中心「允许任意应用」开关在默认与放行两种状态下分别验证未签名 deb / 免安装包能否安装启动，所需操作写进发行说明。

## 7. 风险登记

| 风险 | 影响 | 缓解 / 门禁 |
|---|---|---|
| Electron 22 已 EOL（Chromium 108） | 安全与维护风险 | 用户已明确接受；文档披露，仅作 Linux 专用构建，不替换已发布平台 |
| **自定义协议服务基于 `protocol.handle` + Fetch API** | Electron 22 下 `dsh-app://` 整体不可用，可能白屏 | §2.5.1 重写为 `register*Protocol` + `net.request`/`node:http` + 流；P1 专项冒烟 |
| **Chromium 108 缺运行时 API** | renderer 白屏或功能缺失 | Linux 专用 Vite 构建 + polyfill 或全仓改写客户端源码；P0 ② 先测基线 |
| 兼容层改动破坏 macOS / Windows 已发布版本 | 全平台回归失败 | P5 含两平台打包回归；`scripts/desktop-package-forms.spec.ts` 与现有 spec 全绿 |
| `app-builder-lib` 的 `electronFuses` 在旧 Electron 上报 "fuse wire not long enough" | 打包失败 | 当前树已在 Linux 置 `undefined`，保持；若走整仓降级需重新评估 |
| Chromium 108 不加载 ES2022 前端 / 较新 Web API | 白屏 | P0 用 `xvfb-run` 实测；必要时 Linux 单独设置 Vite target 或注入 polyfill |
| Electron 22 内嵌 Node 16 跑不动 Node 24 Host | CLI / Host 崩溃 | 已落地：Linux 启动器用独立 Node 24；P2 补 `versions.json` / `node-environment.ts` 例外 |
| 原生 addon 按 N-API 8 / glibc 2.28 重编失败 | `GLIBC_x.xx not found` 或 ABI 不匹配 | `prepare-linux-node-pty.sh` 扩展 + 全树 ABI 门禁；越界模块按 Q10 排除或阻断 |
| UOS 禁用非特权 userns、`chrome-sandbox` 无 setuid | Electron 启动即崩 | deb `postinst` 4755；免安装包显式 `DSH_DISABLE_SANDBOX=1`；P5 实测 |
| `libasound2` 在更新系统改名 `t64` | deb 安装失败 | `depends` 以 Debian 10 旧名为基准并用 `|` 备选 |
| 产物体积过大（Electron 22 + Node 24 + CPython + Office + Web dist） | artifact 超限、下载慢 | Q3 已定全内建；P3 记录体积，超 500 MB 单独评审 |
| 无签名、无自动更新、无官网入口 | 用户误以为正式发行版 | 产物名、`README.txt`、Actions 描述、文档标注「手动分发 / 手工升级」；SHA-256 随包 |
| **两套 Linux 构建入口并存、两条 deb 路径并存** | 维护混乱、产物不一致 | P4 同批删除 Web 方案全部产物；Q15 定稿后收敛 deb 产出路径 |

## 8. 决策记录

| # | 问题 | 决定 |
|---|---|---|
| Q1 | 目标机与基线 | UOS Desktop 20 Professional 1070，glibc 2.28（实测），Debian 10 底座；`GLIBCXX_3.4.25` / `CXXABI_1.3.11` / GCC 8.3.0 |
| Q2 | 免安装包形态 | 仅 `tar.gz` 目录包，不做 AppImage |
| Q3 | 运行时载荷 | 全内建（Electron 22 + 独立 Node 24 + CPython + Office + Web dist），超 500 MB 单独评审 |
| Q4 | COS / 官网 / 自动更新 | 本期不接，只上传 Actions Artifacts；Linux 走「无 update / 无 release record」绕过 publisher 三平台枚举 |
| Q5 | runner | hosted `ubuntu-24.04` + `manylinux_2_28_x86_64` 容器内编译，归档可在宿主 |
| Q6 | deb 内 `/usr/bin/dsh` | 是，`postinst` 建、`postrm` 清理 |
| Q7 | 产物命名 | 固定 `…-linux-amd64.deb` 与 `…-linux-x64-portable.tar.gz`，CI 断言 |
| Q8 | 文档落位 | 保留本计划于 `.agents/plans/`；实施时另写 `proposed/process/` Agent Note 三件套并更新双语 README |
| Q9 | 触发方式 | `master` push 自动触发 + `workflow_dispatch`（默认分支是 `main` 且与 master 无共同祖先，新 workflow 无法在默认分支注册） |
| Q10 | 本地 SenseVoice 降级 | 用户已接受；Linux 构建剔除 `sherpa-onnx` 原生库，云端 ASR 兜底 |
| **Q11** | 产品形态 | **真正的 Electron 桌面端应用**，Web 版方案废弃（用户拍板） |
| **Q12** | Electron 版本 | **Linux 采用 Electron 22.3.27**（用户实测 UOS 20 1070 上支持最好），EOL 风险已接受 |
| **Q13** | 降级范围（待确认） | **推荐**：主线 macOS/Windows 保持 Electron 44，Linux 通过兼容层 + 独立 Node 24 Host 走 Electron 22；备选：整仓降到 22（需全平台回归 + `verified-versions.json` 更新）或 Linux 专用分支（双代码线维护） |
| **Q14** | Electron 22 二进制 | 用 `@electron/get` 单独下载，经 `electronDist` 传入；不改 `apps/desktop/package.json:78` 的 `electron: ^44.11.5`；`electronFuses` 在 Linux 置 `undefined` |
| **Q15** | deb 产出路径（待确认） | **建议**：electron-builder 只做 `--dir`，deb 与 portable 统一由 `scripts/linux-desktop-distribution/build.mjs` 用 `dpkg-deb --build` 产出；若坚持 builder 原生 `deb` target，则删掉独立脚本的 deb 分支，避免两条路径不一致 |
| **Q16** | 工作树已有改动 | 视为用户工作，**不重做、不覆盖**；实施从 §0.1 的「尚未落地」清单继续 |

## 9. 真机诊断（已确认 / 可复核）

**已实测确认**：`ldd --version = 2.28`、`GLIBCXX_3.4.25`、`CXXABI_1.3.11`、`gcc (Uos 8.3.0.13-deepin1) 8.3.0`、`MinorVersion=1070`、Electron 44 不支持 / Electron 22 支持最好。

仍需采集（非阻塞）：`uname -m`（须 `x86_64`）、`XDG_SESSION_TYPE`、`kernel.unprivileged_userns_clone`、缺失的运行库、默认浏览器与 `xdg-open`、安全中心「允许任意应用」开关状态，以及 Electron 22 在该机上的具体启动表现（原生窗口、输入法、高 DPI、`dsh-app://` 协议）。

## 10. 参考

- 现有打包入口：`apps/desktop/scripts/package-target.ts`、`electron-builder-config.mjs`、`desktop-build-paths.mjs`、`desktop-package-environment.mjs`、`prepare-runtime.ts`、`smoke-packaged-runtime.ts`。
- 现有打包 workflow：`.github/workflows/windows-package.yml`、`macos-package.yml`、`macos-intel-package.yml`。
- Electron 22 实证：`electron@22.3.27/electron.d.ts`（unpkg）、`app-builder-lib@26.17.0` 的 `out/electron/electronVersion.js:20-23,103-108`、`out/electron/ElectronFramework.js:147-163,168-232`、`out/targets/LinuxTargetHelper.js:90-104,118-124`、`out/targets/FpmTarget.js:312-315`、`out/platformPackager.js:262-300`、`@electron/fuses@1.8.0/dist/config.js:13`。
- glibc 2.28 惯例：`scripts/prepare-linux-node-pty.sh`、`scripts/ssh-helper/native.ts:42-73`、`.github/workflows/build-exe-for-python-sdk.yml:226-262`、`.gitlab-ci.yml:50-60`、`scripts/linux-web-distribution/build.mjs:27-29`。
- 运行时：`scripts/primary-runtime/prepare.ts:199-249`、`lock.json:78-101`、`apps/desktop/src/host-process.ts:215,238,258-272`、`apps/desktop/src/node-environment.ts:12-18`。
- 平台与文档规则：`.github/AGENTS.md`、`docs/AGENTS.md`、`docs/architecture.md:41-47`、`.agents/notes/README.md`、`scripts/verify-application-entrypoints.ts`。
- 决策记录：`.agents/notes/implemented/architecture/2026-08-25-electron-desktop-packaging-and-updates.md`、`.agents/notes/implemented/architecture/2026-09-10-desktop-web-wrapper.md`、`.agents/notes/implemented/architecture/2026-10-15-desktop-shared-texture-api.md`。
- 外部事实：UOS 20 全系 Debian 10 底座 / glibc 2.28 / GCC 8.3；Electron 22 = Node 16.17.1 / Chromium 108 / V8 10.8 / Node-API 8，2023-10 EOL。
