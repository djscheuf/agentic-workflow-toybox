#!/usr/bin/env bash
# Sync the edd-do-alt skill over the edd-do skill: copy the full directory
# tree (removing files that no longer exist in the source) and rewrite
# "edd-do-alt"/"edd_do_alt" references to "edd-do"/"edd_do".
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src="$repo_root/.agents/skills/edd-do-alt"
dest="$repo_root/.agents/skills/edd-do"

rm -rf "$dest"
cp -R "$src" "$dest"

grep -rl --null 'edd-do-alt\|edd_do_alt' "$dest" |
  xargs -0 sed -i -e 's/edd-do-alt/edd-do/g' -e 's/edd_do_alt/edd_do/g'

echo "synced $src -> $dest"
