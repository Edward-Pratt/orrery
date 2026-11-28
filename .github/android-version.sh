#!/usr/bin/env bash
# The App's versionCode for a release version: major * 10000 + minor * 100 + patch, so every release installs over
# the last (Android refuses a lower code). Refuses a minor or patch over 99 (they would collide) and a major over 999.
#   bash .github/android-version.sh <X.Y.Z>
set -euo pipefail
[[ $# -eq 1 && $1 =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$ ]] ||
  { echo "android-version: want X.Y.Z with a major up to 999 and a minor and patch up to 99, not ${1:-nothing}" >&2; exit 1; }
echo $((BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3]))
