#!/bin/sh
# Register a desktop entry and icon for the current user only; no root required.
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
data=${XDG_DATA_HOME:-$HOME/.local/share}
mkdir -p "$data/applications" "$data/icons/hicolor/512x512/apps"
escaped=$(printf '%s' "$root" | sed 's/[&|\\]/\\&/g')
sed "s|@ROOT@|$escaped|g" "$root/deepseek-harness.desktop.in" > "$data/applications/deepseek-harness.desktop"
cp "$root/share/icons/hicolor/512x512/apps/deepseek-harness.png" \
  "$data/icons/hicolor/512x512/apps/deepseek-harness.png"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$data/applications" 2>/dev/null || true
fi
printf 'Desktop entry installed for %s\n' "$USER"
