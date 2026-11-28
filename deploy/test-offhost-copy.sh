#!/usr/bin/env bash
# Tests offhost-copy.sh with a fake restic (its JSON lines, its exit codes on cue, a slow run for the lock) and
# pass-through nice and ionice:
#   bash deploy/test-offhost-copy.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
R=$T/root F=$T/fake
export F PATH=$T/bin:$PATH LC_ALL=C
export RESTIC_REPOSITORY='rest:http://100.64.0.9:8000/orrery-hub/' RESTIC_PASSWORD='repo-s3cret-pw'
export RESTIC_REST_USERNAME='hubuser' RESTIC_REST_PASSWORD='rest-s3cret-pw'
mkdir -p "$T/bin" "$F" "$R" "$T/backups" "$T/db"
echo zip > "$T/backups/2026-11-28-10-00-00.zip"

# restic: logs its argv, then plays $F/mode: ok, partial, failed, none (exit 10), locked (exit 11), slow.
cat > "$T/bin/restic" << 'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$F/restic"
env | grep '^RESTIC_' | sort > "$F/env"
mode=$(cat "$F/mode")
case $mode in
  ok | slow)
    [[ $mode == slow ]] && { touch "$F/started"; sleep 2; }
    echo '{"message_type":"status","percent_done":0.5}'
    echo '{"message_type":"summary","data_added":123456,"total_bytes_processed":4500000000,"snapshot_id":"a1b2c3d4e5f6a7b8c9d0"}'
    exit 0 ;;
  partial)
    echo '{"message_type":"error","error":{"message":"permission denied"},"item":"/srv/x/locked.zip"}'
    echo '{"message_type":"summary","data_added":10,"total_bytes_processed":20,"snapshot_id":"ffffeeee00001111"}'
    echo 'Warning: at least one source file could not be read' >&2
    exit 3 ;;
  failed)
    echo "Fatal: unable to open repository at $RESTIC_REPOSITORY: user $RESTIC_REST_USERNAME password $RESTIC_REST_PASSWORD and $RESTIC_PASSWORD" >&2
    echo 'Get "http://100.64.0.9:8000/orrery-hub/config": dial tcp 100.64.0.9:8000: connect: no route to host' >&2
    exit 1 ;;
  none) echo 'Fatal: repository does not exist: unable to open config file' >&2; exit 10 ;;
  locked) echo 'unable to create lock in backend: repository is already locked' >&2; exit 11 ;;
esac
EOF
printf '#!/usr/bin/env bash\n[[ $1 == -n ]] && shift 2\nexec "$@"\n' > "$T/bin/nice"
printf '#!/usr/bin/env bash\n[[ $1 == -c3 ]] && shift\nexec "$@"\n' > "$T/bin/ionice"
chmod +x "$T/bin"/*

fail=0
check() {
  if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi
}
run() { # <mode>: one run, its exit code in $T/code and its output in $T/out
  echo "$1" > "$F/mode"
  set +e
  bash "$HERE/offhost-copy.sh" "$R" "$T/backups" "$T/db" > "$T/out" 2>&1
  echo $? > "$T/code"
  set -e
  cat "$T/out" >> "$T/all"
}
S=$R/offhost-copy.json
field() { jq -c "$1" "$S"; }

run ok
check 'ok: exits 0 and writes ok with the summary' '[[ $(cat "$T/code") == 0 && $(field .outcome) == "\"ok\"" &&
  $(field .snapshot) == "\"a1b2c3d4\"" && $(field .added) == 123456 && $(field .total) == 4500000000 ]]'
# Wall-clock times: a runner's clock may step between the two, so only "close", not "in order" (CI failed on that).
times_ok() {
  local s f
  s=$(field .started) f=$(field .finished)
  ((s > 1700000000000 && f > 1700000000000 && f - s > -60000 && f - s < 60000)) || { echo "     started $s, finished $f"; return 1; }
}
check 'ok: started and finished are epoch ms, within a minute of each other' times_ok
check 'the status file is mode 600 and no temp file is left' '[[ $(stat -c %a "$S") == 600 && -z $(find "$R" -name ".offhost-copy.json.*") ]]'
check 'restic gets json, the host, the tag and exactly the paths' \
  '[[ $(tail -n 1 "$F/restic") == "backup --json --host orrery-hub --tag orrery --exclude-caches $T/backups $T/db" ]]'
check 'the credentials reach restic only through its environment' '! grep -q s3cret "$F/restic" && grep -q "RESTIC_REST_PASSWORD=rest-s3cret-pw" "$F/env"'

run partial
check 'partial: exit 3 is partial, the unreadable file is in the log, the run succeeds' '[[ $(cat "$T/code") == 0 &&
  $(field .outcome) == "\"partial\"" && $(field .snapshot) == "\"ffffeeee\"" &&
  $(field ".log[0]") == "\"/srv/x/locked.zip: permission denied\"" && $(field ".log | length") == 2 ]]'

ok_at=$(jq .finished "$S")
check 'ok and partial: lastOk is their finish, and no failures' '[[ $(field .lastOk) == "$ok_at" && $(field .failures) == 0 ]]'
run failed
check 'failed: exits non-zero and writes failed with nulls' '[[ $(cat "$T/code") != 0 && $(field .outcome) == "\"failed\"" &&
  $(field .snapshot) == null && $(field .added) == null ]]'
check 'failed: the log names the repository, user and passwords only as placeholders' \
  '[[ $(field ".log[0]") == "\"Fatal: unable to open repository at <repository>: user <user> password <password> and <password>\"" ]] &&
  ! grep -q -e s3cret -e 100.64.0.9 -e hubuser "$S"'
check 'failed: restic'"'"'s network error names the URL and the address only as placeholders' \
  '[[ $(field ".log[1]") == "\"Get \\\"<repository>/config\\\": dial tcp <copy target>: connect: no route to host\"" ]]'
check 'failed: counts a failure and keeps the last good copy'"'"'s time' '[[ $(field .failures) == 1 && $(field .lastOk) == "$ok_at" ]]'

run none
check 'no repository: failed, and the log says to run restic init' '[[ $(field .outcome) == "\"failed\"" ]] && grep -q "restic init" "$S"'
check 'a second failure in a row counts two' '[[ $(field .failures) == 2 && $(field .lastOk) == "$ok_at" ]]'

cp "$S" "$T/before"
run locked
check 'locked: exits 0 and leaves the status file alone' '[[ $(cat "$T/code") == 0 ]] && cmp -s "$S" "$T/before"'

run ok
rm -f "$F/started"
echo slow > "$F/mode"
bash "$HERE/offhost-copy.sh" "$R" "$T/backups" > "$T/slow" 2>&1 &
pid=$!
for _ in $(seq 50); do [[ -e $F/started ]] && break; sleep 0.1; done
cp "$S" "$T/before"
n=$(wc -l < "$F/restic")
set +e
bash "$HERE/offhost-copy.sh" "$R" "$T/backups" > "$T/second" 2>&1
second=$?
set -e
check 'a second run while one runs exits 0, starts no restic and leaves the status alone' \
  '[[ $second == 0 && $(wc -l < "$F/restic") == "$n" ]] && cmp -s "$S" "$T/before" && grep -q "another copy is running" "$T/second"'
wait "$pid"

set +e
env -u RESTIC_REPOSITORY bash "$HERE/offhost-copy.sh" "$R" "$T/backups" > "$T/noenv" 2>&1
noenv=$?
bash "$HERE/offhost-copy.sh" "$R" relative/path > "$T/rel" 2>&1
rel=$?
set -e
check 'no repository in the environment: refused' '[[ $noenv != 0 ]] && grep -q RESTIC_REPOSITORY "$T/noenv"'
check 'a relative path: refused' '[[ $rel != 0 ]] && grep -q "not an absolute path" "$T/rel"'
check 'no secret in anything it printed' '! grep -q s3cret "$T/all"'
exit $fail
