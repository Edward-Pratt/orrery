#!/usr/bin/env bash
# Sets up the copy target for orrery's off-host copies (docs/notes/offhost-copies.md): a rest-server in append-only
# mode that the hub host pushes restic copies to over the tailnet, and a daily prune and weekly check of those copies
# on this machine. Run it as root on the copy target, an Arch x86_64 machine on the tailnet, with its tailnet address:
#   sudo bash deploy/setup-copy-target.sh 100.x.y.z
# To give the repository password you already use on the hub host, pipe it in (it is read from stdin only when
# /etc/orrery-copies.env doesn't exist yet; else a new one is made):
#   printf '%s\n' "$RESTIC_PASSWORD" | sudo bash deploy/setup-copy-target.sh 100.x.y.z
#
# It touches only: the restic package (pacman -S --needed); /usr/local/bin/rest-server (0.14.0, from its GitHub
# release, checked against a pinned sha256 before anything changes); the system user and group orrery-copies;
# /srv/orrery-copies (a btrfs subvolume of its own when /srv is on btrfs, so the root's snapper snapshots don't keep
# pruned data) and its .htpasswd; /etc/orrery-copies.env; /etc/systemd/system/orrery-copies-rest.service,
# orrery-copies-prune.service and orrery-copies-prune.timer, enabled and started.
# It never: changes tailscale, the firewall or snapper's configuration; deletes or rewrites any copy or other data;
# touches a file it didn't write (a unit without the "Managed by" line is refused, before any change); puts a password
# in an argv, a unit file or a trace (bash -x).
#
# Safe to run again. The binary is downloaded only when the installed one isn't 0.14.0. The REST password (user
# orrery-hub, bcrypt in .htpasswd) and the repository password (/etc/orrery-copies.env) are made once and shown once,
# on the terminal, when they are made: keep the REST one for the hub host's /etc/orrery-offhost.env, and the repository
# one in your password manager as well (without it the copies can't be read). A re-run keeps both and prints neither.
# The units are rewritten only when they differ; the REST service restarts when its unit or binary changed.
# SETUP_ROOT, and COPY_TARGET_REST_SHA256 (honoured only when SETUP_ROOT is set), exist for deploy/test-setup-copy-target.sh
# only: SETUP_ROOT prefixes every path the script reads or writes (/etc, /srv, /usr/local); the files it writes still
# name the real paths.
set -euo pipefail
{ set +x; } 2> /dev/null # the passwords pass through variables: never in a trace (bash -x)
die() { echo "setup-copy-target: $*" >&2; exit 1; }
umask 077

[[ $# == 1 ]] || { echo "usage: $0 <tailnet-ipv4>" >&2; exit 2; }
addr=$1
octet='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
[[ $addr =~ ^$octet\.$octet\.$octet\.$octet$ ]] || die "bad address: $addr (want this machine's tailnet IPv4, like 100.x.y.z)"

R=${SETUP_ROOT:-}
MARKER='Managed by orrery deploy/setup-copy-target.sh'
REST_VERSION=0.14.0
REST_URL=https://github.com/restic/rest-server/releases/download/v$REST_VERSION/rest-server_${REST_VERSION}_linux_amd64.tar.gz
REST_SHA256=4c9c95bc079a0334e81fad379b19dc5c3353c71c2c88d652cafce2081c2b1c66
if [[ -n $R && -n ${COPY_TARGET_REST_SHA256:-} ]]; then REST_SHA256=$COPY_TARGET_REST_SHA256; fi
etc=$R/etc srv=$R/srv/orrery-copies rest_bin=$R/usr/local/bin/rest-server
units=("$etc/systemd/system/orrery-copies-rest.service" "$etc/systemd/system/orrery-copies-prune.service"
  "$etc/systemd/system/orrery-copies-prune.timer")
env_file=$etc/orrery-copies.env ht=$srv/.htpasswd

# managed <file>: missing, or carrying the marker line in its first lines.
managed() { [[ ! -e $1 ]] || grep -qF "$MARKER" < <(head -n 3 -- "$1"); }
# rand <length> <charset>: random characters from /dev/urandom.
rand() {
  local s
  s=$(LC_ALL=C tr -dc "$2" < <(head -c 8192 /dev/urandom))
  ((${#s} >= $1)) || die "can't make a random string"
  printf '%s' "${s:0:$1}"
}
# show_secret <label> <value>: on the terminal, once, when the secret is made.
show_secret() { printf '\n%s\n    %s\n\n' "$1" "$2"; }

# ---- 1. Preflight: every refusal before any change.
[[ $(id -u) == 0 ]] || die "run it as root: sudo bash $0 $addr"
[[ $(uname -m) == x86_64 ]] || die "this is for x86_64 (uname -m says $(uname -m)): rest-server's amd64 build"
command -v pacman > /dev/null || die "no pacman: this is for Arch"
for f in "${units[@]}"; do
  managed "$f" || die "${f#"$R"} exists without the line \"$MARKER\": it isn't this script's, so move it away first"
done
[[ ! -L $srv ]] || die "/srv/orrery-copies is a symlink: this script writes there only through a real folder"
if ! getent passwd orrery-copies > /dev/null && getent group orrery-copies > /dev/null; then
  die "a group orrery-copies exists without the user orrery-copies: this script makes both, so remove or rename the group first"
fi
# The repository password, when the env file is still to be made: piped in, or made fresh further down.
repo_pw='' repo_pw_given=0
if [[ ! -e $env_file && ! -t 0 ]]; then
  IFS= read -r repo_pw || true
  if [[ -n $repo_pw ]]; then
    [[ $repo_pw =~ ^[A-Za-z0-9+/=._~-]{16,256}$ ]] ||
      die "the repository password on stdin must be 16 or more plain characters (letters, digits and + / = . _ ~ -), as systemd's env files read them"
    repo_pw_given=1
  fi
fi

# ---- 2. rest-server: downloaded and checked now, before anything changes; installed in section 4.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
need_rest=1
if [[ -x $rest_bin ]]; then
  out=$("$rest_bin" --version 2>&1) || out=''
  if [[ $out == *"$REST_VERSION"* ]]; then need_rest=0; fi
fi
member=''
if ((need_rest)); then
  curl -q --proto =https --proto-redir =https -fsSL -o "$tmp/rest-server.tar.gz" "$REST_URL" || die "can't download $REST_URL"
  printf '%s  rest-server.tar.gz\n' "$REST_SHA256" | (cd "$tmp" && sha256sum -c --status) ||
    die "the download of rest-server $REST_VERSION doesn't match its pinned sha256: nothing was changed"
  while IFS= read -r m; do
    if [[ ${m##*/} == rest-server && $m != /* && $m != *..* ]]; then member=$m; fi
  done < <(tar -tzf "$tmp/rest-server.tar.gz")
  [[ -n $member ]] || die "the rest-server archive holds no rest-server file"
  mkdir "$tmp/x"
  tar -xzf "$tmp/rest-server.tar.gz" --no-same-owner -C "$tmp/x" -- "$member"
  [[ -f $tmp/x/$member && ! -L $tmp/x/$member ]] || die "the archive's $member isn't a plain file"
fi

# ---- 3. Packages: restic from the distribution, only when missing (no -y, no upgrade).
pacman -S --needed --noconfirm restic

# put <file> <mode>: stdin into <file> (root's own folders only), only when it differs, through a new temp file in
# its folder and a rename. Sets changed=1 when it wrote.
changed=0
put() {
  local new tmpf
  new=$(cat)
  if [[ -f $1 && ! -L $1 && $(< "$1") == "$new" ]]; then return 0; fi
  tmpf=$(mktemp "$(dirname -- "$1")/.${1##*/}.XXXXXX")
  printf '%s\n' "$new" > "$tmpf"
  chmod "$2" "$tmpf"
  mv -T "$tmpf" "$1"
  changed=1
  echo "wrote ${1#"$R"}"
}
# put_managed <file> <mode>: put, for the unit files: never over one without the marker.
put_managed() {
  managed "$1" || die "${1#"$R"} exists without the line \"$MARKER\": not overwriting it"
  put "$@"
}

# ---- 4. The binary, the user and the folder.
rest_changed=0
if ((need_rest)); then
  install -d -m 755 "$(dirname -- "$rest_bin")"
  install -m 755 "$tmp/x/$member" "$rest_bin.new"
  mv -T "$rest_bin.new" "$rest_bin"
  rest_changed=1
  echo "installed rest-server $REST_VERSION in ${rest_bin#"$R"}"
else
  echo "kept rest-server $REST_VERSION"
fi
getent passwd orrery-copies > /dev/null ||
  useradd --system --user-group --home-dir /srv/orrery-copies --shell /usr/bin/nologin orrery-copies
[[ -d $R/srv ]] || install -d -m 755 "$R/srv"
if [[ ! -e $srv ]]; then
  fstype=$(findmnt -no FSTYPE -T "$R/srv") || fstype=''
  if [[ $fstype == btrfs ]]; then btrfs subvolume create "$srv"; else mkdir "$srv"; fi
fi
chown orrery-copies:orrery-copies "$srv"
chmod 700 "$srv"

# ---- 5. The REST user orrery-hub: a bcrypt hash of a fresh random password, only when .htpasswd has none. The
# password reaches perl through stdin, never an argv; the salt (22 characters of bcrypt's alphabet) isn't secret.
if ! { [[ -f $ht ]] && grep -q '^orrery-hub:' "$ht"; }; then
  rest_pw=$(rand 32 A-Za-z0-9)
  salt=$(rand 22 './A-Za-z0-9')
  hash=$(perl -e 'my $p = <STDIN>; chomp $p; print crypt($p, q($2b$12$) . $ARGV[0])' "$salt" <<< "$rest_pw")
  [[ $hash =~ ^\$2b\$12\$[./A-Za-z0-9]{53}$ ]] || die "can't make a bcrypt hash with perl's crypt"
  [[ -e $ht ]] || : > "$ht"
  printf 'orrery-hub:%s\n' "$hash" >> "$ht"
  show_secret "REST password for the hub host's RESTIC_REST_PASSWORD (user orrery-hub; shown once):" "$rest_pw"
  echo "wrote ${ht#"$R"}"
fi
chown orrery-copies:orrery-copies "$ht"
chmod 600 "$ht"

# ---- 6. The repository password, for the prune job: only when /etc/orrery-copies.env is missing.
if [[ ! -e $env_file ]]; then
  [[ -d $etc ]] || install -d -m 755 "$etc"
  if ((repo_pw_given)); then
    echo "using the repository password from stdin"
  else
    repo_pw=$(rand 32 A-Za-z0-9)
    show_secret "Repository password (RESTIC_PASSWORD; shown once): it must be the same as the hub host's RESTIC_PASSWORD. Keep it in a password manager too:" "$repo_pw"
  fi
  put "$env_file" 600 << EOF
RESTIC_REPOSITORY=/srv/orrery-copies/orrery-hub
RESTIC_PASSWORD=$repo_pw
EOF
fi

# ---- 7. Units.
[[ -d $etc/systemd/system ]] || install -d -m 755 "$etc/systemd/system"
rest_unit=$(
  cat << 'EOF'
# Managed by orrery deploy/setup-copy-target.sh
[Unit]
Description=orrery copy target: rest-server, append-only, for the hub host's restic copies
After=tailscaled.service network-online.target
Wants=network-online.target
# Binding to the tailnet address can fail at boot before tailscaled has it: try again, for as long as it takes.
StartLimitIntervalSec=0

[Service]
User=orrery-copies
ExecStart=/usr/local/bin/rest-server --append-only --private-repos --listen @ADDR@:8000 --path /srv/orrery-copies
Restart=on-failure
RestartSec=10s
ProtectSystem=strict
ReadWritePaths=/srv/orrery-copies
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
)
changed=0
put_managed "${units[0]}" 644 <<< "${rest_unit//@ADDR@/$addr}"
((changed == 0)) || rest_changed=1
# The weekly check is a Sunday-only ExecStartPost; systemd needs $$ for a literal $ and %% for a literal %.
put_managed "${units[1]}" 644 << 'EOF'
# Managed by orrery deploy/setup-copy-target.sh
[Unit]
Description=orrery copy target: forget old copies and prune, and check on Sundays

[Service]
Type=oneshot
User=orrery-copies
EnvironmentFile=/etc/orrery-copies.env
Environment=RESTIC_CACHE_DIR=/var/cache/orrery-copies
CacheDirectory=orrery-copies
Nice=10
IOSchedulingClass=idle
ProtectSystem=strict
ReadWritePaths=/srv/orrery-copies
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
ExecStart=/usr/bin/restic forget --host orrery-hub --group-by host --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
ExecStartPost=/bin/sh -c '[ "$$(date +%%u)" = 7 ] && exec /usr/bin/restic check || true'
EOF
put_managed "${units[2]}" 644 << 'EOF'
# Managed by orrery deploy/setup-copy-target.sh
[Unit]
Description=orrery copy target: daily prune

[Timer]
OnCalendar=*-*-* 04:30
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
EOF

# ---- 8. Start. The REST service restarts only when it was running and its unit or binary changed.
was_active=0
systemctl is-active --quiet orrery-copies-rest.service && was_active=1
systemctl daemon-reload
systemctl enable --now orrery-copies-rest.service orrery-copies-prune.timer
if ((rest_changed && was_active)); then systemctl restart orrery-copies-rest.service; fi

cat << EOF

done. Next, on the hub host: /etc/orrery-offhost.env (root, mode 600) gets
  RESTIC_REPOSITORY=rest:http://$addr:8000/orrery-hub/
  RESTIC_REST_USERNAME=orrery-hub
  RESTIC_REST_PASSWORD=<the REST password shown above on the first run>
  RESTIC_PASSWORD=<the repository password: the same as /etc/orrery-copies.env here>
then run \`restic init\` there once, as the user of orrery-offhost-copy.service, with that file's variables set.
EOF
