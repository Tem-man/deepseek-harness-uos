# Agent Note: Linux Web distribution for UOS 20

Status: proposed

English | [中文](2026-11-29-linux-web-distribution.zh.md)

## Problem

UOS Desktop 20 Professional 1070 is Debian 10 based (glibc 2.28, GLIBCXX_3.4.25, CXXABI_1.3.11, GCC 8.3, kernel 4.19), and the user needs a `linux-amd64.deb` plus a no-install archive built through GitHub Actions. The repository pins Electron 44.11.5, which the user measured as unsupported on that machine; Electron 22 is the version that works best there.

## Proposal

Ship the `dsh web` profile instead of the Electron shell. The Desktop application already runs through the shared Web application; `dsh web` is a registered product profile that serves the Web UI from one Node process and opens the system browser. The distribution carries its own Node.js 24, pnpm and CPython via `preparePrimaryRuntime(linux-x64)`, deploys the offline dependency closure with `pnpm deploy`, and archives it with `dpkg-deb --build` and `tar -czf`. Only Actions artifacts are produced; COS publication, automatic updates and code signing stay out of scope.

## Distribution details

The host stage builds artifacts and drives a `manylinux_2_28_x86_64` container; the container stage reinstalls native modules, deploys the tree, enforces the ELF ABI floor and smokes `dsh web --no-open --port 0`. Every ELF must stay at or below `GLIBC_2.28`, `GLIBCXX_3.4.25` and `CXXABI_1.3.11`. The deb creates `/usr/bin/dsh` and `/usr/bin/dsh-web` in `postinst` and removes only its own links in `postrm`.

## Alternatives considered

**Downgrade the repository to Electron 22.** Electron 22 is Node 16.17.1 / Chromium 108 and reached end of life in October 2023. The desktop shell uses `WebContentsView` (Electron 30+), `webUtils.getPathForFile` (Electron 32+) and `Promise.withResolvers()` (Node 22+), and `apps/desktop/cli/dsh` runs the Node 24 Host through `ELECTRON_RUN_AS_NODE`. Downgrading rewrites the shell, lowers the JavaScript syntax level, rebuilds native addons and regresses published macOS and Windows builds.

**Run Electron 44 with a private sysroot.** Bundling newer GTK, NSS and GBM libraries behind `LD_LIBRARY_PATH` adds size and security obligations without evidence that the user's failure is only a missing library. The user provided no diagnostic output for the failure.

**Keep the Electron plan and build anyway.** The measured incompatibility would surface only at the runtime smoke, after a full CI build. The user asked to skip a minimum-package probe and build the full pipeline, but not to ignore the measurement.

## Acceptance criteria

- A manual `workflow_dispatch` produces `deepseek-harness-<version>-linux-amd64.deb`, `deepseek-harness-<version>-linux-x64-portable.tar.gz` and `SHA256SUMS` as Actions artifacts.
- The ABI gate rejects an ELF carrying `GLIBC_2.29`, `GLIBCXX_3.4.26` or `CXXABI_1.3.12`, and the container smoke starts `dsh web` and fetches an HTML root.
- On UOS 20 1070 the deb installs, launches from the application menu, uninstalls without leaving `/usr/bin/dsh` or `/usr/bin/dsh-web`, and the portable archive runs from a path containing spaces and Chinese characters.
- The distribution states that it has no native window, no tray, no `dsh://` scheme, no automatic updater and no local SenseVoice recognition.

## Risks

Rebuilt native modules may still require newer symbols than glibc 2.28; the ABI gate is the final authority and may force a dependency exclusion or a new decision. `pnpm deploy` produces a large tree, and the portable archive may exceed 500 MB. UOS security settings may block unsigned packages. The Web edition depends on `xdg-utils` and a graphical browser; when either is missing the URL is printed and startup continues.
