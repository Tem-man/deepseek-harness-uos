# Linux desktop distribution

English | [中文](README.zh.md)

Build a `linux-amd64.deb` installer and a portable `linux-x64` tarball for the Electron 22 Desktop application, without a Web edition or a system browser.

## Commands

```sh
pnpm run package:desktop:linux:x64:check -- --build-version <version>
pnpm run package:desktop:linux:x64:dir -- --build-version <version>
pnpm run package:linux:desktop -- --version <version> --deb --out dist/linux-desktop/out
pnpm run package:linux:desktop:check
```

## Artifacts

`deepseek-harness-<version>-linux-amd64.deb` installs into `/opt/DeepSeek Harness/`, creates `/usr/bin/dsh` and a hicolor desktop entry, and sets `chrome-sandbox` to mode 4755. `deepseek-harness-<version>-linux-x64-portable.tar.gz` extracts to any directory and starts with `./run.sh`; it never needs root. Both come from the same `linux-unpacked/` tree produced by electron-builder `--dir`. `SHA256SUMS` and `abi-report.json` accompany them.

## Stages

The `Package Desktop · Linux · x64 (Electron 22)` workflow resolves the version, validates the toolchain, prefetches Electron 22.3.27, rebuilds native modules in a `manylinux_2_28_x86_64` container, produces `linux-unpacked/`, then archives both products. The packaging script stages the tree, runs the ABI gate, writes `abi-report.json`, builds the deb with `dpkg-deb --build`, archives the portable tree with `tar -czf`, asserts names and executable bits and writes `SHA256SUMS`.

## ABI floor

Every ELF in the payload is checked with `readelf --version-info` against `GLIBC_2.28`, `GLIBCXX_3.4.25` and `CXXABI_1.3.11`, confirmed as x86-64 by `readelf --file-header`, and checked for unresolved symbols with `ldd -r`. Findings are reported in `abi-report.json`; `--strict-abi` makes them fatal. `abi-gate.spec.ts` verifies that an injected higher symbol version is rejected.

## Capability limits

Electron 22 (Chromium 108, Node 16) reached end of life in October 2023 and is used only for this Linux target. The Host and CLI run on the bundled independent Node 24 runtime. There is no automatic updater, no code signature, no `dsh://` registration and no system tray icon. Local SenseVoice speech recognition is excluded because its native library requires glibc 2.32; the cloud speech provider remains available. Portable archives cannot setuid `chrome-sandbox`; set `DSH_DISABLE_SANDBOX=1` explicitly when the kernel disables unprivileged user namespaces.

## Resources

`resources/` holds `control.in`, `postinst`, `postrm`, `run.sh`, `dsh`, `install-desktop-entry.sh`, the desktop templates and `README.txt`. `abi-gate.mjs` owns the ELF scan; `build.mjs` owns staging, archiving and verification.
