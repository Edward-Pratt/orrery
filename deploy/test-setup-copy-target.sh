#!/usr/bin/env bash
# modular-exempt: one end-to-end run of setup-copy-target.sh with its fakes, the checks following it step by step.
# Tests setup-copy-target.sh against a temp SETUP_ROOT, with logging fakes on PATH for the system commands it runs
# (pacman, curl, btrfs, findmnt, useradd, getent, id, uname, chown, systemctl, and a perl wrapper that logs its argv
# and runs the real one). curl serves a fixture tarball built here, whose sha256 is handed to the script through
# COPY_TARGET_REST_SHA256 (the script honours that only when SETUP_ROOT is set, as it is here). tar, sha256sum, install
# and perl (bcrypt through libxcrypt) are real. Every fake logs its whole argv to $F/calls, so a password in any argv
# would show there; a run under bash -x checks the trace the same way.
#   bash deploy/test-setup-copy-target.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
R=$T/root F=$T/fake X=$T/fixtures S=$HERE/setup-copy-target.sh
REAL_ID=$(command -v id) REAL_UNAME=$(command -v uname) REAL_PERL=$(command -v perl)
URL=https://github.com/restic/rest-server/releases/download/v0.14.0/rest-server_0.14.0_linux_amd64.tar.gz
export F X R REAL_ID REAL_UNAME REAL_PERL URL SETUP_ROOT=$R LC_ALL=C
mkdir -p "$T/bin" "$X"

# ---- Fixture: rest-server 0.14.0's archive, as goreleaser lays it out (a folder with the binary and other files).
mkdir -p "$X/pkg/rest-server_0.14.0_linux_amd64"
cat > "$X/pkg/rest-server_0.14.0_linux_amd64/rest-server" << 'EOF'
#!/usr/bin/env bash
[[ ${1:-} == --version ]] && echo "rest-server 0.14.0 (v0.14.0-fake) compiled with go1.25 on linux/amd64"
exit 0
EOF
chmod +x "$X/pkg/rest-server_0.14.0_linux_amd64/rest-server"
echo license > "$X/pkg/rest-server_0.14.0_linux_amd64/LICENSE"
tar -czf "$X/rest.tgz" -C "$X/pkg" rest-server_0.14.0_linux_amd64
read -r GOOD_SHA _ < <(sha256sum "$X/rest.tgz")
export COPY_TARGET_REST_SHA256=$GOOD_SHA

# ---- Fakes. Flag files in $F steer them.
cat > "$T/bin/pacman" << 'EOF'
#!/usr/bin/env bash
echo "pacman $*" >> "$F/calls"
[[ $* == '-S --needed --noconfirm restic' ]] || { echo "fake pacman: unexpected args" >&2; exit 1; }
EOF
cat > "$T/bin/curl" << 'EOF'
#!/usr/bin/env bash
echo "curl $*" >> "$F/calls"
[[ $1 == -q ]] || { echo "fake curl: -q must come first" >&2; exit 1; }
out='' args=("$@")
for ((i = 0; i < ${#args[@]}; i++)); do [[ ${args[i]} != -o ]] || out=${args[i + 1]}; done
[[ ${args[-1]} == "$URL" && -n $out ]] || { echo "fake curl: unexpected url ${args[-1]}" >&2; exit 22; }
cp "$X/rest.tgz" "$out"
EOF
cat > "$T/bin/btrfs" << 'EOF'
#!/usr/bin/env bash
echo "btrfs $*" >> "$F/calls"
[[ $1 == subvolume && $2 == create ]] && mkdir "$3"
exit 0
EOF
cat > "$T/bin/findmnt" << 'EOF'
#!/usr/bin/env bash
echo "findmnt $*" >> "$F/calls"
cat "$F/fstype"
EOF
cat > "$T/bin/useradd" << 'EOF'
#!/usr/bin/env bash
echo "useradd $*" >> "$F/calls"
echo 'orrery-copies:x:985:985::/srv/orrery-copies:/usr/bin/nologin' >> "$F/passwd"
echo 'orrery-copies:x:985:' >> "$F/group"
EOF
cat > "$T/bin/getent" << 'EOF'
#!/usr/bin/env bash
[[ $1 == passwd || $1 == group ]] || exit 2
grep "^$2:" "$F/$1" 2> /dev/null || exit 2
EOF
cat > "$T/bin/id" << 'EOF'
#!/usr/bin/env bash
if [[ $* == -u ]]; then if [[ -e $F/not-root ]]; then echo 1000; else echo 0; fi; else exec "$REAL_ID" "$@"; fi
EOF
cat > "$T/bin/uname" << 'EOF'
#!/usr/bin/env bash
if [[ $* == -m ]]; then echo x86_64; else exec "$REAL_UNAME" "$@"; fi
EOF
cat > "$T/bin/chown" << 'EOF'
#!/usr/bin/env bash
echo "chown $*" >> "$F/calls"
EOF
cat > "$T/bin/systemctl" << 'EOF'
#!/usr/bin/env bash
echo "systemctl $*" >> "$F/calls"
case $1 in
  is-active) [[ -e $F/active ]]; exit $? ;;
  enable) [[ " $* " != *" --now "* ]] || touch "$F/active" ;;
esac
exit 0
EOF
cat > "$T/bin/perl" << 'EOF'
#!/usr/bin/env bash
echo "perl $*" >> "$F/calls"
exec "$REAL_PERL" "$@"
EOF
chmod +x "$T/bin"/*
export PATH=$T/bin:$PATH

fresh() { # a new machine: empty root and fake state
  rm -rf "$R" "$F"
  mkdir -p "$R" "$F"
  : > "$F/calls"
  echo btrfs > "$F/fstype"
}
# run <address> [stdin text] [bash options]: the script, its output in $T/out and $T/err (stdout and stderr).
run() {
  local in=${2-} st=0
  { printf '%s' "$in" | bash ${3:-} "$S" "$1" > "$T/out" 2> "$T/err"; } || st=$?
  return $st
}
# secret <label-start>: the value on the line after a secret's label in the output.
secret() { grep -A1 "^$1" "$T/out" | tail -n 1 | tr -d ' '; }

fail=0
check() {
  if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; sed 's/^/     /' "$T/out" "$T/err" 2> /dev/null; fail=1; fi
}
count() { grep -c "$1" "$F/calls" || true; }
unitdir=$R/etc/systemd/system ht=$R/srv/orrery-copies/.htpasswd envf=$R/etc/orrery-copies.env
REPO_PW=Piped-Repo.Password_0123456789

# ---- A first run.
fresh
run 100.64.1.2 "$REPO_PW"$'\n' && ok=1 || ok=0
check 'a first run succeeds' '((ok))'
REST_PW=$(secret 'REST password')
check 'it printed a 32-character REST password once' '[[ $REST_PW =~ ^[A-Za-z0-9]{32}$ && $(grep -c "$REST_PW" "$T/out") == 1 ]]'
check 'restic comes from pacman, without -y' '[[ $(count "^pacman -S --needed --noconfirm restic$") == 1 ]]'
check 'rest-server is installed, mode 755, and reports 0.14.0' '[[ -x $R/usr/local/bin/rest-server && $(stat -c %a "$R/usr/local/bin/rest-server") == 755 && $("$R/usr/local/bin/rest-server" --version) == *0.14.0* ]]'
check 'curl ran once, with -q first, https only and the pinned URL' '[[ $(count "^curl") == 1 ]] && grep -q "^curl -q --proto =https .*-fsSL.* $URL\$" "$F/calls"'
check 'the user is a system user with no login' 'grep -q "^useradd --system --user-group --home-dir /srv/orrery-copies --shell /usr/bin/nologin orrery-copies$" "$F/calls"'
check '/srv/orrery-copies is a btrfs subvolume, mode 700, given to orrery-copies' '[[ -d $R/srv/orrery-copies && $(stat -c %a "$R/srv/orrery-copies") == 700 ]] && grep -q "^btrfs subvolume create $R/srv/orrery-copies$" "$F/calls" && grep -q "^chown orrery-copies:orrery-copies $R/srv/orrery-copies$" "$F/calls"'
check '.htpasswd has one orrery-hub bcrypt line, mode 600, given to orrery-copies' '[[ $(wc -l < "$ht") == 1 && $(stat -c %a "$ht") == 600 ]] && grep -Eq "^orrery-hub:\\\$2b\\\$12\\\$[./A-Za-z0-9]{53}\$" "$ht" && grep -q "^chown orrery-copies:orrery-copies $ht$" "$F/calls"'
hash_ok() { # <password> <htpasswd>: the bcrypt hash of orrery-hub there is the password's (the real perl: not logged)
  local h
  h=$(grep '^orrery-hub:' "$2" | cut -d: -f2-)
  [[ $("$REAL_PERL" -e 'print crypt($ARGV[0], $ARGV[1])' "$1" "$h") == "$h" ]]
}
check 'the hash is the printed REST password' 'hash_ok "$REST_PW" "$ht"'
check 'the env file is mode 600 and holds the piped repository password' '[[ $(stat -c %a "$envf") == 600 && $(< "$envf") == "RESTIC_REPOSITORY=/srv/orrery-copies/orrery-hub"$'"'"'\n'"'"'"RESTIC_PASSWORD=$REPO_PW" ]]'
check 'a piped repository password is not printed' '! grep -qF "$REPO_PW" "$T/out" "$T/err"'
for u in orrery-copies-rest.service orrery-copies-prune.service orrery-copies-prune.timer; do
  check "$u is written with the marker line first" '[[ $(head -n 1 "$unitdir/$u") == "# Managed by orrery deploy/setup-copy-target.sh" ]]'
done
rest=$unitdir/orrery-copies-rest.service prune=$unitdir/orrery-copies-prune.service timer=$unitdir/orrery-copies-prune.timer
check 'the REST unit listens on the address, append-only, private repos' 'grep -qx "ExecStart=/usr/local/bin/rest-server --append-only --private-repos --listen 100.64.1.2:8000 --path /srv/orrery-copies" "$rest"'
check 'the REST unit waits for tailscaled, retries without a limit, and is sandboxed' 'grep -qx "After=tailscaled.service network-online.target" "$rest" && grep -qx "Wants=network-online.target" "$rest" && grep -qx "StartLimitIntervalSec=0" "$rest" && grep -qx "Restart=on-failure" "$rest" && grep -qx "RestartSec=10s" "$rest" && grep -qx "User=orrery-copies" "$rest" && grep -qx "ProtectSystem=strict" "$rest" && grep -qx "ReadWritePaths=/srv/orrery-copies" "$rest" && grep -qx "ProtectHome=true" "$rest" && grep -qx "PrivateTmp=true" "$rest" && grep -qx "NoNewPrivileges=true" "$rest" && grep -qx "WantedBy=multi-user.target" "$rest"'
check 'the prune unit forgets and prunes, and checks on Sundays only, escaped for systemd' 'grep -qx "ExecStart=/usr/bin/restic forget --host orrery-hub --group-by host --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune" "$prune" && grep -qxF "ExecStartPost=/bin/sh -c '"'"'[ \"\$\$(date +%%u)\" = 7 ] && exec /usr/bin/restic check || true'"'"'" "$prune" && grep -qx "EnvironmentFile=/etc/orrery-copies.env" "$prune" && grep -qx "User=orrery-copies" "$prune" && grep -qx "Nice=10" "$prune" && grep -qx "IOSchedulingClass=idle" "$prune" && grep -qx "CacheDirectory=orrery-copies" "$prune" && grep -qx "Environment=RESTIC_CACHE_DIR=/var/cache/orrery-copies" "$prune"'
check 'the timer runs at 04:30, persistent' 'grep -qx "OnCalendar=\*-\*-\* 04:30" "$timer" && grep -qx "RandomizedDelaySec=15min" "$timer" && grep -qx "Persistent=true" "$timer" && grep -qx "WantedBy=timers.target" "$timer"'
check 'no unit file holds a password' '! grep -rqF -e "$REST_PW" -e "$REPO_PW" "$unitdir"'
check 'systemd is told to reload, then enable and start the service and the timer' 'grep -q "^systemctl daemon-reload$" "$F/calls" && grep -q "^systemctl enable --now orrery-copies-rest.service orrery-copies-prune.timer$" "$F/calls" && [[ $(count "^systemctl restart") == 0 ]]'
check 'the next steps name the address and the repository URL' 'grep -qF "RESTIC_REPOSITORY=rest:http://100.64.1.2:8000/orrery-hub/" "$T/out"'
check 'no password is in the argv of any fake' '! grep -qF -e "$REST_PW" -e "$REPO_PW" "$F/calls"'

# ---- A re-run changes nothing and prints no password.
sum() { cksum "$ht" "$envf" "$rest" "$prune" "$timer" "$R/usr/local/bin/rest-server"; }
before=$(sum)
: > "$F/calls"
run 100.64.1.2 '' && ok=1 || ok=0
check 'a re-run succeeds' '((ok))'
check 'a re-run keeps .htpasswd, the env file, the units and the binary' '[[ $(sum) == "$before" && $(wc -l < "$ht") == 1 ]]'
check 'a re-run prints no password' '! grep -qF -e "$REST_PW" -e "$REPO_PW" -e "Repository password" -e "REST password for" "$T/out" "$T/err"'
check 'a re-run downloads nothing and makes no user or subvolume' '[[ $(count "^curl") == 0 && $(count "^useradd") == 0 && $(count "^btrfs") == 0 ]]'
check 'a re-run does not restart the service' '[[ $(count "^systemctl restart") == 0 ]]'
: > "$F/calls"
run 100.64.9.9 '' && ok=1 || ok=0
check 'a new address rewrites only the REST unit, and restarts the running service' '((ok)) && grep -q -- "--listen 100.64.9.9:8000 " "$rest" && [[ $(count "^systemctl restart orrery-copies-rest.service$") == 1 ]]'

# ---- No piped password: a fresh one is made and printed once; a trace shows no password.
fresh
run 100.64.1.2 '' -x && ok=1 || ok=0
GEN_REST=$(secret 'REST password') GEN_REPO=$(secret 'Repository password')
check 'with nothing piped, both passwords are made, 32 characters each, printed once' '((ok)) && [[ $GEN_REST =~ ^[A-Za-z0-9]{32}$ && $GEN_REPO =~ ^[A-Za-z0-9]{32}$ && $GEN_REST != "$GEN_REPO" ]] && grep -qx "RESTIC_PASSWORD=$GEN_REPO" "$envf"'
check 'the repository password label says it must match the host and go in a password manager' 'grep -q "^Repository password.*same as the hub host.*password manager" "$T/out"'
check 'a bash -x trace holds no password' '[[ -s $T/err ]] && ! grep -qF -e "$GEN_REST" -e "$GEN_REPO" "$T/err" && ! grep -qF -e "$GEN_REST" -e "$GEN_REPO" "$F/calls"'
fresh
run 100.64.1.2 "$REPO_PW"$'\n' -x && ok=1 || ok=0
check 'a bash -x trace holds no piped password either' '((ok)) && [[ -s $T/err ]] && ! grep -qF -e "$REPO_PW" -e "$(secret "REST password")" "$T/err"'

# ---- Refusals, each before any change.
untouched() { [[ $(count "^pacman") == 0 && $(count "^useradd") == 0 && ! -e $R/usr/local/bin/rest-server && ! -e $envf && ! -e $R/srv/orrery-copies ]]; }
fresh
COPY_TARGET_REST_SHA256=$(printf '%064d' 0) run 100.64.1.2 '' && ok=1 || ok=0
check 'a bad checksum is refused, and nothing is installed or changed' '((! ok)) && grep -q "doesn.t match its pinned sha256" "$T/err" && untouched && [[ ! -d $unitdir ]]'
fresh
mkdir -p "$unitdir"
echo 'a unit made by hand' > "$unitdir/orrery-copies-prune.timer"
run 100.64.1.2 '' && ok=1 || ok=0
check 'a unit without the marker is refused before any change, and kept' '((! ok)) && grep -q "without the line" "$T/err" && untouched && [[ $(< "$unitdir/orrery-copies-prune.timer") == "a unit made by hand" ]] && [[ ! -e $unitdir/orrery-copies-rest.service ]]'
fresh
for bad in 999.1.1.1 100.1.2 abc 100.64.1.2:8000 '100.64.1.2 ' 01.2.3.4x; do
  run "$bad" '' && ok=1 || ok=0
  check "the address '$bad' is refused" '((! ok)) && grep -q "bad address" "$T/err" && untouched'
done
bash "$S" > "$T/out" 2> "$T/err" < /dev/null && ok=1 || ok=0
check 'no address prints the usage' '((! ok)) && grep -q "^usage:" "$T/err" && untouched'
touch "$F/not-root"
run 100.64.1.2 '' && ok=1 || ok=0
check 'a run that is not root is refused' '((! ok)) && grep -q "run it as root" "$T/err" && untouched'
fresh
run 100.64.1.2 'short' && ok=1 || ok=0
check 'a piped repository password that is too short is refused' '((! ok)) && grep -q "16 or more" "$T/err" && untouched'
fresh
mkdir -p "$R/srv" "$T/elsewhere"
ln -s "$T/elsewhere" "$R/srv/orrery-copies"
run 100.64.1.2 '' && ok=1 || ok=0
check 'a symlinked /srv/orrery-copies is refused' '((! ok)) && grep -q "is a symlink" "$T/err" && [[ $(count "^pacman") == 0 && $(count "^useradd") == 0 ]]'

# ---- Not on btrfs: a plain folder. And an existing .htpasswd user is kept.
fresh
echo ext4 > "$F/fstype"
run 100.64.1.2 '' && ok=1 || ok=0
check 'off btrfs, /srv/orrery-copies is a plain folder' '((ok)) && [[ -d $R/srv/orrery-copies && $(count "^btrfs") == 0 ]]'
fresh
mkdir -p "$R/srv/orrery-copies"
echo 'orrery-hub:$2b$12$existinghashexistinghashexistinghashexistinghashexistinghash' > "$R/srv/orrery-copies/.htpasswd"
run 100.64.1.2 '' && ok=1 || ok=0
check 'an .htpasswd that has orrery-hub is kept as it is, and no REST password is printed' '((ok)) && [[ $(wc -l < "$ht") == 1 ]] && grep -q "existinghash" "$ht" && ! grep -q "^REST password" "$T/out" && [[ $(stat -c %a "$ht") == 600 ]]'

exit $fail
