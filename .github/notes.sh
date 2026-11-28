#!/usr/bin/env bash
# A release's notes: the part's commits since its previous tag (the Mod's under mod/ and mod-fabric/, its two builds).
# Shared by release.yml and release.sh.
#   bash .github/notes.sh <hub|mod|web|agent|factorio|android> <rev>
set -euo pipefail
part=$1 rev=$2
prev=$(git describe --tags --abbrev=0 --match "$part-v*" "$rev^" 2>/dev/null || true)
paths=("$part/")
if [[ $part == mod ]]; then paths+=(mod-fabric/); fi
git log --oneline --no-decorate --no-color "${prev:+$prev..}$rev" -- "${paths[@]}"
