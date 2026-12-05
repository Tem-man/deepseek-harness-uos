# Linux 桌面发行包

[English](README.md) | 中文

为 Electron 22 桌面端应用构建 `linux-amd64.deb` 安装包与 `linux-x64` 免安装 tar.gz，不依赖 Web 版或系统浏览器。

## 命令

```sh
pnpm run package:desktop:linux:x64:check -- --build-version <version>
pnpm run package:desktop:linux:x64:dir -- --build-version <version>
pnpm run package:linux:desktop -- --version <version> --deb --out dist/linux-desktop/out
pnpm run package:linux:desktop:check
```

## 产物

`deepseek-harness-<version>-linux-amd64.deb` 安装到 `/opt/DeepSeek Harness/`，创建 `/usr/bin/dsh` 与 hicolor 桌面条目，并把 `chrome-sandbox` 设为 4755。`deepseek-harness-<version>-linux-x64-portable.tar.gz` 可解压到任意目录并用 `./run.sh` 启动，不需要 root。两者都来自 electron-builder `--dir` 产出的同一棵 `linux-unpacked/` 树。`SHA256SUMS` 与 `abi-report.json` 随包提供。

## 阶段

`Package Desktop · Linux · x64 (Electron 22)` workflow 解析版本、校验工具链、预下载 Electron 22.3.27、在 `manylinux_2_28_x86_64` 容器内重编原生模块、产出 `linux-unpacked/`，再归档两个产物。打包脚本暂存安装树、运行 ABI 门禁、写出 `abi-report.json`、用 `dpkg-deb --build` 构建 deb、用 `tar -czf` 归档免安装包、断言文件名与可执行位并写出 `SHA256SUMS`。

## ABI 下限

用 `readelf --version-info` 逐一检查包内 ELF 是否越过 `GLIBC_2.28`、`GLIBCXX_3.4.25` 与 `CXXABI_1.3.11`，用 `readelf --file-header` 确认为 x86-64，并用 `ldd -r` 检查未解析符号。结果记入 `abi-report.json`；`--strict-abi` 会将其视为致命错误。`abi-gate.spec.ts` 验证注入的高版本符号会被拒绝。

## 能力限制

Electron 22（Chromium 108、Node 16）已于 2023 年 10 月结束支持，仅用于此 Linux 目标。Host 与 CLI 运行在随包独立 Node 24 运行时上。没有自动更新、代码签名、`dsh://` 协议注册与系统托盘图标。本地 SenseVoice 语音识别因其原生库要求 glibc 2.32 而被剔除，云端语音服务仍然可用。免安装包无法为 `chrome-sandbox` 设置 setuid；当内核关闭非特权用户命名空间时须显式设置 `DSH_DISABLE_SANDBOX=1`。

## 资源

`resources/` 包含 `control.in`、`postinst`、`postrm`、`run.sh`、`dsh`、`install-desktop-entry.sh`、桌面条目模板与 `README.txt`。`abi-gate.mjs` 负责 ELF 扫描，`build.mjs` 负责暂存、归档与校验。
