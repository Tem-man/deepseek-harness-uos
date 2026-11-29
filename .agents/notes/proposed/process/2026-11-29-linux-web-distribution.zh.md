# Agent Note: 面向 UOS 20 的 Linux Web 发行包

Status: proposed

[English](2026-11-29-linux-web-distribution.md) | 中文

## 问题

统信 UOS Desktop 20 Professional 1070 基于 Debian 10（glibc 2.28、GLIBCXX_3.4.25、CXXABI_1.3.11、GCC 8.3、内核 4.19），用户需要由 GitHub Actions 构建一个 `linux-amd64.deb` 与一个免安装包。仓库固定 Electron 44.11.5，用户实测该版本在这台机器上不受支持，支持最好的是 Electron 22。

## 提案

改为分发 `dsh web` profile，而不是 Electron 壳。Desktop 本就通过共享 Web 应用运行；`dsh web` 是已登记的产品 profile，由单个 Node 进程提供 Web UI 并打开系统浏览器。发行包通过 `preparePrimaryRuntime(linux-x64)` 自带 Node.js 24、pnpm 与 CPython，用 `pnpm deploy` 部署离线依赖闭包，再用 `dpkg-deb --build` 与 `tar -czf` 归档。本期只产出 Actions Artifacts，不接入 COS 发布、自动更新与代码签名。

## 发行细节

宿主阶段构建产物并驱动 `manylinux_2_28_x86_64` 容器；容器阶段重装原生模块、部署安装树、执行 ELF ABI 门禁，并冒烟 `dsh web --no-open --port 0`。所有 ELF 必须不超过 `GLIBC_2.28`、`GLIBCXX_3.4.25` 与 `CXXABI_1.3.11`。deb 在 `postinst` 建立 `/usr/bin/dsh` 与 `/usr/bin/dsh-web`，在 `postrm` 只清理自己的符号链接。

## 考虑过的替代方案

**把仓库降级到 Electron 22。** Electron 22 是 Node 16.17.1 / Chromium 108，已于 2023 年 10 月结束支持。桌面壳使用 `WebContentsView`（Electron 30+）、`webUtils.getPathForFile`（Electron 32+）与 `Promise.withResolvers()`（Node 22+），且 `apps/desktop/cli/dsh` 通过 `ELECTRON_RUN_AS_NODE` 让 Electron 内嵌 Node 执行 Node 24 的 Host。降级需要重写桌面壳、降低 JavaScript 语法级别、重编原生 addon 并回归已发布的 macOS 与 Windows 版本。

**用私有 sysroot 运行 Electron 44。** 通过 `LD_LIBRARY_PATH` 随包携带更新的 GTK、NSS 与 GBM 库会增加体积与安全义务，且没有证据表明用户遇到的失败只是缺少某个库。用户未提供失败诊断输出。

**保留 Electron 方案并照常构建。** 实测的不兼容只会在完整 CI 构建的运行时冒烟阶段才暴露。用户要求跳过最小包探测并构建完整流水线，但没有要求忽略实测结论。

## 验收标准

- 一次手动 `workflow_dispatch` 产出 `deepseek-harness-<version>-linux-amd64.deb`、`deepseek-harness-<version>-linux-x64-portable.tar.gz` 与 `SHA256SUMS` 三个 Actions Artifacts。
- ABI 门禁能拒绝带 `GLIBC_2.29`、`GLIBCXX_3.4.26` 或 `CXXABI_1.3.12` 的 ELF；容器内冒烟能启动 `dsh web` 并取回 HTML 根页面。
- 在 UOS 20 1070 上 deb 可安装、可从应用菜单启动、卸载后不留 `/usr/bin/dsh` 或 `/usr/bin/dsh-web`；免安装包可在含空格与中文的路径下运行。
- 发行包明确声明没有原生窗口、托盘、`dsh://` 协议、自动更新，也没有本地 SenseVoice 识别。

## 风险

重编后的原生模块仍可能需要高于 glibc 2.28 的符号；ABI 门禁是最终判据，可能强制排除某个依赖或触发新的决策。`pnpm deploy` 产出的树较大，免安装包可能超过 500 MB。UOS 安全设置可能拦截未签名包。Web 版依赖 `xdg-utils` 与图形浏览器；两者缺失时只打印 URL，启动继续。
