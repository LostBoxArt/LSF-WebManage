#!/usr/bin/env bash
# Link the existing CLI into a user-selected bin directory. Never remove other commands.
set -euo pipefail
directory=$(cd "$(dirname "$0")" && pwd -P)
destination=${1:-"$HOME/.local/bin"}
if [[ $# -gt 1 || "$destination" == -* ]]; then
  echo "Usage: $0 [bin-directory]" >&2
  exit 2
fi
if [[ ! -d "$directory/node_modules" ]]; then
  echo "Run npm ci --prefix TUI from the project root first." >&2
  exit 1
fi
mkdir -p "$destination"
link="$destination/manage"
target="$directory/bin/manage-cli.js"
if [[ -L "$link" && "$(readlink "$link")" == "$target" ]]; then
  echo "Already installed at $link"
  exit 0
fi
if [[ -e "$link" || -L "$link" ]]; then
  echo "Refusing to replace $link" >&2
  exit 1
fi
ln -s "$target" "$link"
echo "Installed $link. Add $destination to PATH if necessary."
