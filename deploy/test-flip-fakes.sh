# Sourced by test-deploy.sh and test-deploy-agent.sh: `flip_fakes <bin>` puts a fake ln and mv in <bin> that fail a
# deploy's flip of `current`, and run the real command for everything else. FAIL_LN=<target> fails
# `ln -sfn <target> …/current.new`; FAIL_MV=<target> fails moving a `current.new` that points at <target>.
flip_fakes() { # <bin>, before it holds an ln or mv, so the real ones are found
  local ln mv
  ln=$(command -v ln) mv=$(command -v mv)
  printf '#!/usr/bin/env bash
[[ -n ${FAIL_LN:-} && $1 == -sfn && $2 == "$FAIL_LN" && $3 == */current.new ]] && { echo "ln: fake failure" >&2; exit 1; }
exec %q "$@"
' "$ln" > "$1/ln"
  printf '#!/usr/bin/env bash
[[ -n ${FAIL_MV:-} && $1 == -T && $2 == */current.new && $(readlink "$2") == "$FAIL_MV" ]] && { echo "mv: fake failure" >&2; exit 1; }
exec %q "$@"
' "$mv" > "$1/mv"
  chmod +x "$1/ln" "$1/mv"
}
