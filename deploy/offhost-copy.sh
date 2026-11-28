#!/usr/bin/env bash
# Copies the hub host's Backups, its database copies and its config to the copy target with restic: one Off-host
# copy (docs/notes/offhost-copies.md). Run by orrery-offhost-copy.service (hourly, from its timer) as the hub's user:
#   bash /home/opc/orrery/current/deploy/offhost-copy.sh <root> <path>...
# <root> is the hub's folder (where hub.db is); each <path> a folder or file to copy. The repository and its
# credentials come only from the unit's environment (/etc/orrery-offhost.env): RESTIC_REPOSITORY, RESTIC_PASSWORD,
# RESTIC_REST_USERNAME, RESTIC_REST_PASSWORD. None of them is ever on a command line or in the status file.
# One run at a time (flock on <root>/offhost-copy.lock): a second run exits 0 and leaves the status file alone. So
# does a run that finds the repository locked (restic's exit 11, the copy target's prune running): the next hour's
# run copies, and the hub's maxAgeHours catches a lock that never clears.
# Otherwise it writes <root>/offhost-copy.json (mode 600, through a temp file and a rename) when it ends:
#   {"outcome":"ok"|"partial"|"failed","started":<ms>,"finished":<ms>,"snapshot":"<8 hex>"|null,
#    "added":<bytes>|null,"total":<bytes>|null,"lastOk":<ms>|null,"failures":<n>,"log":[<last 20 lines>]}
# ok: restic exit 0; partial: exit 3 (a file couldn't be read, the snapshot was still made); failed: anything else.
# lastOk: when the last ok or partial copy finished, carried over from the previous file; failures: failed runs in a
# row since then (the hub warns only from the third: the copy target may sleep or reboot for an hour or two).
# log: restic's per-file errors and its stderr, with the repository (also as the URL and host restic's own errors
# print), the REST user and the passwords replaced by <repository>, <copy target>, <user> and <password>, as the hub
# shows it. Tested by deploy/test-offhost-copy.sh.
set -euo pipefail
{ set +x; } 2> /dev/null # the credentials are in the environment: never in a trace
die() { echo "offhost-copy: $*" >&2; exit 1; }
(($# >= 2)) || die "usage: $0 <root> <path>..."
root=$1
shift
[[ -d $root ]] || die "no folder $root"
[[ -n ${RESTIC_REPOSITORY:-} && -n ${RESTIC_PASSWORD:-} ]] || die 'RESTIC_REPOSITORY and RESTIC_PASSWORD must be set (EnvironmentFile=/etc/orrery-offhost.env)'
for p in "$@"; do [[ $p == /* ]] || die "not an absolute path: $p"; done

exec 9> "$root/offhost-copy.lock"
flock -n 9 || { echo 'another copy is running: nothing to do'; exit 0; }

now() { date +%s%3N; }
started=$(now)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

set +e
nice -n 10 ionice -c3 restic backup --json --host orrery-hub --tag orrery --exclude-caches "$@" \
  > "$work/out" 2> "$work/err"
code=$?
set -e

if ((code == 11)); then
  echo 'the repository is locked (the copy target prunes or checks it): trying again next run'
  exit 0
fi
case $code in
  0) outcome=ok ;;
  3) outcome=partial ;;
  *) outcome=failed ;;
esac
# With --json, restic reports a file it couldn't read on stdout: those go into the log too, before its stderr.
grep '"message_type":"error"' "$work/out" | jq -r '"\(.item // "?"): \(.error.message // .error // "error")"' \
  > "$work/errors" 2> /dev/null || true
cat "$work/err" >> "$work/errors"
mv "$work/errors" "$work/err"
# shellcheck disable=SC2016 # the backticks are text for the reader
((code == 10)) && echo 'restic: no repository there yet; run `restic init` once with the same environment' >> "$work/err"

# Every secret the environment holds, out of what the hub will show; the repository first, so a password inside its
# string is replaced as part of it. restic's network errors name the URL without "rest:", and Go's the host:port.
url=${RESTIC_REPOSITORY#rest:}
hostport=${url#*://}
hostport=${hostport%%/*}
hostport=${hostport##*@}
host=${hostport%:*}
redact() {
  local line=$1
  line=${line//"$RESTIC_REPOSITORY"/<repository>}
  [[ $url == *://* ]] && line=${line//"${url%/}"/<repository>}
  [[ -n $hostport && $url == *://* ]] && line=${line//"$hostport"/<copy target>} && line=${line//"$host"/<copy target>}
  [[ -n ${RESTIC_REST_PASSWORD:-} ]] && line=${line//"$RESTIC_REST_PASSWORD"/<password>}
  [[ -n ${RESTIC_PASSWORD:-} ]] && line=${line//"$RESTIC_PASSWORD"/<password>}
  [[ -n ${RESTIC_REST_USERNAME:-} ]] && line=${line//"$RESTIC_REST_USERNAME"/<user>}
  printf '%s\n' "$line"
}
: > "$work/log"
while IFS= read -r line || [[ -n $line ]]; do redact "$line" >> "$work/log"; done < <(tail -n 20 "$work/err")

# restic's last JSON line of type summary: what this copy added, and its snapshot.
summary=$(grep '"message_type":"summary"' "$work/out" | tail -n 1 || true)
[[ -n $summary ]] || summary='{}'
# The last file's lastOk and failures, when it is one this script wrote.
previous='{}'
if [[ -f $root/offhost-copy.json ]] && jq -e 'type == "object"' "$root/offhost-copy.json" > /dev/null 2>&1; then
  previous=$(jq -c '{lastOk, failures}' "$root/offhost-copy.json")
fi
status=$(jq -cn --arg outcome "$outcome" --argjson started "$started" --argjson finished "$(now)" \
  --argjson s "$summary" --argjson p "$previous" --rawfile log "$work/log" '{
    outcome: $outcome, started: $started, finished: $finished,
    snapshot: (($s.snapshot_id // null) | if . == null then null else .[0:8] end),
    added: ($s.data_added // null), total: ($s.total_bytes_processed // null),
    lastOk: (if $outcome == "failed" then ($p.lastOk | if type == "number" then . else null end) else $finished end),
    failures: (if $outcome == "failed" then (($p.failures | if type == "number" then . else 0 end) + 1) else 0 end),
    log: ($log | split("\n") | map(select(. != "")))
  }')

tmp=$(mktemp "$root/.offhost-copy.json.XXXXXX")
chmod 600 "$tmp"
printf '%s\n' "$status" > "$tmp"
mv -T "$tmp" "$root/offhost-copy.json"
echo "off-host copy: $outcome"
[[ $outcome != failed ]]
