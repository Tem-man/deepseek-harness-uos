# Linux Web 发行包

[English](README.md) | 中文

为 `dsh web` 构建 `linux-amd64.deb` 安装包与 `linux-x64` 免安装 tar.gz，不依赖 Electron。

## 命令

在仓库根目录执行 `pnpm install --frozen-lockfile` 后：

```sh
pnpm run package:linux:web:check
pnpm run package:linux:web -- --version <version> --out <directory>
```

`--check` 只校验版本并打印目标目录，不执行构建。完整命令需要宿主具备 Docker、`dpkg-deb`、`tar`、`readelf` 与 `ldd`，并会拉取 `quay.io/pypa/manylinux_2_28_x86_64` 用于容器阶段。

## 阶段

`build.mjs` 运行两次：宿主上一次（`--stage host`，默认值），容器内一次（`--stage container`）。

- 宿主：执行 `build:official` 与 `preparePrimaryRuntime --target linux-x64`，驱动容器，用 `dpkg-deb --build` 和 `tar -czf` 归档，并写出 `SHA256SUMS`。
- 容器：执行 `pnpm install --frozen-lockfile --force`（使生命周期编译的原生模块匹配 glibc 2.28）、`pnpm deploy` 部署 `dsh-python-runtime-closure`、对全部 ELF 执行 ABI 门禁，并对 `/` 冒烟 `dsh web --no-open --port 0`。

安装树在 `primary-runtime/` 下自带 Node.js、pnpm 与 CPython，并包含已部署的 `node_modules/` 树。`bin/` 下的启动脚本会解析自身符号链接，因此 `/usr/bin/dsh` 可以链接到 `/opt/deepseek-harness/bin/dsh`。

## ABI 下限

安装树内所有 ELF 必须不超过 `GLIBC_2.28`、`GLIBCXX_3.4.25` 与 `CXXABI_1.3.11`（UOS 20 1070 / Debian 10 / GCC 8.3）。`readelf --version-info` 与 `ldd -r` 是硬失败条件；被检查的文件清单写入 `abi-report.json`。

## 资源

`resources/` 保存 deb control 模板、`postinst` / `postrm`、桌面入口、免安装启动脚本与 `README.txt`。deb 的 `postinst` 建立 `/usr/bin/dsh` 与 `/usr/bin/dsh-web`；`postrm` 只删除指向 `/opt/deepseek-harness` 内部的链接。免安装包的 `install-desktop-entry.sh` 为当前用户注册菜单入口，不需要 root。

Web 版没有原生窗口、没有托盘图标，也不注册 `dsh://` 协议。本地 SenseVoice 识别在 glibc 2.28 系统上不可用，云端语音 Provider 仍可用。本发行包没有自动更新器，也未做代码签名。
