# Off-host copies of the hub host's backups

Status: built on `feat/offhost-copies`, 2026-11-28; not released or installed. Based on `main` at `a69ccd2`, production on `hub-v2.25.0`, `web-v0.24.2`,
`agent-v1.5.1`. Slate card #190.

Today every Backup sits on the same disk as the world it backs up, and so does `hub.db` with its nightly copies.
`backupMinFreeGB` warns about space and the watchdog notices a missing backup, but nothing leaves the host: if the
host dies, or its cloud account goes, the worlds and the hub's history go with it. This puts copies on another
machine, the **copy target**, and tells the owner when they stop arriving.

Contents: [Decisions](#decisions), [Measured](#measured), [Glossary](#glossary), [How it fits](#how-it-fits),
[The host](#the-host), [The copy target](#the-copy-target), [The hub](#the-hub), [Trust](#trust), [Tests](#tests),
[By hand, the owner](#by-hand-the-owner), [Release](#release), [Decisions for the owner](#decisions-for-the-owner),
[Out of scope](#out-of-scope).

---

## Decisions

| Question | Decision |
|---|---|
| Where to | The owner's always-on laptop on the tailnet, "for now; something else later" (owner, 2026-11-28). The destination is only `RESTIC_REPOSITORY` and its credentials in a root-only env file, so B2, R2 or S3 later is an edit there and a new repository, no code. |
| Tool | restic (owner, 2026-11-28): encrypted before it leaves the host, deduplicated, retention built in, a restore is one command. |
| How the hosts meet | They are on different tailnets. The owner shares the copy target into the hub's tailnet, with an ACL that lets the hub host reach port 8000 on it and nothing else (owner, 2026-11-28). The hub host pushes. |
| What is copied | Each Minecraft server's backup folder, the `hub.db` copies folder (`<root>/db-backups`: the nightly `VACUUM INTO` copies and the pre-deploy ones; never the live `hub.db`) and `config.json` (owner, 2026-11-28: it holds the server and Agent tokens; the repository is encrypted). Not `/etc/*.env` (root-only, and the job doesn't run as root), not `library/` (re-downloadable), not Factorio Saves (they live on the friend's Host: #108). |
| Who runs it | A systemd timer on the host, hourly, starting a oneshot unit. The hub doesn't start it, so no polkit change and no new hub-to-systemd path. A new Backup is copied within the hour. |
| Who may delete | Nobody from the host. The copy target's rest-server runs `--append-only`: the host can add snapshots, never remove or rewrite one. Retention (`forget --prune`) and `check` run on the copy target itself, against its local repository. |
| Retention | On the copy target: 7 daily, 4 weekly, 6 monthly snapshots, grouped by host only (`--group-by host`, so a path added to the unit later doesn't strand the old path set's snapshots). Each snapshot holds the whole Backup folder (12 zips), but the zips deduplicate: measured on 2026-11-28, 3.98 of the newest Backup's 4.17 GB are entries identical (name, size, compressed size) to a Backup 24 days older, and ServerUtilities deflates each entry alone, so restic's content-defined chunks match. The first copy is ~47 GB; each later Backup adds about its changed entries (~0.2 GB for those two). |
| How the hub knows | The job writes `<root>/offhost-copy.json` when it ends, with the last good copy's time and the failed runs in a row since. The hub reads it every 10 minutes and says in Discord's alerts channel when copies fail (from the third failed run in a row: one or two are the copy target asleep or rebooting) or the last good one is older than `maxAgeHours` (26 by default), once per change, and when it is fine again. `/backup status` and the daily summary show the last copy, and a failed try in between. |
| Restore proof | Staging is gone (hardening §11). The proof is a restore by hand on the copy target into a scratch folder: `unzip -t` on the Backup, `PRAGMA integrity_check` on the `hub.db` copy. It is a manual smoke, listed under [By hand](#by-hand-the-owner). |
| Versions | restic 0.19.1 on the host (aarch64, from restic's GitHub release, sha256 pinned; EPEL 8 has none), the copy target's own `restic` package, rest-server 0.14.0 (pinned; 0.15.0 is days old). The repository format is the same. |

## Measured

On the host, 2026-11-28: 12 Backups of ~4.2 GB (47 GB) in `/home/opc/GTNH/backups`, ServerUtilities' 30 min timer
with 12 kept; `db-backups` 336 MB; Oracle Linux 8.10 aarch64, SELinux enforcing, the Backups readable by `opc`.
The copy target: x86_64 Arch, btrfs with snapper on `/` (457 GB free), restic 0.20.0 packaged, no rest-server package,
no `htpasswd`; Perl's `crypt` makes bcrypt hashes (libxcrypt).

## Glossary

New in `CONTEXT.md`, under Backups:

- **Off-host copy**: the hub host's Backups, its database copies and its config, copied each hour to the copy target,
  where a lost host can be rebuilt from. _Avoid_: off-site backup, mirror, snapshot (restic's word, inside the job only).
- **Copy target**: the machine off-host copies go to. _Avoid_: backup server, remote.

## How it fits

```
host: orrery-offhost-copy.timer (hourly)
  -> orrery-offhost-copy.service (oneshot, User=opc, EnvironmentFile=/etc/orrery-offhost.env)
     -> deploy/offhost-copy.sh <root> <path>...
        -> restic backup --json ... (to rest:http://<target>:8000/orrery-hub/, append-only)
        -> <root>/offhost-copy.json
hub: OffhostCopy (hub/src/backups/offhost.ts) reads it every 10 min
     -> notices on target 'host' (Discord alerts), /backup status, daily summary
copy target: orrery-copies-rest.service (rest-server --append-only --private-repos, on its tailnet address)
             orrery-copies-prune.timer (daily forget --prune; weekly check)
```

## The host

`deploy/offhost-copy.sh <root> <path>...` (run by the unit, not by hand except for the first run):

- One run at a time: `flock -n <root>/offhost-copy.lock`; a second run exits 0 without touching the status file.
- `restic backup --json --host orrery-hub --tag orrery <path>...`, with `--exclude-caches`. Exit 0 is `ok`, 3 (some
  file unreadable, a snapshot was still made) is `partial`, 11 (the repository is locked: the copy target's prune or
  check runs) leaves the status file alone and exits 0, so the next hour copies and only a lock that never clears shows
  (as late); anything else is `failed`. A first run on a target with no
  repository fails with restic's exit 10 and says to run `restic init` (by hand, once: it needs the target's
  append-only server, which allows creating a repository).
- From restic's `summary` line: `snapshot_id` (8 characters kept), `data_added`, `total_bytes_processed`.
- Writes `<root>/offhost-copy.json` through a temp file and `mv`, mode 600:
  `{"outcome":"ok"|"partial"|"failed","started":<ms>,"finished":<ms>,"snapshot":"<8 hex>"|null,"added":<bytes>|null,"total":<bytes>|null,"lastOk":<ms>|null,"failures":<n>,"log":[<last 20 lines>]}`;
  `lastOk` and `failures` carry over from the previous file (a good copy sets them to its finish and 0).
- The log is restic's per-file errors (from its JSON) and then its stderr, with the repository (as `$RESTIC_REPOSITORY`,
  as the bare URL restic's network errors print, and its `host:port` and host), the REST user and the passwords
  replaced by `<repository>`, `<copy target>`, `<user>`, `<password>`, so the hub can show it. (The forms are from
  restic's Go errors; a real failure's text is checked in the first run by hand.)
- `nice` and `ionice -c3`; restic's cache in the unit's `CacheDirectory`.

`deploy/orrery-offhost-copy.service`: `Type=oneshot`, `User=opc`, `EnvironmentFile=/etc/orrery-offhost.env`
(root-only: `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `RESTIC_REST_USERNAME`, `RESTIC_REST_PASSWORD`), runs the script
from `/home/opc/orrery/current/deploy/` (as the deploy units do) with the root and the paths on its `ExecStart`,
`TimeoutStartSec=6h` (the first copy is ~47 GB over a home connection). No other unit names the env file:
`test-deploy.sh` checks that, as it does for the Factorio account's.

`deploy/orrery-offhost-copy.timer`: `OnCalendar=hourly`, `RandomizedDelaySec=10min`, `Persistent=true`.

## The copy target

`deploy/setup-copy-target.sh <tailnet-address>`, run as root on the copy target (Arch), idempotent:

- Creates the system user `orrery-copies` and the btrfs subvolume `/srv/orrery-copies` (its own subvolume, so the
  root's snapper snapshots don't keep pruned pack files), mode 700.
- Installs restic from the distribution and rest-server 0.14.0 from its GitHub release into `/usr/local/bin`, checked
  against a pinned sha256; a re-run with the same version downloads nothing.
- `/srv/orrery-copies/.htpasswd`: the user `orrery-hub` with a bcrypt hash of a fresh random password, written only
  when the file has no such user. The password is printed once, for the host's env file.
- `/etc/orrery-copies.env` (root-only): the repository's own password for the prune job, given on stdin or made
  fresh and printed once, kept on a re-run. A piped one must be 16 to 256 of `A-Za-z0-9+/=._~-` (systemd's env files
  read it); the host's `RESTIC_PASSWORD` is the same string.
- rest-server is downloaded and checked before anything changes, so a bad checksum leaves the machine as it was.
- Writes and enables `orrery-copies-rest.service` (rest-server `--append-only --private-repos --listen
  <tailnet-address>:8000 --path /srv/orrery-copies`, as `orrery-copies`, after `tailscaled`, with systemd's sandboxing)
  and `orrery-copies-prune.service` + `.timer` (daily: `restic forget --host orrery-hub --keep-daily 7 --keep-weekly 4
  --keep-monthly 6 --prune`; on Sundays also `restic check`), against the local path
  `/srv/orrery-copies/orrery-hub`, as `orrery-copies`.

## The hub

- Config: `integrations.host.offhostCopy` = `{ "status": "<root>/offhost-copy.json", "maxAgeHours": 26 }`, optional
  (absent: no watcher, nothing shown). `check-config` checks the path is absolute and `maxAgeHours` a positive number.
  It's part of the host integration (ADR 0002): it is about the hub's own Host.
- `hub/src/backups/offhost.ts`, `OffhostCopy`: reads and checks the file (an unreadable or malformed one counts as
  failed, with why); its state is `ok`, `failed` or `late` (no copy yet, or the last good one older than
  `maxAgeHours`). A `partial` copy counts as ok but says so. On each change it publishes a target notice on `host`
  (`offhostCopyFailed` with the first log line, `offhostCopyLate` with the hours, `offhostCopyOk` with the snapshot),
  problems at once on start, good only after a problem. `last()` for the formatters.
- `/backup status` and the daily summary get one line: "Off-host copy: 2 h ago, 120 MB added (a1b2c3d4)", or the
  failure or the lateness.
- `GET /api/servers/:id` carries it in `backups.offhost` (the same `BackupsAnswer`), so the dashboard can show it
  later; it shows nothing yet (nor host notices today).
- The copy target's prune and check report to nobody but its own journal (`journalctl -u orrery-copies-prune`): the
  hub can't see that machine. A failing prune shows on the hub only when copies start failing for lack of space.

## Trust

- The host can add copies, not delete or rewrite them (append-only, private repos: the `orrery-hub` user reaches only
  `/orrery-hub/`). A taken-over host can read the copies (it holds the repository password), but it already holds
  the originals.
- The copy target never connects to the host. The tailnet ACL lets the hub host reach the copy target's port 8000 only;
  the friend's Host, in the same tailnet, gets nothing.
- Credentials are in env vars, never in the repository URL or on a command line, and never in the status file.
- The repository password must live off the host too (the prune job's env on the copy target, and the owner's password
  manager), or the copies are unreadable in exactly the case they are for.
- Plain HTTP inside the tailnet: WireGuard encrypts the link, and restic the data.

## Tests

- `deploy/test-offhost-copy.sh`: a fake `restic` (JSON summary, exits 0, 3, 1, 10, a slow run for the lock) and fake
  `nice`/`ionice`; checks the status file for each outcome, the redaction, the lock, mode 600, and the paths passed.
- `deploy/test-setup-copy-target.sh`: fakes for `pacman`, `curl`, `btrfs`, `useradd`, `systemctl` and `perl`'s hash
  under a throwaway root; checks the checksum refusal, the htpasswd kept on a re-run, the units' contents, no password
  in any unit file.
- `test-deploy.sh`'s env file check also covers `/etc/orrery-offhost.env`.
- Hub: `test/backups/offhost.test.ts` (each state and change, malformed files, notices once), the formatters' tests,
  config checks.

## By hand, the owner

1. Tailscale: share the copy target into the hub's tailnet; ACL: the hub host to the copy target's port 8000 only.
   Check from the hub host: `tailscale ping <the copy target's tailnet address>` answers.
2. On the copy target: `sudo bash deploy/setup-copy-target.sh <its tailnet address>`; keep the two passwords it prints
   (the REST one goes to the host; the repository one also into your password manager).
3. On the host: install restic 0.19.1 (the commands are in `orrery-offhost-copy.service`'s header), write
   `/etc/orrery-offhost.env` (root, 600), `restic init` once as `opc` with that env, install and enable the timer.
4. Run it once: `sudo systemctl start orrery-offhost-copy.service`, then `cat /home/opc/orrery/offhost-copy.json`.
5. Add `integrations.host.offhostCopy` to `config.json`, `pnpm run check-config`, restart the hub; `/backup status`
   shows the copy.
6. Restore proof on the copy target: `restic -r /srv/orrery-copies/orrery-hub restore latest --target /tmp/restore
   --include <one Backup> --include <one hub-*.db>`, then `unzip -tq` on the zip and `sqlite3 <db> 'PRAGMA
   integrity_check'`. Not verified until this is done.

## Release

A hub minor (new config, notices, formatters). The deploy files ship with it; nothing changes until the owner installs
them. No protocol, dashboard, Agent or Mod change.

## Decisions for the owner

Defaults taken, each easy to change later: hourly copies; 26 h before "late"; 7 daily, 4 weekly, 6 monthly kept;
`config.json` included.

## Out of scope

Factorio Saves (#108, which brings them to the hub, after which they are copied too); a dashboard view; a second
copy target in the cloud ("later"); copying `library/` or the runtimes; the copy target's own backups.
