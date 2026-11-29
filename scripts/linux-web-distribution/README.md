# Linux Web distribution

English | [中文](README.zh.md)

Build a `linux-amd64.deb` installer and a portable `linux-x64` tarball for `dsh web`, without Electron.

## Commands

From the repository root, after `pnpm install --frozen-lockfile`:

```sh
pnpm run package:linux:web:check
pnpm run package:linux:web -- --version <version> --out <directory>
```

`--check` only validates the version and prints the destination; it does not run a build. The full command needs Docker, `dpkg-deb`, `tar`, `readelf` and `ldd` on the host, and pulls `quay.io/pypa/manylinux_2_28_x86_64` for the container stage.

## Stages

`build.mjs` runs twice: once on the host (`--stage host`, the default) and once inside the container (`--stage container`).

- Host: `build:official`, `preparePrimaryRuntime --target linux-x64`, then drives the container, archives with `dpkg-deb --build` and `tar -czf`, and writes `SHA256SUMS`.
- Container: `pnpm install --frozen-lockfile --force` (so lifecycle-built native modules match glibc 2.28), `pnpm deploy` of `dsh-python-runtime-closure`, ABI gate over every ELF, and a `dsh web --no-open --port 0` smoke against `/`.

The payload carries its own Node.js, pnpm and CPython under `primary-runtime/`, plus the deployed `node_modules/` tree. Launchers in `bin/` resolve their own symlinks, so `/usr/bin/dsh` may link to `/opt/deepseek-harness/bin/dsh`.

## ABI floor

Every ELF in the payload must stay at or below `GLIBC_2.28`, `GLIBCXX_3.4.25` and `CXXABI_1.3.11` (UOS 20 1070 / Debian 10 / GCC 8.3). `readelf --version-info` and `ldd -r` are hard failures; the inspected file list is written to `abi-report.json`.

## Resources

`resources/` holds the deb control template, `postinst` / `postrm`, desktop entries, portable launchers and `README.txt`. The deb `postinst` creates `/usr/bin/dsh` and `/usr/bin/dsh-web`; `postrm` removes only links pointing inside `/opt/deepseek-harness`. The portable `install-desktop-entry.sh` registers a menu entry for the current user without root.

The Web edition has no native window, no tray icon and no `dsh://` scheme registration. Local SenseVoice recognition is unavailable on glibc 2.28 systems; the cloud speech provider remains available. This distribution has no automatic updater and is not code-signed.
