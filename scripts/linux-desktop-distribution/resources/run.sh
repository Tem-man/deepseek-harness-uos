#!/bin/sh
# Start the portable DeepSeek Harness Electron application.
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
if [ "${DSH_DISABLE_SANDBOX:-0}" = "1" ]; then
  echo "dsh: Chromium sandbox disabled by DSH_DISABLE_SANDBOX=1; this lowers process isolation." >&2
  exec "$root/deepseek-harness" --no-sandbox "$@"
fi
exec "$root/deepseek-harness" "$@"
