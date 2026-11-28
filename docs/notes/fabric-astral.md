# Create: Astral: Fabric 1.18.2 packs and the Fabric Mod

Status: design and build on `feat/fabric-astral`, 2026-11-28. Based on `main` at `a69ccd2` (production `hub-v2.25.0`, `web-v0.24.2`,
`mod-v1.5.0`). Slate card #582.

The owner wants to run Create: Astral, a Fabric 1.18.2 modpack, through orrery. Today the hub takes only Forge packs
(`library-entries.ts`: `LOADERS = ['forge']`) and the Mod exists only for Forge 1.7.10, so a Fabric server would have
no chat bridge, events, TPS, `/cmd` or Backups. This adds Fabric packs, a Fabric 1.18.2 build of the Mod, and a rule
that two servers share the host one at a time.

Contents: [Decisions](#decisions), [Measured](#measured), [Glossary](#glossary), [The hub](#the-hub),
[The Fabric Mod](#the-fabric-mod), [Backups](#backups), [Releases and CI](#releases-and-ci), [Trust](#trust),
[Tests](#tests), [By hand, the owner](#by-hand-the-owner), [Release](#release), [Out of scope](#out-of-scope).

---

## Decisions

| Question | Decision |
|---|---|
| Where it runs | The hub host, **one at a time** with GTNH (owner, 2026-11-28): GTNH keeps `-Xmx16G`, Create: Astral gets 6 GB, and only one of the two runs. |
| How "one at a time" holds | A server config key `oneAtATime: "<group>"`. The hub refuses to start a server's linked service (dashboard or Discord) while another server of the same group is up or starting, naming it: "Stop GTNH first: it shares the host one at a time with Create: Astral." A daily restart only restarts a running server, so it never starts the other one. At boot only one unit is enabled (by hand). |
| Mod features | Core parity (owner, 2026-11-28): chat both ways, join and leave, deaths, advancements (as `achievement`), status and `/list` (heartbeat with overall TPS and players), `/cmd` with captured output (late lines too), `/discord link` and `unlink`. Not now: per-dimension TPS (`dims` stays absent), quests. |
| Backups | FTB Backups 2, which the pack already ships (owner, 2026-11-28, once that was known; the first answer was "the Mod makes them"): see [Backups](#backups). |
| Protocol | No change: the Fabric Mod speaks protocol v1 exactly as the Forge one does, and sends no new message. |
| Where the code lives | `mod-fabric/`, its own Gradle build (Fabric Loom, Java 17), next to `mod/`. The Minecraft-free classes (`HubClient`, `CommandOutput`) are compiled from `mod/src` by both builds, so the connection code has one copy. |
| Versions | One Mod version line (`mod-v*`) for both builds; a release attaches `orrery-1.7.10-<v>.jar` and `orrery-1.18.2-<v>.jar`. The hub's Mod deploy already picks the jar by the pack's Minecraft version (`deploy-mod.ts`). |
| Loader detection | A pack zip with `mods/fabric-api-<version>+<mc>.jar` at its content root is `fabric` for `<mc>` (Create: Astral's launcher is a plain `server.jar`, so its name says nothing); else typed, as today. |
| Pack updates | While a pack or game update runs on one server of a group, the other is refused its start: the job stops its server and starts it again. A start just run counts as `activating` until systemd's next read (5 s), so two starts can't both slip in. A daily restart of a stopped server is already skipped (`RestartScheduler.schedule` refuses an offline one). |
| Start script | Create: Astral's `startmc.sh` loops with `while [ true ]; do`, which `LOOP` doesn't match today (`^while true`): `LOOP` learns `while [ true ]`, `while :` and `while true`. It runs `java` from `PATH` (the unit's Java link) and sets `-Xms6G -Xmx6G` (the memory edit matches). |
| Watchdog | A Backup is overdue only once someone played since the newest, for every server (today only for an Agent's): a server stopped for days under one at a time, or FTB Backups 2's "only after play", must not warn. |
| Mod's business logic | The root `CLAUDE.md` says the Mod has none; the Fabric Mod keeps that: it only reports FTB Backups 2's log lines, as the Forge Mod does ServerUtilities'. |

## Measured

The hub host, 2026-11-28: 23 GB RAM, 4 cores (aarch64), GTNH started with `-Xms6G -Xmx16G`; the library has
`temurin-25`, and `FEATURES = [8, 17, 21, 25]`. Create: Astral's server pack (CurseForge, v2.1.5): a 371 MB zip for
Fabric 1.18.2 with start scripts, Java 17, 6 to 8 GB recommended. Fabric toolchain on maven.fabricmc.net: Fabric API
`0.77.0+1.18.2` (the last for 1.18.2), Yarn `1.18.2+build.4`, Loom 1.16 and later on Gradle 9 (plugin
`net.fabricmc.fabric-loom-remap` for obfuscated versions such as 1.18.2).

## Glossary

`CONTEXT.md`'s **Pack** already says a pack version is for one Minecraft version and loader; the loader list grows
by `fabric`. New: **One at a time**: servers that share a host's memory, so the hub starts one only while the others
of its group are down. _Avoid_: exclusive, mutex.

## The hub

- `library-entries.ts`: `LOADERS = ['forge', 'fabric']`; `detect` learns Fabric (above). The library's dashboard form
  already takes a typed loader; its list gets `fabric`.
- New server (`pack-install.ts`) needs nothing new: it writes `config/orrery.cfg` (the Fabric Mod reads the same
  format), the Mod jar for the pack's Minecraft version, the memory edit and the runtime (Java 17 from the library).
- `config-servers.ts`: optional `oneAtATime` (1 to 32 of `[a-z0-9-]`); a group of one server is refused (pointless).
- `Services.act` (`services/services.ts`): a `start` or `restart` of a stopped server's linked service is refused
  (409, `OneAtATime`) while another server of its group is online, or its linked service is `active`, `activating`
  or `reloading`. A restart of a running server goes through (it was already the one running).
  Packs, restores and game updates start only what they stopped, so they pass the same check unchanged.
- The Discord `/restart` and the dashboard's Start show the refusal's text.

## The Fabric Mod

`mod-fabric/`: Fabric Loom (remap plugin), Minecraft 1.18.2, Yarn `1.18.2+build.4`, Fabric API `0.77.0+1.18.2`,
loader `>=0.14.0`, Java 17, `environment: server`. Package `io.github.edwardpratt.orrery`, mod id `orrery`.

| Wire message | Fabric hook |
|---|---|
| `started`, `stopping` | `ServerLifecycleEvents.SERVER_STARTED`, `SERVER_STOPPING`, and a JVM shutdown hook as the Forge Mod |
| `heartbeat` (`tps`, `players`) | `ServerTickEvents.END_SERVER_TICK`, ≥5 s apart; TPS from `MinecraftServer.lastTickLengths` |
| `join`, `leave` | `ServerPlayConnectionEvents.JOIN`, `DISCONNECT` |
| `chat` | a mixin on `ServerPlayNetworkHandler` (1.18.2's Fabric API has no chat event), only for plain chat, not commands |
| `death` | a mixin at `ServerPlayerEntity.onDeath`, with the vanilla death text |
| `achievement` | a mixin on `PlayerAdvancementTracker.grantCriterion`: an advancement done just now, with a display that announces to chat |
| `cmdResult`, `cmdLate` | `cmd` runs on the server thread as a console-level `ServerCommandSource` whose output feeds `CommandOutput` |
| `link`, `unlink`, `linkResult` | `/discord link <code>` and `/discord unlink`, through `CommandRegistrationCallback` |
| `backup` | FTB Backups 2's log lines (below) |
| `say` in | broadcast `[Discord] <author> message` (blue) or `[Dashboard]` (gold), as the Forge Mod |

Rules as `mod/CLAUDE.md`'s: `HubClient` never touches Minecraft; game state only on the server thread (inbound
drained in the tick); never block the tick on I/O.

Config: `config/orrery.cfg` in Forge's format (`S:hubHost=`, `I:hubPort=`, `S:serverId=`, `S:token=`), read by a small
parser; written by New server. The hello's `modVersion` is the jar's version (from the `mod-v*` tag), as
`release-rules.ts`' `version()` compares it for a Mod deploy's ok.

## Backups

FTB Backups 2 (`ftbbackups2-fabric-1.18.2-1.0.23`; read at its source, commit `0af8ce7b35` of FTBTeam/FTB-Backups-2,
the 1.0.23 version bump) makes them, in `backups/` under the server folder (`"backup_location": "."` is the default
`<server>/backups`):

- **Names**: `<year>-<month>-<day>_<hour>-<minute>-<second>.zip`, unpadded (`2026-11-28_9-5-3.zip`). The hub's
  `BACKUP_NAME` accepts this form beside ServerUtilities'; it sorts Backups by modification time already.
- **Layout**: entries relative to the server folder (`world/…`, from `level-name`), which `restore-backup.sh` takes (a `level.dat` in exactly one
  folder). Off-host copies take the folder as GTNH's (the unit's `ExecStart` needs it added: PR #234's note).
- **When**: its cron, only after play. A Config edit (by hand, from the dashboard) sets `"max_backups": 12` and
  `"backup_cron": "0 0 * * * ?"` (hourly) in `config/ftbbackups2.json`.
- **`/backup start`**: the hub's backup sends `cmd` `backup start`, FTB's own command: unchanged.
- **Telling**: the Fabric Mod's `BackupLogWatcher` (a log4j appender, as the Forge Mod's) turns FTB's "New backup
  created at … Took: …" into `backup` `{ ok: true, detail }`, and its "Failed to create backup…" or "An error occurred
  …" lines into `{ ok: false, detail }`.

## Releases and CI

- `.github/mod-jars.sh` names one jar per build dir: `mod/` (1.7.10) and `mod-fabric/` (1.18.2), each from its
  `gradle.properties`' `minecraftVersion`; `test-release.sh` covers two.
- `release.yml`'s mod job builds both (JDK 25 for `mod/`, which RFG needs; Loom's toolchain gets 17 for
  `mod-fabric/`), and attaches both jars.
- `ci.yml`: a `mod-fabric` job (build and tests), run when `mod-fabric/*` or the shared `mod/src` classes change
  (`.github/changes.sh` maps `mod-fabric/*` to `mod`).
- The Fabric build's version comes from the nearest `mod-v*` tag, as `mod/`'s does.

## Trust

- Inbound `say` text is cleaned as the Forge Mod does (`SayLine`'s rules: no `§` codes, control characters cut).
- `cmd` runs at console level, as today: the hub gates it (`servers.console`).
- The token stays in the 0600 `orrery.cfg`; the Mod never logs it.

## Tests

- `mod-fabric`: JUnit for the config parser and the FTB log lines; the shared `HubClient`/`CommandOutput` tests run
  from `mod/` as today.
- Hub: `detect` on a Fabric layout; `LOADERS`; `LOOP` on Create: Astral's script; FTB names in `listBackups`; the
  watchdog's played rule for a folder server; `oneAtATime` config checks; `Services` refusals and passes.
- `.github/test-release.sh`: two builds, two jars.
- Behaviour that needs a real server (the mixins, a backup on a running world, `/cmd` output) is the manual smoke
  below, not a test.

## By hand, the owner

0. After the hub, dashboard and Mod releases are deployed: New server needs a released `orrery-1.18.2` jar.
1. Add the Create: Astral server zip to the library (Library > Add, from its CurseForge URL or an upload), loader
   `fabric`, Minecraft 1.18.2 (read from the zip when it can).
2. Add Java 17 to the library's runtimes.
3. New server from it: id e.g. `astral`, memory 6G, Java 17; then the `add-server.sh` line it shows.
4. In `config.json`: `"oneAtATime": "oracle"` on both `gtnh` and `astral`; restart the hub.
5. `sudo systemctl disable astral.service` (only GTNH starts at boot), or the other way round. `add-server.sh`
   enables both units and starts neither.
6. Config edits on `config/ftbbackups2.json`: `max_backups` 12, `backup_cron` hourly. Copy Vinery's jar from the
   client into `mods/` as the pack's quickstart says (an Extra).
7. With off-host copies installed: add `/home/opc/orrery/servers/astral/backups` to `orrery-offhost-copy.service`'s
   `ExecStart`.
8. Smoke: stop GTNH, start Create: Astral from the dashboard; chat both ways, join, leave, a death, an advancement,
   `/cmd list`, `/discord link`, `/backup start` and its zip and notice, then a restore of it while stopped. Try to
   start GTNH while Astral runs: refused.

## Release

Hub minor (Fabric packs, FTB names, the played rule, `oneAtATime`), then a Mod minor (both jars, `orrery-1.18.2`
new). No dashboard change (its loader field is free text), no protocol change. Hub first.

Verified before release: the Fabric jar builds and its mixins are remapped; on a 1.18.2 dev server against a fake hub
the hello, `started`, the heartbeat, `say`, `cmd` with output (`/list`), `/cmd stop` and `stopping` all work, and
Mixin's audit loads the three mixin targets with no injection error. Not verified until the smoke: chat, deaths and
advancements with a real player, `/discord link`, FTB Backups 2 on the real pack, the Forge build (unchanged, run
by CI), and `release.yml` (first run at the Mod's tag).

## Out of scope

Per-dimension TPS and quests on Fabric; other Fabric Minecraft versions (each needs its own build); NeoForge or
modern Forge; a Minecraft server through an Agent.
