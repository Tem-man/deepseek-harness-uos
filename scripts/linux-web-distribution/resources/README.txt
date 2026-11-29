DeepSeek Harness ${version} - Linux x86_64 Web edition (portable)

This archive is a self-contained installation. It does not need root access,
a system Node.js installation, Electron, or an internet connection to start.

Start the application
  ./run.sh                 Open the local Web application in the default browser.
  ./bin/dsh-web --no-open  Start the server and print the URL without a browser.
  ./bin/dsh --version      Run the bundled dsh CLI.
  ./install-desktop-entry.sh   Register a menu entry for the current user only.

The server listens on 127.0.0.1:3080 by default and prints an authenticated
URL. Pass --host, --port 0, --public-url, --trusted-host or --no-open to
./bin/dsh-web as needed. If xdg-open or a graphical browser is unavailable,
the URL is printed and startup continues.

Requirements
  glibc 2.28 or newer, libstdc++ with GLIBCXX_3.4.25 / CXXABI_1.3.11,
  xdg-utils for automatic browser opening, and a DISPLAY or WAYLAND_DISPLAY
  session. Tested on UOS Desktop 20 Professional 1070 (Debian 10 base).

Capability notes
  This is the Web edition: the interface runs in your browser, not in a
  native Electron window. There is no system tray icon and no dsh:// URL
  scheme registration. Local SenseVoice speech recognition is unavailable on
  glibc 2.28 systems; the cloud speech provider remains available.
  The bundled abi-report.json lists any optional native modules whose symbol
  requirements exceed this system's glibc; those capabilities may be
  unavailable, while the Web interface and cloud-backed features still work.

Updates and integrity
  This package has no automatic updater and is not code-signed. Download a
  newer archive to upgrade, and verify it with the accompanying SHA256SUMS
  before use. User data lives in $DSH_HOME (default ~/.dsh) and is retained
  across upgrades.
