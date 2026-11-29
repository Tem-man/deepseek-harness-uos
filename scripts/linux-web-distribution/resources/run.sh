#!/bin/sh
# Start the portable DeepSeek Harness Web application.
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
exec "$root/bin/dsh-web" "$@"
