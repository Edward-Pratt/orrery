#!/usr/bin/env bash
# Names the Mod's built jars for its release: orrery-<minecraft>-<version>.jar, one per Minecraft target, from each
# build folder given (mod/ for Forge 1.7.10, mod-fabric/ for Fabric 1.18.2), all of one version.
#   bash .github/mod-jars.sh <out dir> <mod dir>...
set -euo pipefail
out=$1
shift
(($# >= 1)) || { echo "mod-jars: want an out dir and a mod dir" >&2; exit 1; }
version='' targets=()
for mod in "$@"; do
  mc=$(sed -n 's/^minecraftVersion *= *//p' "$mod/gradle.properties")
  jars=()
  for f in "$mod"/build/libs/orrery-*.jar; do
    [[ -f $f && $f != *-dev.jar && $f != *-sources.jar ]] && jars+=("$f")
  done
  [[ -n $mc && ${#jars[@]} -eq 1 ]] || { echo "mod-jars: want one built jar and a minecraftVersion in $mod" >&2; exit 1; }
  v=$(basename "${jars[0]}" .jar)
  v=${v#orrery-}
  [[ -z $version || $v == "$version" ]] || { echo "mod-jars: $mod built $v, not $version" >&2; exit 1; }
  [[ " ${targets[*]} " != *" $mc "* ]] || { echo "mod-jars: two builds for Minecraft $mc" >&2; exit 1; }
  version=$v targets+=("$mc")
  mkdir -p "$out"
  cp "${jars[0]}" "$out/orrery-$mc-$v.jar"
done
