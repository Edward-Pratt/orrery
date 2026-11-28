#!/usr/bin/env bash
# Names the App's release APK: orrery-android-v<version>.apk in <out dir>, from the one APK Gradle built in <apk dir>.
# Refuses an unsigned one (app-release-unsigned.apk: the signing variables were missing) and anything but one APK.
#   bash .github/android-apk.sh <apk dir> <version> <out dir>
set -euo pipefail
[[ $# -eq 3 ]] || { echo "usage: android-apk.sh <apk dir> <version> <out dir>" >&2; exit 2; }
dir=$1 version=$2 out=$3
apks=()
for f in "$dir"/*.apk; do [[ -f $f ]] && apks+=("$f"); done
((${#apks[@]} == 1)) || { echo "android-apk: want one APK in $dir, found ${#apks[@]}" >&2; exit 1; }
[[ ${apks[0]} != *-unsigned.apk ]] || { echo "android-apk: ${apks[0]##*/} is unsigned: the release key is missing" >&2; exit 1; }
mkdir -p "$out"
cp "${apks[0]}" "$out/orrery-android-v$version.apk"
