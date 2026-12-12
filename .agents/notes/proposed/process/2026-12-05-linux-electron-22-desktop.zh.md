# Agent Note: Linux Electron 22 桌面发行包

Status: proposed

[English](2026-12-05-linux-electron-22-desktop.md) | 中文

## 问题

统信 UOS Desktop 20 Professional 1070 使用 Debian 10 底座，glibc 2.28、GLIBCXX_3.4.25 与 CXXABI_1.3.11。Electron 44 在该系统上无法启动，实测 Electron 22.3.27 支持最好。仓库已发布的 macOS 与 Windows 桌面端基于 Electron 44 / Node 24 / Chromium 152，桌面壳、随包 Host 与发布链路都按该运行时构建。此前以 `dsh web` 加系统浏览器做了一版发行包作为折中，但被判定不是真正的桌面应用。Linux 必须交付原生 Electron 窗口，同时不破坏已发布平台。

## 提案

macOS 与 Windows 保持 Electron 44。新增 `linux-x64` target，用单独下载的 Electron 22.3.27 发行包作为 electron-builder `--dir` 的输入，并通过兼容层让同一份桌面壳源码同时服务两个版本。交付 `deepseek-harness-<version>-linux-amd64.deb` 与 `deepseek-harness-<version>-linux-x64-portable.tar.gz`，两者都由 `scripts/linux-desktop-distribution/build.mjs` 从同一棵 `linux-unpacked/` 树产出。随包 Host 与 CLI 运行在独立 Node 24 运行时上，绝不使用 Electron 22 内嵌的 Node 16。在同一次变更中删除 Web 版发行包目录、workflow、npm 脚本与提案 Agent Note，使仓库只剩一套 Linux 构建入口。

## 发行包细节

兼容层覆盖 `WebContentsView` 与 `BrowserView`、`webUtils.getPathForFile` 与 `File.path`、`protocol.handle` 与 Fetch API 对 `registerStreamProtocol` 与 `net.request`、`Promise.withResolvers` 及 Chromium 108 / Node 16 缺失的其他运行时 API，以及 Linux 专有路径约定（`linux-unpacked`、小写 `resources`、`deepseek-harness` 可执行文件）。Linux 产物不携带强制更新策略、更新 feed、release record、代码签名，也不经过 publisher 目标枚举。deb 把 `chrome-sandbox` 设为 4755 并链接 `/usr/bin/dsh`；免安装包不会静默关闭沙箱，必须显式设置 `DSH_DISABLE_SANDBOX=1`。`abi-gate.mjs` 按 glibc 2.28 下限检查每个 ELF，单测验证注入的高版本符号会被拒绝。本地 SenseVoice 语音识别因其原生库要求 glibc 2.32 而被剔除，云端服务仍然可用。

Linux 上完整的 dsh 运行时树以 `resources/dsh` 形式位于 ASAR 之外，因为普通 Node 24 进程无法读取归档条目；macOS 与 Windows 仍将其放在 `app.asar/dsh`。因此 Linux 不从该树归档任何内容，也跳过 Office 的 ASAR 解包规则。需要两条额外资源映射，因为 electron-builder 会省略源目录根部的 `node_modules`。Electron 22 以 `require()` 加载应用入口且没有 ESM 加载器，因此 Linux 产物携带主进程 bundle 与诊断 Worker 的 CommonJS 副本，并在应用清单中声明 `"type": "commonjs"`；其主进程 bundle 内联 ESM 的工作区依赖。

`Package Desktop · Linux · x64 (Electron 22)` workflow 在 `ubuntu-24.04` 上运行，在 `manylinux_2_28_x86_64` 容器内重编原生模块，并把两个产物、`SHA256SUMS`、`abi-report.json` 与诊断日志作为 Actions Artifacts 保留 14 天。它不发布 release tag、COS 对象或更新 feed。版本解析复用 `desktop-ci-version.mjs`，不引入新版本体系或上传命令。

## 考虑过的替代方案

**把整个仓库降级到 Electron 22。** 这样可以去掉兼容层，但需要重写桌面壳、降低 JavaScript 语法级别、重编所有原生 addon，并回归已签名的 macOS 与 Windows 版本。用户只在 Linux 上接受 EOL 风险，未接受在已发布平台上承担该风险。

**保留 Web 版发行包。** 它运行在系统浏览器中，没有原生窗口、托盘或 `dsh://` 协议。用户判定它不是真正的桌面应用，要求改为 Electron 构建。其提案 Agent Note 与其余文件一起删除，而不是保留为 rejected 记录。

**对 Linux 使用 electron-builder 原生 deb target。** 这会留下两个 deb 产出方，control 文件与安装后脚本可能不一致。独立 `dpkg-deb --build` 脚本已由 Web 版验证过，能从同一棵树产出两个产物，因此 electron-builder 只产出 `linux-unpacked/`。

**维护 Linux 专用桌面壳分支。** 两条源码线可以避免兼容代码，但维护成本翻倍且容易漂移。用一份源码加显式适配层，更容易与 macOS、Windows 保持一致。

## 验收标准

`package:desktop:linux:x64:check` 校验配置与工具链；`package:desktop:linux:x64:dir` 产出 `linux-unpacked/`；独立脚本产出两个产物、`SHA256SUMS` 与 `abi-report.json`。`abi-gate.spec.ts` 拒绝注入的 `GLIBC_2.32` 符号。免安装包内的启动脚本具备可执行位，`dpkg-deb -I` 报告 amd64 元数据。单测、类型检查与文档门禁通过；macOS 与 Windows 的打包表单及签名路径不变。

## 风险

Electron 22 已于 2023 年 10 月结束支持，其安全与维护风险只在此 Linux 目标上被接受。Chromium 108 缺少运行时 API，需要 Linux 专用 polyfill 覆盖，症状是白屏。原生 addon 必须按 glibc 2.28 重编并由 ABI 门禁校验。UOS 内核可能关闭非特权用户命名空间，需要依赖 deb 的 setuid 沙箱或免安装包的显式关闭开关。这些产物未签名、手工分发、手工升级，不得被误认为带自动更新的正式发行版。
