DeepSeek Harness ${version} - Linux x86_64 desktop (Electron 22, portable)

This archive is a self-contained Electron desktop application. It does not need
root access, a system Node.js installation or an internet connection to start.
It is built for Debian 10 / glibc 2.28 systems, including UOS Desktop 20 1070.

Start the application
  ./run.sh                    Open the native Electron window.
  ./bin/dsh --version         Run the bundled dsh CLI.
  ./install-desktop-entry.sh  Register a menu entry for the current user only.

Sandbox
  UOS 20 1070 kernels may disable unprivileged user namespaces, in which case
  Chromium's setuid sandbox is required. An installed .deb sets the
  chrome-sandbox mode during installation; an extracted archive cannot. If the
  window fails to start, set DSH_DISABLE_SANDBOX=1 explicitly:

    DSH_DISABLE_SANDBOX=1 ./run.sh

  That passes --no-sandbox and lowers process isolation. The archive never
  disables the sandbox silently.

Requirements
  glibc 2.28 or newer, libstdc++ with GLIBCXX_3.4.25 / CXXABI_1.3.11, and the
  GTK/NSS/GBM/ALSA system libraries listed in the .deb Depends field. A DISPLAY
  or WAYLAND_DISPLAY session is required. Tested on UOS Desktop 20 Professional
  1070 (Debian 10 base).

Capability notes
  Electron 22 (Chromium 108, Node 16) reached end of life in October 2023 and is
  used only for this Linux build. The Host runs on the bundled independent Node
  24 runtime, not on Electron's embedded Node. There is no system tray icon and
  no dsh:// URL scheme registration. Local SenseVoice speech recognition is
  excluded because its native library requires glibc 2.32; the cloud speech
  provider remains available. abi-report.json lists every ELF file and any
  symbol that exceeds the glibc 2.28 floor.

Updates and integrity
  This package has no automatic updater and is not code-signed. Download a newer
  archive to upgrade, and verify it with the accompanying SHA256SUMS before use.
  User data lives in $DSH_HOME (default ~/.dsh) and is retained across upgrades.
