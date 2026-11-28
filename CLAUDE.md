# orrery

A hub for everything its owner runs or ships (game servers first); today a Discord bridge for GT: New Horizons
(MC 1.7.10) servers, and a Factorio 2.1 server run through an Agent. Independent parts in one repo:

- `hub/` — Node/TypeScript Discord bot and the "brain". See `hub/CLAUDE.md`.
- `mod/` — server-side Forge 1.7.10 mod, a thin adapter. See `mod/CLAUDE.md`.
- `mod-fabric/` — the same Mod for Fabric 1.18.2 (Create: Astral), sharing `mod/`'s connection classes. See `mod-fabric/CLAUDE.md`.
- `agent/` — Node/TypeScript service on a remote Host that dials out to the hub and runs that Host's Factorio server. See `agent/CLAUDE.md`.
- `web/` — the dashboard, an Angular app talking only to the hub's HTTP API. See `web/CLAUDE.md`.
- `factorio/` — the Factorio mod `orrery`, control-only Lua, published on the mod portal. See `factorio/CLAUDE.md`.
- `android/` — the Android App (`run.orrery`), Kotlin and Compose, a client of the hub's HTTP API only, released as a signed
  APK. See `android/CLAUDE.md` and `docs/notes/android-app.md`.
- `deploy/` — systemd units, polkit rules, the `Caddyfile` and the scripts for the production host and an
  Agent's Host, each script with its test. See `deploy/CLAUDE.md`. **Keep `orrery-hub.rules`' `UNITS` in sync with
  `integrations.systemd`** (its exceptions are listed there).
- `docs/protocol.md` — the wire protocol (living, authoritative).
- `docs/notes/` — designs and build plans, one Markdown file per piece of work, in whatever shape fits it (no
  `/to-spec` or `/to-tickets`, no GitHub-issue specs). Releases up to Packs v2 were specced as GitHub issues, which
  stay as history; `docs/archive/` holds the v1–v1.3 specs and plans (deprecated, history only).
- `docs/ROADMAP.md` — planned releases, linking each to its notes (older ones to their spec issue); update it when a
  release ships or scope moves.

Nothing builds at the root: run pnpm in `hub/`, `web/` and `agent/` (each pins its version in `packageManager`), Gradle in `mod/`, `mod-fabric/` and `android/`.

## Architecture rules

- The hub owns all state. **Integrations** are built in and switched on by their section under `integrations` in
  `config.json`; none is required (`docs/adr/0002`, `CONTEXT.md`). Today: `minecraft`, `agents`, `discord`, `web`, `checks`, `host`, `systemd` and `github`. Packs need no section of their own: a
  server with a `dir`, a linked service (`systemd`) and a Mod token (`minecraft`) has one. The hub's host needs `unzip`
  for them (and for `restore-backup.sh`), and `tar` for the library's Java runtimes.
- **Minecraft integration** = a mod port and a token per server. Mods connect **out** to the hub (TCP
  `127.0.0.1:25580`, newline-delimited JSON, protocol v1). Off: no port is opened. The socket stays in `ServerHub`.
- **Agents integration** = the Agent port (`integrations.agents.listen`, the hub's tailnet address) and an Agent per
  remote Host, each running one factorio server. Agents dial **out** to it; `Agents` (`hub/src/agents/agents.ts`) checks the
  peer address before reading a byte and hands each Agent's game connection to `ServerHub`. Off: no Agent port.
- **Discord integration** = the bot, a frontend. Frontends (Discord, and the dashboard through the web API) only call the public
  API of `ServerHub` (`hub/src/servers/servers.ts`), `RestartScheduler`, `Stats` (`hub/src/stats/stats.ts`), `LiveFeed`
  (`hub/src/stats/live.ts`, numbered events with replay) and the hub-core modules of the host, checks and services
  (`Hosts`, `Agents`, `Checks`, `Services`, `Restores`, `Deploys`, `Packs`, `Uploads`, `Library`; the bot also reads
  `Users.byDiscordId` for its admin commands, `hub/src/discord/admin.ts`); they never talk to mods, systemd or the database directly. Off: no bot and no `DISCORD_TOKEN` needed; everything else still runs.
- **Web integration** = the HTTP API (Hono, `127.0.0.1`, under `/api`) for the dashboard, with local Users (`hub/src/users/`:
  passwords, Roles of Permissions, per-server Grants, invites; `docs/adr/0005`; no bot needed), each route's permission in
  `hub/src/web/permit.ts`, and SQLite sessions (`hub/src/web/auth.ts`). Same frontend rule as Discord, plus `Users`, `Roles`
  and its own session rows in `Db`. Off: no HTTP port. The first owner: `pnpm users invite <name>` on the host.
- `hub/src/start.ts` (`startHub`) wires the hub from config; `index.ts` only builds the real outside world.
- The mod has no business logic and no Discord knowledge. The Factorio mod is the same, and talks only to its
  server's Agent (events out over local UDP, commands in over RCON), never to the hub.

## Changing the wire protocol

Protocol lives in four places that must change together:
1. `hub/src/protocol.ts` (`SCHEMAS` validation; the message types are in `hub/src/types.ts`),
2. the mods (`HubClient.java` hello, shared by both builds; `GameEvents.java` and `mod-fabric`'s `FabricEvents.java` messages) and the Agent (`agent/src`: it imports the hub's types
   with `import type` only, and `wire.ts` keeps copies of `PROTOCOL_VERSION`, `LIMITS` and `NODE_RELEASE` that
   `agent/test/wire.test.ts` checks against `protocol.ts`),
3. for game-connection messages the Factorio mod produces, `factorio/control.lua` and its UDP table in
   `factorio/CLAUDE.md` (the Agent turns those datagrams into the messages),
4. `docs/protocol.md`.
Bump `PROTOCOL_VERSION` (and the mod's hello `protocol`, and the Agent's copy) for any incompatible change.
`agentHello.protocol` is the same `PROTOCOL_VERSION`, accepted in the same range (`docs/adr/0004`).
The hub accepts `MIN_PROTOCOL..PROTOCOL_VERSION` (`protocol.ts`). Policy: keep the previous version supported, so
raise `MIN_PROTOCOL` only one release after a bump.

## Verify before claiming done

```bash
cd hub && pnpm test && pnpm run typecheck && pnpm lint
cd mod && ./gradlew spotlessApply build   # runs JUnit tests too
cd mod-fabric && ./gradlew build          # the Fabric 1.18.2 Mod (needs a JDK 21 for its toolchain); JUnit too
cd android && ./gradlew testDebugUnitTest lintDebug assembleDebug # the App (JDK 21, ANDROID_HOME at an SDK)
cd web && pnpm test && pnpm run build && pnpm lint # the build also type-checks against the hub's API types
cd agent && pnpm test && pnpm run typecheck && pnpm lint # the typecheck and lint also cover the hub's types it imports
bash deploy/test-restore-backup.sh        # needs zip and unzip
bash deploy/test-install-web.sh
bash deploy/test-deploy.sh                # deploy-hub.sh and deploy-web.sh, with fake systemctl, pnpm and gh
bash deploy/test-add-server.sh            # with fake systemctl, runuser and SELinux tools; the config check is real
bash deploy/test-setup-agent-host.sh      # the agent Host's setup, with fake dnf, podman, Quadlet, systemctl, curl and more (needs jq)
bash deploy/test-deploy-agent.sh          # deploy-agent.sh, with fake curl, systemctl (playing the agent) and id
bash deploy/test-offhost-copy.sh          # offhost-copy.sh, with a fake restic (needs jq)
bash deploy/test-setup-copy-target.sh     # the copy target's setup, with fake pacman, curl, btrfs, useradd and systemctl
bash .github/test-changes.sh              # which parts CI runs (.github/changes.sh)
bash .github/test-release.sh              # the release script against a throwaway repo, mod-jars.sh, agent-tarball.sh, factorio-zip.sh, factorio-publish.sh and release-gate.sh (needs zip, unzip and jq)
bash .github/test-check-file-length.sh    # the check below, in a throwaway repo
bash .github/check-file-length main     # no source file the branch changed is over 300 lines, or it says why: `modular-exempt: <reason>` in the first 10 lines
```

No source file is over 300 lines unless it says why (`modular-exempt: <reason>`), and `check-file-length` fails CI on
any changed one that doesn't, even one that shrank. Touching a file near the cap, move the part being changed into its
own module first, then change it.

Behaviour that needs a real server (event hooks, command capture) can only be checked by the manual
smoke test in the release's notes (older releases: their tickets) — say so rather than claiming it works.

## Releases

Hub, mod, dashboard, agent, Factorio mod and Android App are versioned separately (`docs/adr/0001`), each by its own tag. Cut one
with `.github/release.sh <hub|mod|web|agent|factorio|android> <major|minor|patch>` from an up-to-date, clean `main`. Never
delete or move a tag; fix a failed release forward with the next patch. When a change ships in several parts,
release them in this order, each in place before the next: hub, dashboard, agent, Factorio mod, Android App. What the release
workflow builds, how each part deploys, what still needs a hand, and the by-hand steps for the Factorio server are in
`docs/RELEASING.md`.

## Secrets

`hub/config.json` (server tokens, IDs) and `.env` (`DISCORD_TOKEN`) are git-ignored. Never commit them.
`GITHUB_TOKEN` (with `integrations.github`, and for the library's Actions artifacts: a fine-grained token with read access to the repo's contents and Actions) lives in
the root-only `/etc/orrery.env` on the host, read by the hub and its deploy units.
`FACTORIO_USERNAME` and `FACTORIO_TOKEN` (the owner's factorio.com account: a game update asks `mods.factorio.com` with them
for each mod's signed download link, and the links sent to the Agent carry no credential, only `secure`; without both
the hub warns at start, the catalog still answers, and every game update is refused (409), naming the file) live in the
root-only `/etc/orrery-factorio-account.env`, read by `orrery-hub.service` alone through its
`EnvironmentFile=-/etc/orrery-factorio-account.env` (the leading `-`: a hub without the file starts; `test-deploy.sh` checks
that no other unit names it): the deploy units load `/etc/orrery.env`, and their `pnpm install` must never see the account.
Never commit them or put them in `config.json`. The App's release key is four GitHub repo secrets, read only by
`release.yml`'s android job: `ANDROID_KEYSTORE` (the keystore, base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and
`ANDROID_KEY_PASSWORD`; `GOOGLE_SERVICES_JSON` (the Firebase project's Android client config, which names the project:
the repo is public) is written into `android/app/` by CI and the release job. **Keep an offline copy of the keystore**: if it is lost, no later APK installs over the old one
(Android refuses a different signature). `FCM_SERVICE_ACCOUNT` (the Firebase service account's key, its JSON in base64,
for the Android App's push with `integrations.web.push`) lives in the root-only `/etc/orrery-fcm.env`, read the same way by
`orrery-hub.service` alone (`EnvironmentFile=-`; `test-deploy.sh` checks no other unit names it); the hub sends Google only
the JWT it signs, never the key, and logs none of it. `FACTORIO_API_KEY` (the mod portal, with "Publish Mods" and "Upload Mods") is a GitHub repo secret, read only by
`release.yml`'s portal step.
On an Agent's Host, setup writes the root-only `/etc/orrery-agent.env` (`ORRERY_AGENT_TOKEN`, the Agent's token from the hub's
`config.json`; read by `orrery-agent.service`) and `/etc/orrery-factorio.env` (`RCON_PASSWORD`; read by the Agent's unit and the
container). The friend's machine holds them; the owner never sees them. Setup also writes a random `game_password` into
`/srv/factorio/config/server-settings.json` (kept on a re-run; its saved default in `/usr/local/lib/orrery/defaults/` is
root-only) and shows it only in `/srv/factorio/first-boot.txt` (factorio's, mode 600), for the friend to share with the players;
the owner sees it there too, as the friend sends that file.
Off-host copies (`docs/notes/offhost-copies.md`): the root-only `/etc/orrery-offhost.env` on the hub host (`RESTIC_REPOSITORY`,
`RESTIC_PASSWORD`, `RESTIC_REST_USERNAME`, `RESTIC_REST_PASSWORD`) is read by `orrery-offhost-copy.service` alone (`test-deploy.sh`
checks that no other unit names it); the copy target's root-only `/etc/orrery-copies.env` holds the same repository password for
its prune job, and `.htpasswd` the REST user's bcrypt hash. The repository password is kept off the hub host too (the owner's
password manager), or a lost host's copies can't be read. Never in `config.json`, a URL or a command line.

## Issues and domain docs

- Bugs and loose tasks are GitHub issues on `Edward-Pratt/orrery` (via `gh`). Designs are not: they go in `docs/notes/`.
- `CONTEXT.md` is the glossary: name things with its terms, and avoid the words it lists under _Avoid_.
- `docs/adr/` holds the decisions. When a change contradicts an ADR, say so explicitly and update or supersede it,
  rather than silently overriding it.
