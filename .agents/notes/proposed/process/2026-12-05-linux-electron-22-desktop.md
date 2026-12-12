# Agent Note: Linux Electron 22 desktop packages

Status: proposed

English | [中文](2026-12-05-linux-electron-22-desktop.zh.md)

## Problem

UOS Desktop 20 Professional 1070 runs a Debian 10 base with glibc 2.28, GLIBCXX_3.4.25 and CXXABI_1.3.11. Electron 44 does not start there; Electron 22.3.27 was measured to work best. The repository ships macOS and Windows Desktop builds on Electron 44 / Node 24 / Chromium 152, and its shell, packaged Host and publication pipeline assume that runtime. A `dsh web` plus system-browser distribution was built as a workaround but was judged not to be a real desktop application. Linux must deliver a native Electron window without regressing the published platforms.

## Proposal

Keep Electron 44 on macOS and Windows. Add a `linux-x64` target whose electron-builder `--dir` output uses a separately downloaded Electron 22.3.27 distribution, with a compatibility layer so one shell source tree serves both releases. Ship `deepseek-harness-<version>-linux-amd64.deb` and `deepseek-harness-<version>-linux-x64-portable.tar.gz`, both built by `scripts/linux-desktop-distribution/build.mjs` from that single `linux-unpacked/` tree. Run the packaged Host and CLI on the bundled independent Node 24 runtime, never on Electron 22's embedded Node 16. Remove the Web distribution tree, workflow, npm scripts and proposal note in the same change so only one Linux build entry remains.

## Distribution details

The compatibility layer covers `WebContentsView` versus `BrowserView`, `webUtils.getPathForFile` versus `File.path`, `protocol.handle` and the Fetch API versus `registerStreamProtocol` and `net.request`, `Promise.withResolvers` and other runtime APIs missing from Chromium 108 / Node 16, and Linux-only path conventions (`linux-unpacked`, lowercase `resources`, the `deepseek-harness` executable). Linux packages carry no mandatory-update policy, update feed, release record, code signature or publisher enumeration. The deb sets `chrome-sandbox` to mode 4755 and links `/usr/bin/dsh`; the portable archive never disables the sandbox silently and requires an explicit `DSH_DISABLE_SANDBOX=1`. `abi-gate.mjs` checks every ELF against the glibc 2.28 floor and a spec rejects injected higher symbol versions. Local SenseVoice speech recognition is excluded because its native library requires glibc 2.32; the cloud provider remains available.

The complete dsh tree ships as `resources/dsh` on Linux, outside ASAR, because the plain Node 24 process cannot read archive entries; macOS and Windows keep it at `app.asar/dsh`. Linux therefore archives nothing from that tree and skips the Office ASAR-unpack patterns. Two extra-resource mappings are required because electron-builder omits a source directory's root `node_modules`. Electron 22 loads the application entry with `require()` and has no ESM loader, so the Linux package carries CommonJS copies of the main bundle and the diagnostic Worker and declares `"type": "commonjs"` in the application manifest; its main bundle inlines the ESM workspace dependencies.

The `Package Desktop · Linux · x64 (Electron 22)` workflow runs on `ubuntu-24.04`, rebuilds native modules in a `manylinux_2_28_x86_64` container and retains both artifacts, `SHA256SUMS`, `abi-report.json` and diagnostics as Actions Artifacts for 14 days. It publishes no release tag, COS object or update feed. Version resolution reuses `desktop-ci-version.mjs`; no new version scheme or upload command is introduced.

## Alternatives considered

**Downgrade the whole repository to Electron 22.** It would remove the compatibility layer but rewrite the shell, lower the JavaScript syntax level, rebuild every native addon and regress signed macOS and Windows releases. The user accepted the EOL risk only for Linux, not for the published platforms.

**Keep the Web edition.** It ran on the system browser and had no native window, tray or `dsh://` scheme. The user judged it not to be a real desktop application and asked for an Electron build instead. Its proposal note is deleted with the rest of the tree rather than kept as a rejected note.

**Use electron-builder's native deb target for Linux.** It leaves two deb producers with potentially different control files and post-install scripts. The independent `dpkg-deb --build` script was proven by the Web edition and produces both artifacts from one tree, so electron-builder only emits `linux-unpacked/`.

**Maintain a Linux-only fork of the shell.** Two source lines would avoid compatibility code but double maintenance and drift. A single source tree with an explicit adapter is cheaper to keep aligned with macOS and Windows.

## Acceptance criteria

`package:desktop:linux:x64:check` validates configuration and toolchain; `package:desktop:linux:x64:dir` produces `linux-unpacked/`; the independent script produces both artifacts, `SHA256SUMS` and `abi-report.json`. `abi-gate.spec.ts` rejects an injected `GLIBC_2.32` symbol. The portable archive has executable launchers, and `dpkg-deb -I` reports amd64 metadata. Unit, typecheck and documentation gates pass; macOS and Windows packaging forms and signing paths are unchanged.

## Risks

Electron 22 reached end of life in October 2023 and is a security and maintenance risk accepted only for this Linux target. Chromium 108 lacks runtime APIs that a Linux-specific polyfill must cover; a white screen would be the symptom. Native addons must be rebuilt against glibc 2.28 and verified by the ABI gate. UOS kernels may disable unprivileged user namespaces, requiring the deb's setuid sandbox or the portable archive's explicit opt-out. These artifacts are unsigned, manually distributed and manually upgraded; they must not be mistaken for a release with automatic updates.
