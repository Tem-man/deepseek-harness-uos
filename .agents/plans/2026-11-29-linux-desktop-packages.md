# Linux x86_64 发行包计划（deb + 免安装包，Web 版运行时）

> 状态：方向已重定，待实施。本文是实施计划，不是 Agent Note，也不是 `docs/` 下的对外文档；实施时把稳定决策沉淀为 `proposed/process/` Agent Note 三件套，并更新 `apps/desktop/packaging/README*.md`、`apps/desktop/publishing/README*.md` 与新增的发行包文档双语对。
> 创建日期：2026-11-29　适用范围：`scripts/`、`apps/cli`、`.github/workflows`、`apps/web`。

## 0. 摘要与方向变更

**目标**：由 GitHub Actions 在 Linux x86_64 上产出两个产物：`deepseek-harness-<version>-linux-amd64.deb` 与 `deepseek-harness-<version>-linux-x64-portable.tar.gz`，面向统信 UOS 20 1070（x86_64）。

**方向变更（G0 = No-Go）**：用户实测 UOS 20 1070 上 **Electron 44 不受支持，Electron 22 支持最好**。这否定了原「Electron 桌面端 deb + 免安装包」方案的前提。把仓库降级到 Electron 22 不是配置改动：Electron 22 = Node 16.17.1 / Chromium 108（2023-10 EOL），而 `apps/desktop/src/platform-view.ts:4`、`update-overlay.ts:2` 使用 `WebContentsView`（Electron 30+），`preload-app.ts:6` 使用 `webUtils.getPathForFile`（Electron 32+），`file-drag.ts:55` / `policy-test-auth.ts:71` / `web-document.ts:10` 使用 `Promise.withResolvers()`（Node 22+），且 `apps/desktop/cli/dsh` 用 `ELECTRON_RUN_AS_NODE=1` 让 Electron 内嵌 Node 执行 Node 24 的 dsh Host。降级等于重写桌面壳、降级 JS 语法、重编原生 addon 并回归 macOS/Windows 已发布版本。

**已定路线（用户拍板）**：**去掉 Electron 壳，用 `dsh web` 共享 Web 应用 + 系统浏览器**。仓库的 Desktop 本就是「Electron 壳 + 共享 Web 应用」（`.agents/notes/implemented/architecture/2026-09-10-desktop-web-wrapper.md`），`dsh web` 是已登记的产品 profile，一个 Node 进程内含 `node:http` 服务并按需调用 `xdg-open` 打开默认浏览器。因此：

- 不再改动 Electron 打包链路：`apps/desktop/scripts/package-target.ts`、`desktop-build-paths.mjs`、`electron-builder-config.mjs`、`desktop-package-environment.mjs`、`runtime-file-policy.ts`、`smoke-packaged-runtime.ts`、`prepare-cli.ts` 等**全部不动**。
- 不再需要 electron-builder、fpm、签名、公证、ASAR、`chrome-sandbox` setuid、GTK/NSS/GBM 系统库。
- 用 `dpkg-deb --build` 手写 control 生成 deb；用 `tar -czf` 生成免安装包。两者都只是归档，不引入构建期工具链依赖。
- 仍然只做构建与 Actions 归档，不接入 COS / 官网 / 自动更新 / 代码签名。

## 1. 目标与产物

### 1.1 产物定义

| 产物 | 文件名 | 内容 | 使用方式 |
|---|---|---|---|
| deb 安装包 | `deepseek-harness-<version>-linux-amd64.deb` | `/opt/deepseek-harness/` 下的自包含运行时（Node 24 + pnpm + CPython + 离线 dsh 安装树 + Web 前端 dist）、`/usr/bin/dsh` 与 `/usr/bin/dsh-web`、`.desktop`、hicolor 图标 | `sudo dpkg -i`；应用菜单点击图标启动 Host 并打开浏览器；终端用 `dsh web` |
| 免安装包 | `deepseek-harness-<version>-linux-x64-portable.tar.gz` | 同一棵运行时树 + `run.sh` / `dsh` 启动脚本 + 可选 `install-desktop-entry.sh` + `README.txt` | 解压到任意用户目录，执行 `./run.sh`；不需要 root、不需要安装 |
| 校验与诊断 | `SHA256SUMS`、`linux-package-logs-<run_id>-<attempt>` | 两个产物的 SHA-256、构建日志、ABI 报告、`dpkg-deb` 元数据 | 随 Actions Artifacts 留存 14 天 |

`<version>` 沿用根 `package.json` 的产品版本（当前 `0.2.3-alpha.3`），不新增版本体系。文件名由打包脚本显式固定并在 CI 中断言，不依赖任何构建工具的命名宏。

### 1.2 目标系统（用户真机实测）

| 项 | 实测值 |
|---|---|
| 系统 | 统信 UOS Desktop 20 Professional 1070（x86_64），`ID=uos` / `VERSION_ID=20` / `VERSION_CODENAME=eagle` |
| 底座 | Debian 10 系，glibc **2.28** |
| C++ ABI 上限 | `GLIBCXX_3.4.25` / `CXXABI_1.3.11` |
| 编译器 | `gcc (Uos 8.3.0.13-deepin1) 8.3.0` |
| 内核 | 4.19，DDE |

UOS 20 全系（1050 / 1060 / 1070）同为 Debian 10 底座 / glibc 2.28，`eagle` 不能区分小版本。低基线产物可向上兼容 Debian 11/12 与 Ubuntu 20.04+。CPU 架构只做 `x86_64`（amd64）。

### 1.3 非目标

- Electron 桌面壳、原生窗口、系统托盘、`chrome-sandbox`、GTK/NSS/Wayland 兼容处理。
- 自动更新 feed、COS / 官网发布、release tag、审批 Environment、代码签名。
- AppImage / snap / flatpak / rpm / 应用商店（AppImage 在 UOS 常缺 libfuse2，需 `--appimage-extract-and-run`，与「解压即用」冲突）。
- ARM64 / LoongArch / MIPS。
- 模型联网 e2e（需 `DEEPSEEK_API_KEY`）；本期只验证离线启动与本地 HTTP。

## 2. 现状与可复用资产

### 2.1 `dsh web` 启动链路（无需改动）

- `apps/cli/src/args.ts:216-219`：`dsh web` ≡ `dsh --profile web`；`apps/cli/src/bin.ts:26-76` → `profile-boot.ts:281-364` `runProfile()`。
- `packages/util/official-bundles/src/bundles.ts:10-26`：`web` profile = `@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-web-app`。
- `packages/bundle/web-app/cordis.patch.yml:196-220`：`webserver`（`127.0.0.1:3080`）+ `web-runtime`（`openBrowser`、`printUrl`）。
- `packages/host/webserver/src/index.ts:747`：单进程内 `node:http` 监听，文件头 `:5-7` 明确「never prints the URL」，即非 Electron 专用。
- `packages/bundle/web-app/src/index.ts:212-250`：打印 URL 并用 `open@11` → `xdg-open` 打开浏览器，**失败只警告、不致命**。
- `packages/bundle/web-app/src/startup.ts:59-82`：`--no-open` / `--host` / `--port` / `--public-url` / `--trusted-host` / `--tls-*`。`--port 0` 让 OS 选端口。
- `packages/bundle/web-app/src/index.ts:123-131`：Web 前端从磁盘读 `@deepseek-ai/dsh-web-frontend/package.json` → `dist/index.html`；`apps/web/dist/` 必须随包携带，缺 dist 时服务仍能启动但页面 404。
- `docs/architecture.md:41-47` 与 `scripts/verify-application-entrypoints.ts`：Node 应用必须通过具名 dsh profile 启动，新增启动脚本必须 `exec ... lib/bin.js web ...`，不得自建 Cordis 树。

### 2.2 可直接复用的机制

| 资产 | 路径 | 用途 |
|---|---|---|
| `preparePrimaryRuntime({target:'linux-x64', output, cache, version})` | `scripts/primary-runtime/prepare.ts:199-249`，`lock.json:78-101` 已有 `linux-x64` | 产出独立 Node 24.22.3 + pnpm 11 + CPython 3.12.14 + manylinux_2_28 wheels；`copyPrimaryRuntime()` 保留相对符号链接，适合归档。CI `ci.yml:819` 已在用 |
| `smokePrimaryRuntime()` | `scripts/primary-runtime/prepare.ts:256-280` | 校验 Python 别名、numpy/pandas、pip check、Node 版本、pnpm |
| `build:official` / `build:artifacts` / `build:web` | 根 `package.json:26,23,30`；`scripts/build.ts:102` | 产出各包 `lib/` 与 `apps/web/dist/`；official profile 注入产品标题 |
| `release:pack --family dsh` / `--family vendor` 或 `pack-local-packages.ts:13-26` | `scripts/release/pack.ts:94-102` | 产出离线 npm tarball 集合 |
| 离线 tarball → 独立安装树 | `apps/cli/tests/profiles/packed-installation.ts:79-189`（`createPackedInstallation()`），`apps/desktop/src/core-package-set.ts:109-116` | `file:` 依赖 + `pnpm-workspace.yaml` overrides + `pnpm install --prefer-offline --no-frozen-lockfile` 的算法 |
| 安装树完整性清单 | `apps/desktop/src/runtime-tree.ts:124-147, 213-237` | 纯 TS，逐文件 sha256 / 可执行位清单与校验（去掉 desktop-host 断言即可） |
| GLIBC 上限门禁范式 | `scripts/ssh-helper/native.ts:42-73`、`scripts/prepare-linux-node-pty.sh` | `readelf --version-info` 扫 `GLIBC_*` ≤ 2.28；`manylinux_2_28_x86_64` 容器内重编 node-pty |
| Web 启动冒烟范式 | `apps/cli/tests/web-browser-open.expected.e2e.ts:40-72`、`apps/cli/tests/profiles/web/tests/default-web-process.ts:60-84,152-158` | 起进程 → 抓 `dsh web: http://...` → fetch `/` 断言 `<html` → 关停 |
| `dsh web --no-open --port 0` | 上述测试 + `Makefile:16-17,25-26` | 无终端后台启动，不需要 TTY |

### 2.3 必须新写

1. **非 Electron 的 linux-x64 安装树组装器**：把根集合从 `@deepseek-ai/dsh` + `@deepseek-ai/dsh-desktop-host` 改成只 `@deepseek-ai/dsh`（+ vendor / landlock tarball），用 `primary-runtime/dependencies/node/bin/node` 而不是 Electron 可执行文件，去掉 `ELECTRON_RUN_AS_NODE` / ASAR / 签名 / LibreOffice。
2. **deb 打包**：`control` / `postinst`（建 `/usr/bin/dsh`、`/usr/bin/dsh-web`）/ `postrm`（清理）、`.desktop`、hicolor 图标、`Depends`（Debian 10 旧包名 + `|` t64 备选）。全仓 `*.desktop` 为 0，无 deb control / postinst。本版本**不注册 `dsh://` 协议**：`.desktop` 只启动 Web 服务，不处理 URL 位置参数。
3. **免安装 tar.gz 打包 + 启动脚本**：`run.sh` / `dsh`（`exec <tree>/node <tree>/node_modules/@deepseek-ai/dsh/lib/bin.js web "$@"`）、`README.txt`、可执行位、`SHA256SUMS`。
4. **一体化 ABI 门禁**：扫安装树全部 ELF 的 `GLIBC_* ≤ 2.28`、`GLIBCXX_* ≤ 3.4.25`、`CXXABI_* ≤ 1.3.11`，并 `ldd -r` 检查未解析符号。现有 `ssh-helper/native.ts` 只覆盖单个归档且只查 GLIBC。
5. **GitHub Actions workflow** 与 CI 版本/配置适配器。

## 3. 技术设计

### 3.1 运行时树布局

```
<root>/                                  # deb: /opt/deepseek-harness/；portable: 解压目录
├── node_modules/                         # 离线 tarball 集合 pnpm install 的产物
│   └── @deepseek-ai/dsh/lib/bin.js       # 产品 CLI 入口
├── primary-runtime/                      # preparePrimaryRuntime(linux-x64) 的产物
│   ├── runtime.json
│   └── dependencies/
│       ├── node/bin/node                 # Node 24.22.3（glibc 2.28 下限）
│       ├── pnpm/bin/pnpm.mjs
│       └── python/bin/python3            # CPython 3.12.14 + wheels
├── bin/
│   ├── node -> ../primary-runtime/dependencies/node/bin/node
│   ├── dsh                               # CLI launcher
│   └── dsh-web                           # Web launcher（默认打开浏览器）
├── share/applications/dsh-web.desktop
├── share/icons/hicolor/<size>/apps/deepseek-harness.png
└── README.txt / SHA256SUMS（portable）
```

启动脚本（遵循 `verify-application-entrypoints.ts` 的 profile 规则）：

```sh
#!/bin/sh
set -e
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
exec "$here/../primary-runtime/dependencies/node/bin/node" \
  "$here/../node_modules/@deepseek-ai/dsh/lib/bin.js" web "$@"
```

`dsh` launcher 把 `web` 换成 `"$@"` 直传（`dsh --version`、`dsh plugin` 等）；`dsh-web` 固定 `web`，并把剩余参数透传。`.desktop` 的 `Exec` 指向 `dsh-web`；免安装包 `run.sh` 等价于 `dsh-web`。两者都不需要 TTY，可作为后台服务运行。

**浏览器依赖**：`open@11` → `xdg-open`（`xdg-utils`），需要 `DISPLAY` / `WAYLAND_DISPLAY` 与默认浏览器；失败只警告并打印 URL，不致命。deb 的 `Depends` 声明 `xdg-utils`，`Recommends` 声明一个图形浏览器。目录选择器在无 `zenity` / `kdialog` 时自动降级为纯 Web picker（`packages/host/directory-picker-auto/src/probe.ts:12-13`），不阻塞。

### 3.2 构建与容器

按 Q5，job 运行在 hosted `ubuntu-24.04`，**构建/安装/ABI/冒烟在 `quay.io/pypa/manylinux_2_28_x86_64` 容器内，归档在宿主上做**。理由：deb 与 tar.gz 只是文件归档，不需要在低 glibc 环境里生成；宿主自带 `dpkg-deb` / `ar` / `tar` / `xz`，避免 RPM 系容器里装 `dpkg` / `fpm`。

```
宿主 ubuntu-24.04：
  1. pnpm install --frozen-lockfile           # 仅用于跑构建脚本，发布树不复制此 node_modules
  2. build:official / build:web               # 产出 lib/ 与 apps/web/dist/
  3. release:pack（dsh + vendor + landlock）   # 产出离线 tarball 集合
  4. preparePrimaryRuntime(linux-x64)          # 产出独立 Node 24 + pnpm + CPython（下载，不执行目标代码）
  5. docker run -v "$PWD:/work" manylinux_2_28 ...：
       用刚下载的 Node 24 跑 pnpm install 离线 tarball 集合 → 独立安装树
       scripts/prepare-linux-node-pty.sh 在容器内重编 node-pty
       ABI 门禁（全树 ELF）
       dsh web --no-open --port 0 冒烟 + fetch /
  6. dpkg-deb --build → .deb
  7. tar -czf → portable .tar.gz
  8. 断言文件名、生成 SHA256SUMS、上传 artifacts
```

`preparePrimaryRuntime` 在宿主用宿主 Node 24 + tsx 运行，下载的 Node 24 Linux 二进制交给容器使用，容器内无需预装 Node。pnpm 从 `primary-runtime/dependencies/pnpm/bin/pnpm.mjs` 取得。若 `container:` / action 兼容性不成立（Q5 风险），改用显式 `docker run`（`build-exe-for-python-sdk.yml:246-254` 的做法），并把 `pnpm install` 一并放进容器。

### 3.3 ABI 检查（报告 + 冒烟为硬判据）

遍历最终安装树全部 ELF（Node、CPython、`*.node` / `*.so`、`landlock-run`、`rg`、`pty.node` 等），用 `readelf --version-info` 汇总 `GLIBC_* ≤ 2.28`、`GLIBCXX_* ≤ 3.4.25`、`CXXABI_* ≤ 1.3.11`、`readelf --file-header` 确认 `Advanced Micro Devices X86-64`，并 `ldd -r` 检查未解析符号。

**越界项记录到 `abi-report.json` 并随包分发，但不阻断构建**；容器内真实启动 `dsh web --no-open --port 0` 并 fetch `/` 的冒烟是最终判据。理由：部分可选原生模块带低基线 fallback，例如 `node-pty/lib/utils.js:19` 的加载顺序是 `build/Release` → `build/Debug` → `prebuilds/<platform>-<arch>` 且逐个 try/catch，宿主编译的高 glibc `pty.node` 加载失败时会自动回退到官方预编译版本，静态扫描把它判成失败是误报。Q10 已拍板接受「本地 SenseVoice 不可用、改用云端 ASR」这类能力降级；`README.txt` 与 `abi-report.json` 披露受限能力，Web 界面与云端功能仍可用。

注意 Web 版安装树以 `@deepseek-ai/dsh` 为闭包根，`voice-input-bundle` 属于 on-demand / optional bundle，可能根本不在树内——以扫描结果为准，不预先假设。

### 3.4 deb 打包

用 `dpkg-deb --build`（不用 electron-builder / fpm）：

```
<deb-root>/
├── DEBIAN/control          # Package/Version/Architecture: amd64/Maintainer/Description/
│                           # Depends: xdg-utils, libstdc++6, libc6 (>= 2.28),
│                           #          libasound2 | libasound2t64, ...
│                           # Section: utils, Priority: optional
├── DEBIAN/postinst         # 建 /usr/bin/dsh、/usr/bin/dsh-web；update-desktop-database；chmod
├── DEBIAN/postrm           # 清理符号链接与 desktop 缓存，不留悬挂链接
├── opt/deepseek-harness/   # §3.1 的树
└── usr/share/applications / usr/share/icons/hicolor
```

`Depends` 以 Debian 10 旧包名为基准，用 `|` 备选兼容更新系统的 `t64` 改名。`postinst` / `postrm` 必须 `set -e` 且幂等。P4 验收包含「卸载后 `/usr/bin/dsh` 与 `/usr/bin/dsh-web` 不存在」。

### 3.5 免安装包

`tar -czf` 打包 §3.1 的树，附加 `run.sh`（等价 `dsh-web`）、`dsh` launcher、`install-desktop-entry.sh`（无 root 写 `~/.local/share/applications`）、`deepseek-harness.desktop.in` 模板、`README.txt`（运行方式、浏览器依赖、`--no-open`、无自动更新、SHA-256 校验方式、本地语音识别降级说明）、`SHA256SUMS`。脚本须 `chmod 0755`，CI 校验 tar 成员可执行位；解压到含空格的中文路径也要能启动。

### 3.6 冒烟

容器内用 `dsh web --no-open --host 127.0.0.1 --port 0` 启动，抓取 stdout 的 `dsh web: http://...`，fetch `/` 断言返回 HTML，再 SIGTERM 关停；同时 `dsh --version`、`smokePrimaryRuntime()`、离线 tarball 安装树完整性清单校验。不做需要 `DEEPSEEK_API_KEY` 的模型联网 e2e。

## 4. Workflow 设计（`.github/workflows/linux-web-package.yml`）

```
name: Package Web · Linux · x64
on: push (branches: [master]) + workflow_dispatch
    (inputs: source_ref, preset, version_mode, build_version, portable)
permissions: contents: read
concurrency: { group: linux-web-package, cancel-in-progress: false }

jobs:
  package:            # runs-on: ubuntu-24.04
    steps:
      1. checkout@v7.0.1 (ref: inputs.source_ref, persist-credentials: false)
      2. 校验 source_ref（production 仅 master 或 dsh-v<version> tag，tag 须与根版本一致）
      3. pnpm/action-setup@v5.0.0 + setup-node@v7.0.0 (^24.22.3)
      4. pnpm install --frozen-lockfile
      5. prepare-linux-web-ci.mjs：解析 version_mode / build_version，写 Step Summary
      6. build:official / build:web；release:pack（dsh + vendor + landlock）
      7. preparePrimaryRuntime --target linux-x64 --output <staging>
      8. docker run manylinux_2_28：
           离线 tarball 集合 → 独立安装树；重编 node-pty；ABI 门禁；
           dsh web --no-open --port 0 冒烟
      9. dpkg-deb --build → deepseek-harness-<version>-linux-amd64.deb
     10. tar -czf → deepseek-harness-<version>-linux-x64-portable.tar.gz
     11. 断言两个文件名、SHA256SUMS、dpkg-deb -I/-c 元数据、tar 可执行位
     12. upload-artifact@v7.0.1 ×3（archive: false、retention-days: 14、
         if-no-files-found: error）；if: always() 上传构建诊断日志
```

新 workflow 是 **Web 发行包**，不是 Desktop 打包 workflow，因此**不纳入** `scripts/desktop-package-forms.spec.ts`（它只约束三个 Desktop 打包 workflow 的 7 个输入同序同默认值）；但保留 `permissions: contents: read`、固定 concurrency 组、14 天留存、`pnpm/action-setup@v5.0.0` + `setup-node@v7.0.0` 等 `.github/AGENTS.md` 惯例。版本解析复用平台无关的 `desktop-ci-version.mjs` 思路，新写一个 Linux Web 适配器。

## 5. 文件清单

### 5.1 必须新增

| 文件 | 内容 |
|---|---|
| `scripts/linux-web-distribution/build.ts`（新增） | 主入口：编排 §3.2 的 1–7 步，参数 `--version` / `--out` / `--check` |
| `scripts/linux-web-distribution/install-tree.ts`（新增） | 离线 tarball 集合 → 独立 `node_modules` 树（抄 `createPackedInstallation()` 算法，根集合改为 `@deepseek-ai/dsh`） |
| `scripts/linux-web-distribution/abi-gate.ts`（新增） | 全树 ELF 符号版本门禁 + `ldd -r`，含拒绝非法用例的自测 |
| `scripts/linux-web-distribution/deb.ts`（新增） | `DEBIAN/control` / `postinst` / `postrm` / `.desktop` / 图标 / `dpkg-deb --build` |
| `scripts/linux-web-distribution/portable.ts`（新增） | tar.gz 组装、启动脚本、桌面入口模板、`README.txt`、`SHA256SUMS` |
| `scripts/linux-web-distribution/smoke.ts`（新增） | `dsh web --no-open --port 0` 起停 + fetch `/` + `dsh --version` |
| `scripts/linux-web-distribution/resources/`（新增） | `control.in`、`postinst`、`postrm`、`dsh.desktop`、`run.sh`、`dsh`、`dsh-web`、`install-desktop-entry.sh`、`README.txt`、hicolor 图标（由 `apps/desktop/resources/icon.png` 生成） |
| `scripts/linux-web-distribution/prepare-linux-web-ci.mjs`（新增） | CI 版本/配置适配器，写 Step Summary |
| `.github/workflows/linux-web-package.yml`（新增） | 见 §4 |
| 根 `package.json` | 加 `package:linux:web`、`package:linux:web:check` |
| `scripts/linux-web-distribution/README.md`（新增） | 构建命令、产物、支持边界、降级说明 |

### 5.2 必须修改

| 文件 | 改动 |
|---|---|
| `apps/cli/package.json` 或 `scripts/release/verify-packed-install.ts` | 视需要让 `verify-packed-install` 扩展到 `dsh web --no-open --port 0`（可选，冒烟已在 `smoke.ts`） |
| `scripts/verify-application-entrypoints.ts:33-51` | 若新增的 `run.sh` / `dsh` / `dsh-web` 是 JS 可执行源，需加入 `EXECUTABLE_SOURCE_ALLOWLIST`；纯 `.sh` 资源脚本不在其扫描范围，实现时确认 |
| `apps/desktop/packaging/README.md` / `README.zh.md` | 删除「Linux is not a supported Desktop release target」；说明 Linux 走 Web 版发行包，不提供 Electron 桌面壳 |
| `apps/desktop/publishing/README.md` / `README.zh.md` | 说明 Linux 本期只归档、不进入发布通道 |
| `apps/desktop/README.md` / `README.zh.md` | 平台差异段落补 Web 版说明 |
| `.agents/notes/proposed/process/2026-11-29-linux-web-distribution.md` + `.zh.md` + `.i18n.yaml` | Q8：沉淀「Electron 44 No-Go → Web 版 + glibc 2.28 低基线 + 只归档不发布」决策；须满足 `Status: proposed` 与 proposed 骨架 |

### 5.3 明确不动

`apps/desktop/scripts/package-target.ts`、`desktop-build-paths.mjs`、`electron-builder-config.mjs`、`desktop-package-environment.mjs`、`desktop-toolchain-preflight.ts`、`prepare-runtime.ts`、`prepare-dsh.ts`、`smoke-packaged-runtime.ts`、`prepare-cli.ts`、`runtime-file-policy.ts`、`apps/desktop/src/**`、`packages/experimental/speech-to-text-sensevoice/**`、`apps/desktop-publisher/**`、`scripts/desktop-package-forms.spec.ts`、`patches/app-builder-lib@26.17.0.patch`。Q10 的降级不通过改实验包实现，而是由 ABI 门禁决定是否需要从安装树排除越界模块。

## 6. 分阶段实施与验收

| 阶段 | 内容 | 验收标准 |
|---|---|---|
| **P1 · 安装树** | 实现 `install-tree.ts` + `build.ts` 前半；在容器内产出可 `dsh --version` 的独立树 | 树内无逃逸符号链接；`dsh --version` 通过；`smokePrimaryRuntime()` 通过 |
| **P2 · 冒烟与门禁** | 实现 `smoke.ts` + `abi-gate.ts` | `dsh web --no-open --port 0` 启动并 fetch `/` 返回 HTML；全树 ELF 符号 ≤ `GLIBC_2.28` / `GLIBCXX_3.4.25` / `CXXABI_1.3.11`；**门禁在注入高版本符号时能失败** |
| **P3 · 两种产物** | 实现 `deb.ts` + `portable.ts` | `dpkg-deb -I/-c` 元数据正确（`Architecture: amd64`）、`postinst`/`postrm` 幂等；tar 成员可执行位正确；解压到含空格中文路径可启动；两个文件名符合 §1.1 |
| **P4 · CI 与文档** | 新增 workflow、适配器、文档与 Agent Note 三件套；按 `dsh-pre-push-checks` 跑聚焦检查 | 手动 dispatch 成功且三个 artifact 齐全；`typecheck` / `lint` / 单测 / `build:check` 通过；文档 gate（`verify-md-wrap`、`verify-md-links`、`verify-translation-pairing`、`test:docs` 或 `doc-sync`）通过 |
| **P5 · 真机** | 在用户 UOS 20 1070 上按 §6.1 验收 | 见下 |

### 6.1 真机冒烟清单

1. `sudo dpkg -i <deb>`，应用菜单出现图标并启动（Host 起、浏览器打开）；`dpkg -r` 干净卸载，`/usr/bin/dsh`、`/usr/bin/dsh-web`、`.desktop` 无残留。
2. `dsh --version`、`dsh web --no-open --host 127.0.0.1 --port 0` 打印 URL 并可 curl 到 HTML。
3. 首次启动（断网）不崩溃；`~/.dsh/profiles/web` 自动创建；本地 profile 可写。
4. 浏览器打开的是带 token 的认证 URL；中文输入法、高 DPI、DDE/X11 正常。
5. `xdg-open` 不可用或 SSH 启动时，打印 URL 且不致命；`--no-open` 可后台运行。
6. 安全中心「允许任意应用」开关在默认与放行两种状态下分别验证未签名 deb / 免安装包能否安装启动，所需操作写进发行说明。
7. 免安装包解压到含空格中文路径，`./run.sh` 与 `./dsh --version` 可用；`install-desktop-entry.sh` 无 root 写入 `~/.local/share/applications`。
8. 记录哪些能力在 glibc 2.28 上降级（本地语音识别等），与 `README.txt` 一致。

## 7. 风险登记

| 风险 | 影响 | 缓解 / 门禁 |
|---|---|---|
| 离线 tarball 集合里的预编译原生模块需要高于 2.28 的符号 | 应用启动即 `GLIBC_x.xx not found` | 容器内 `pnpm install` 重编 + `prepare-linux-node-pty.sh`；全树 ABI 门禁；越界模块按 Q10 排除或阻断 P3 |
| `preparePrimaryRuntime` 下载的 Node 24 / CPython / wheels 超出 2.28 | 运行时直接失败 | ABI 门禁覆盖 `primary-runtime/`；`lock.json` 已锁 `manylinux_2_28_x86_64` wheels |
| 容器内无 Node / pnpm 可用 | 安装树装不起来 | 宿主先 `preparePrimaryRuntime`，把下载的 Node 24 + pnpm 挂进容器使用；P1 验证 |
| `container:` 形态下 GitHub Actions 自带 action 在 glibc 2.28 容器里无法运行 | workflow 在 checkout 阶段即失败 | 优先用显式 `docker run` 只包构建步骤；P4 先跑一次最小 dispatch 验证 |
| 离线 tarball 安装依赖 registry 解析外部依赖 | 断网构建失败 | 复用 `createPackedInstallation()` 的 `externalVersions` overrides + `--prefer-offline`；CI 需网络，产物运行时不需要 |
| UOS 安全中心默认限制未签名应用安装 | deb / 免安装包被系统拦截 | §9 采集状态；P5 覆盖「允许任意应用」开关；发行说明写明无签名来源 |
| 浏览器 / `xdg-utils` 缺失 | 无法自动打开界面 | 失败只警告并打印 URL；`Depends: xdg-utils`；`--no-open` + 手动访问 URL 可用 |
| 目录选择器缺 `zenity` / `kdialog` | 目录选择不可用 | 自动降级为纯 Web picker（`directory-picker-auto`）；不阻塞 |
| 产物体积过大（Node + CPython + wheels + 全量 dsh 树 + Web dist） | artifact 超限、下载慢 | Q3 已定全内建；P3 记录体积，超过 500 MB 单独评审（须重新权衡离线能力，不自动改为懒下载） |
| 无签名、无自动更新、无官网入口 | 用户误以为是正式发行版 | 产物名与 `README.txt`、Actions 描述、文档标注「手动分发 / 手工升级」；SHA-256 随包提供 |

## 8. 决策记录

| # | 问题 | 决定 |
|---|---|---|
| Q1 | 目标机与基线 | **UOS Desktop 20 Professional 1070，glibc 2.28（实测），Debian 10 底座**；`GLIBCXX_3.4.25` / `CXXABI_1.3.11` / GCC 8.3.0 已实测 |
| Q2 | 免安装包形态 | **仅 `tar.gz` 目录包**，不做 AppImage |
| Q3 | CPython / runtime 载荷 | **全内建**，P3 记录体积，超 500 MB 单独评审 |
| Q4 | COS / 官网 / 自动更新 | **本期不接** COS 渠道与自动更新；产物除 Actions Artifacts 外，同时上传到 GitHub Release 固定标签 `linux-web-latest`，提供无需翻 Actions 的固定下载入口 |
| Q5 | runner | **hosted `ubuntu-24.04` + 容器内构建**；归档在宿主；`container:` 不可用时改显式 `docker run` |
| Q6 | deb 内 `/usr/bin/dsh` | **是**，`postinst` 建 `dsh` 与 `dsh-web`，`postrm` 清理 |
| Q7 | 产物命名 | **固定 `…-linux-amd64.deb` 与 `…-linux-x64-portable.tar.gz`**，CI 断言 |
| Q8 | 文档落位 | 保留本计划于 `.agents/plans/`；实施时另写 `proposed/process/` **Agent Note 三件套**（英文 + `.zh.md` + `.i18n.yaml`）并更新双语 README |
| Q9 | 触发方式 | **`master` push 自动触发 + `workflow_dispatch`**。仓库默认分支是 `main` 且与 `master` 无共同祖先，新 workflow 无法在默认分支注册，纯手动 dispatch 不可用；加 push 触发后推送即开始完整构建，不需要 token 或 UI 点击 |
| Q10 | 本地 SenseVoice 降级 | **用户已接受**；Web 版由 ABI 门禁决定是否需从安装树排除越界模块，不通过改实验包实现 |
| **Q11（新）** | Electron 44 No-Go 后的产品形态 | **去掉 Electron 壳，改做 `dsh web` + 系统浏览器的 Web 版发行包**（用户拍板）；不降级 Electron 到 22，不做私有 sysroot |
| **Q12（新）** | 是否先做最小包验证 | **用户明确跳过**，直接以完整 CI 构建作为验证手段；CI 首次运行即承担 ABI 与启动冒烟 |

## 9. 真机诊断（已确认 / 可复核）

**已实测确认**：`ldd --version = 2.28`、`GLIBCXX_3.4.25`、`CXXABI_1.3.11`、`gcc (Uos 8.3.0.13-deepin1) 8.3.0`、`MinorVersion=1070`（`cat /etc/os-version` 完整输出截图未截到，非阻塞）。

仍需采集（非阻塞）：`uname -m`（须 `x86_64`）、`XDG_SESSION_TYPE`、默认浏览器与 `xdg-open` 是否可用、缺失的运行库，以及**安全中心「允许任意应用」开关当前状态**。

## 10. 参考

- `dsh web` 链路：`apps/cli/src/args.ts:216-219`、`profile-boot.ts:281-364`、`packages/bundle/web-app/cordis.patch.yml:196-220`、`packages/host/webserver/src/index.ts:747`、`packages/bundle/web-app/src/startup.ts:59-82`。
- 自包含 runtime：`scripts/primary-runtime/prepare.ts:199-249`、`lock.json:78-101`、`scripts/primary-runtime/README`（若有）、`.github/workflows/ci.yml:819`。
- 离线安装树：`apps/cli/tests/profiles/packed-installation.ts:79-189`、`apps/desktop/src/core-package-set.ts:109-116`、`apps/desktop/src/runtime-tree.ts:124-147`。
- glibc 2.28 惯例：`scripts/prepare-linux-node-pty.sh`、`scripts/ssh-helper/native.ts:42-73`、`.github/workflows/build-exe-for-python-sdk.yml:226-262`、`.gitlab-ci.yml:50-60`。
- 平台与文档规则：`.github/AGENTS.md`、`docs/AGENTS.md`、`docs/architecture.md:41-47`、`.agents/notes/README.md`、`scripts/verify-application-entrypoints.ts`。
- 外部事实（仅作线索）：UOS 20 全系为 Debian 10 底座 / glibc 2.28 / GCC 8.3；Electron 22 = Node 16.17.1 / Chromium 108，2023-10 EOL。
