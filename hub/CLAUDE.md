# hub (orrery-hub)

Node 24+ (tested on 24.21 and 26.9) + TypeScript + discord.js 14. Node runs `.ts` directly (type stripping) — there is no build step.

```bash
pnpm test           # node --test --test-timeout=30000 "test/**/*.test.ts": a test still running after 30 s fails, named
pnpm run typecheck  # tsc, noEmit
pnpm lint           # oxlint, type-aware (.oxlintrc.json): promises nobody awaits or a void callback drops
pnpm check-config   # validates ./config.json (or -- <path>) offline; same rules as startup
pnpm samples        # rewrites test/fixtures/api-samples.json, the Android App's API contract, from test/api-samples.ts
pnpm users invite <name> [config]   # the break-glass invite: a new name becomes an owner, an existing one a reset; prints the link
pnpm start          # node src/index.ts; reads ./config.json (or argv[2]), env DISCORD_TOKEN (only with integrations.discord),
                    # GITHUB_TOKEN (with integrations.github; also lets the library fetch Actions artifacts),
                    # FACTORIO_USERNAME and FACTORIO_TOKEN (optional, for game updates' mod links; without both, a warning, and every game update is refused: each has `orrery`, a portal mod)
                    # FCM_SERVICE_ACCOUNT (optional, the App's push with integrations.web.push; without it, a warning, and no push)
```

## TypeScript constraints (type stripping)

- Erasable syntax only: no `enum`, `namespace`, or constructor parameter properties.
- Relative imports include the `.ts` extension; type-only imports use `import type` / `type X`.

## Modules

`src/` keeps the wiring (`index.ts`, `start.ts` (`startHub`) with the parts it builds: `start-core.ts` (database,
`ServerHub` and its listeners, `Operations`, `updating`), `start-backups.ts`, `start-game.ts`, `start-deploys.ts` and
`start-packs.ts`, `config.ts` (`loadConfig`; callers import every config name from it)
with its types `config-types.ts`, defaults `config-defaults.ts`, validation `config-validate.ts` (`servers[]`'s in
`config-servers.ts`) and field checks `config-check.ts`,
`check-config.ts`, `users-cli.ts`), the contract the agent and the dashboard import (`types.ts`, `protocol.ts`, `api.ts` (the barrel) and its parts
`api-host.ts`, `api-servers.ts`, `api-packs.ts`, `api-library.ts`, `api-game.ts`, `api-game-extras.ts`, `api-public.ts`,
`api-users.ts`), `operations.ts` (`Operations`: the one lock for the long operations, each one's hold on a server or
the hub, and `BLOCKED_BY`, the table of which waits for which; `docs/notes/operation-lock.md`; every part that runs one
takes its hold there and refuses in its words) and three small helpers (`daily.ts`,
`units.ts`, `lines.ts`: both ports' line reader). Everything else is in a folder per feature, named as CONTEXT.md names it, each with a CLAUDE.md saying
what its files hold: `servers/`, `agents/`, `services/`, `backups/`, `packs/`, `updates/`, `discord/`, `web/`,
`stats/`, `users/`, `push/` (the App's phones and push; wired by `start-push.ts`). Each file starts with a comment that says its job and its contract: read it before changing the file, and
change it with the file. `start.ts` wires them all from config (through its `start-*.ts` parts), so it is the map. Tests mirror the folders under
`test/`; `test/fake-mod.ts` and `test/fake-agent.ts` serve them all.

## Dependencies

Runtime: `discord.js`, and `hono` with its Node adapter `@hono/node-server` (web integration). Prefer Node built-ins (`node:net`, `node:readline`, `node:sqlite`,
`node:test`, `node:crypto`) over adding packages.

## Trust boundaries (do not weaken)

- Mod input: lines are read by `readLines` (`lines.ts`, the Agent port's reader too), at most `LIMITS.lineBytes`
  before the hello is accepted and `MOD_LINE_BYTES` (16 MiB) after, a longer one destroying the socket; a line whose
  handling throws ends only its connection. Every line goes through `parseModLine` (checks `Object.hasOwn` on the type, field types and every
  field's limit, and returns a copy holding only the schema's fields); Agent port input through `parseAgentLine`.
  Tokens 16–256 chars (an Agent's 32–256), compared with `timingSafeEqual`. The Mod port and the web API bind `127.0.0.1`.
- Agent port (`agents/`: `agents.ts`, with `listener.ts`, `budgets.ts` and `dispatch.ts`): it binds only `integrations.agents.listen` (the tailnet address); a peer that isn't a
  configured Agent's address is destroyed before a byte is read (both first lines); every line is capped at
  `LIMITS.lineBytes` and rate-limited, before and after the handshake, and each message type has its own budget per
  connection (`TYPES`; host samples one per 10 s per Agent, stored with the hub's clock; a heartbeat's names new to its
  server within `NEW_PLAYERS`), both kept across reconnects
  (never a fresh burst), and each kind of connection welcomed at most once per 5 s per Agent; its server's lifecycle
  events (each a never-pruned uptime row) at most 20 an hour (`ServerHub`, by server id, across reconnects); at most 4 connections at once
  per address, and a refused one is destroyed within 2 s; an Agent speaks only for its own `server`, and
  its game connection is accepted only while its Agent connection is up. A `reply`'s data is read only through
  `parseReplyData` for the request it answers.
- Discord → MC: `ServerHub.say` cleans text with `mcText` (strips `§` codes/control chars, caps 256); `broadcast`'s notice to an Agent too (caps 1 KiB). The hub never builds Factorio command text: the Agent does.
- MC → Discord: `md()` escapes markdown incl. headings/masked links (a milestone's text, player and force too, a Backup's name, as an Agent's saves are named in the game's folder, and every other string an Agent sends that a post or a topic shows); text mid-line in a notice's embed title (a backup's detail, a save's name, an error, a mount, a reason, a version) gets `inline()`, which escapes every inline markdown and masked links but not the line-start rules (a title renders no headings or lists); a post is cut to 2000 characters after it; the Client uses
  `allowedMentions: { parse: [] }` so nothing the bot posts can ping. A factorio player's relay webhook name is
  tagged `(Factorio)`, and one with whitespace or parentheses is posted as the bot (`relayAs`), so a name from the
  game never passes for a dashboard line or the bot; one with `discord` or `clyde` goes as the bot too, and the names
  Discord refused are kept at most 1000 (`REFUSED_KEPT`), so fresh names from an Agent can't grow the hub's memory.
- Services: only units listed in `integrations.systemd` are passed to systemctl/journalctl (validated unit names, after `--` or as `--unit=`, `execFile` without a shell); polkit (`deploy/orrery-hub.rules`) allows exactly those, except agent-backed services, which are never passed to them: their actions are the Agent's `serviceAct` on its own unit, their logs its `journal`, and they stay out of polkit's `UNITS`.
- New server: the id (`^[a-z][a-z0-9-]{0,31}$`) is the only request string that becomes a path or a unit name (`<root>/servers/<id>`, `<root>/java/<id>`, `<id>.service`, asked of systemd only with `show --property=LoadState --`, the one call on an unlisted unit); the start script must be a plain `*.sh` at the pack's content root; the runtime one in the table. The Mod token is random, written only to the 0600 `orrery.cfg` and `.orrery-pending.json`, and never in an API answer; `add-server.sh` treats the pending file as untrusted.
- Server logs: `GET /api/servers/:id/logs/:name` reads only a name the hub's own listing of that server's `logs/`, `crash-reports/` and `hs_err_pid*.log` holds right now (plain files by `lstat`), never a path built from the request, and opens it `O_NOFOLLOW`; `..`, slashes, unlisted names and symlinks are 404. At most a file's last 4 MB is held. A server an Agent runs has
  no folder here: its listing is the Agent's `logs` reply, and a `log` request goes out only for a name a fresh
  listing holds (else 404); the Agent checks the name against its own listing again.
- Restore: the hub passes the restore script only a backup name it listed itself, as an argument (no shell), and only while the linked service is stopped; the script re-checks both and refuses to run as root. A server an Agent runs: only a name its Agent's latest `saves` push holds goes in its `restore` request (and its `saveInfo`), only while its pushed service state is inactive or failed (a job with `stop` stops it first through `Services.act`, the usual countdown included); the Agent checks both again and copies the save as the newest, overwriting nothing. `dropMods` reaches the Agent only as a checked list of names (at most 500); the Agent's `SaveInfo` and `restoreResult` (mod names, a copy's name, Factorio's error line) are untrusted: display, refusal and audit text only.
- Off-host copies (`backups/offhost.ts`): the copy job's status file is read only from the configured absolute path,
  at most 64 KB, field by field (outcome from a fixed list, numbers finite, a snapshot id hex, log lines cut to 300
  characters); it drives display and notices only, never a path or a command. Its log is restic's, with the
  repository, the copy target's address and the credentials already replaced by the job; in a notice's title it goes
  through `inline()`, in a field through `md()`. The hub never holds the repository or its credentials.
- Deploys: GitHub is read with `GITHUB_TOKEN` (env only); only a tag GitHub listed, matching `^(hub|web|mod|agent)-v\d+\.\d+\.\d+$`, for
  its own part, ever goes into a unit name; an `agent` one only into that Agent's `deploy` request, never a unit of
  this host's, and the Agent checks it again before its own deploy unit's name. Deploy units are outside `integrations.systemd`: only
  `<configured template>@<that tag>.service`, and only `start` (plus `show` to read it). polkit's separate deploy
  block allows exactly that; the unit's script re-checks the tag (`deploy-hub.sh` also refuses to run as root;
  `deploy-web.sh` runs as root from a root-owned copy and writes the status file as the root folder's owner). A Mod jar is written
  only into a configured server's `mods/`, under a name built from the tag.
- Packs: a zip's entries are listed (`unzip -Z`, count checked) before anything is extracted, and a symlink, an absolute
  path or a `..` refuses it; `unzip` runs through `execFile`, no shell. Every path from a request (an Extra's target, an
  edit's file) is normalised, refused if absolute or with a `..`, kept inside `dir` (symlinks resolved) and outside the
  Kept paths (the Mod's jar among them); staged files are checked the same way before the swap. Extras are stored under
  their row id, so no request path is ever a path on the hub's side. Uploads are capped at 4 GiB and chunks at 64 MiB
  (bytes counted, not `content-length`); a chunk's offset must be exactly the bytes received, and upload ids are
  random and checked against `^[0-9a-f]{32}$`, so no request names a file either. A library download sends the
  GitHub token only on the API request the hub built from an Actions artifact link (a pasted `api.github.com` URL gets
  none), only to `https://api.github.com` and never on a redirect's hop, and follows only `https:` redirects. Runtime names come from Adoptium's answer and must match `^temurin-[0-9][0-9A-Za-z.+_-]*$` before they touch a path; a request's runtime name must be one in the table. Library zips are stored by sha256
  (`library/<sha256>.zip`): a pack's name and version never become a path.
- Game updates: the owner's factorio.com account (`FACTORIO_USERNAME`, `FACTORIO_TOKEN`: env only, from
  `/etc/orrery-factorio-account.env`, the hub unit's alone) is sent only on a mod's download-link request to
  `https://mods.factorio.com/download/…`, never following its redirect; only a redirect to `https://dl-mod.factorio.com`
  whose only query key is `secure` and that holds no credential reaches the Agent, which never gets the account. The
  mods zip (`GET …/game/mods.zip`, `servers.pack`) fetches those signed links itself, following no redirect, and
  checks each file's sha1. No error or log holds that request's URL. Everything from factorio.com and the portal is untrusted: names, versions,
  hashes and links pass the Agent's own checks before they are used, answers are size-capped and time out, and a
  public read follows only `https:` redirects. The mod browser's strings (titles, owners, summaries, categories) are
  plain text, cut and stripped of control characters, its numbers checked finite and its portal links built by the hub
  from a checked name; the dashboard never talks to the portal: a thumbnail comes through the hub, read only from
  `https://assets-mod.factorio.com` (its own pin, not a public read's host) by a checked `/assets/<sha1>.thumb.png`
  path, following no redirect, and served only as `image/png` with the PNG signature and `nosniff`. What an Agent says about its update (`detail`, errors, the save's
  name) is redacted before it is a step, a log line or a notice, `inline()` in a Discord notice's title (with the
  version it reported), and never a path or a command.
- Node check (`agents/node-check.ts`): nodejs.org's release index is untrusted. It is read nightly through the
  injected `nodeIndex` fetch only (no redirect followed, 15 s, 4 MiB counted as read), must be a JSON array of at most
  10,000 entries, and an entry counts only with a `version` matching `NODE_RELEASE`; nothing from it but those versions
  reaches a notice. An Agent's `node` is the hello's, matched to the same pattern by `parseAgentLine`.
- Moderation: the hub never builds a Factorio command; it sends the checked `action`, a `player` by the admins' rule
  and a `reason` it refuses with any control character, separator, bidi control or BOM (the Agent cleans it again).
  The Agent's `playerLists` (container-written files) comes through `parseReplyData` and drives display only. One
  request per server at a time, 20 a minute, `playerLists` at most every 2 s, so a dashboard can't flood RCON.
- Game settings: a factorio server's game password goes from a `PUT …/settings` body into one `settingsSet` and
  nowhere else: no answer, event, audit entry, log line or error holds it (the report has only `game_password_set`),
  and the hub's refusals name the field, never the value. What the Agent reports (`settings`, `rolledBack`, its
  refusals) is untrusted: it drives display, audit text and refusals only, never a command or a path.
- Push (`push/`): a phone is registered only by a bearer session (`POST /api/app/devices`: an FCM token of letters,
  digits, `:`, `_` and `-`, at most 4096; a name cut of control characters, at most 64) and lives only as long as it:
  every session delete in `users/store.ts` deletes the devices it orphans, and a push goes only to `Devices.live` (an
  unexpired session of an enabled user). What a push says is fixed words with ids, names and numbers (`select.ts`),
  never an error, a detail, a reason or log text: it goes through Google. `fcm.ts` asks only `oauth2.googleapis.com`
  and `fcm.googleapis.com` (the project id checked by `PROJECT_ID` before it is a path), follows no redirect, cuts each
  request at 10 s, drops a device only on a 404, and never logs the key, the JWT, an access token or a device token.
  `FCM_SERVICE_ACCOUNT` is env only (`/etc/orrery-fcm.env`, the hub unit's alone); without it, or with a broken one,
  the hub warns and sends nothing.
- `/cmd`, `/restart`, `/backup`: `adminRefusal` (`discord/admin.ts`): a member linked to a User (the Users page's Discord
  id, owners only) by that User's grants on the channel's server (`servers.console`, `servers.control`), never the role;
  a disabled one by nothing; an unlinked member by the admin role until the Users cleanup release; with web off (no `Users`), the role alone. `/cmd` then `deferReply`. Every action on a server (commands via `runCommand`, restarts scheduled
  or cancelled) goes to the `audit` table with its actor: `discord:<username> (<id>)`, or `hub:<why>`
  (`hub:daily`, `hub:restart`) for the hub's own, or `web:<username> (<id>)` from the dashboard (chat from it too).
- Web: binds `127.0.0.1` (Caddy adds TLS in front). Logins are local Users (`users/`, `docs/adr/0005`): a username
  and a password, hashed with scrypt (per-user salt, `timingSafeEqual`; never logged, answered or audited), checked
  against a dummy hash for an unknown or passwordless name so the time says nothing; one 401 text for every failure.
  Logins are limited (`LoginLimit`: 5 failures lock a name from an address, 20 lock the address, 15 min; a try is
  counted before its check, so tries sent at once can't all pass) and at most `MAX_VERIFYING` password checks run at
  once (the rest 429), so a flood can't fill Node's thread pool. The address is the last `X-Forwarded-For` entry,
  Caddy's, which holds only because the hub binds loopback: if it ever listens elsewhere, ignore the header. Invites
  and sessions are random, stored as their sha256 (a database copy logs nobody in); an invite is one use, 24 h, used
  up before the password is hashed, and its link is answered once to whoever minted it. Session ids are sent in
  an httpOnly, Secure, SameSite=Lax cookie on `/api`, or to the Android App alone as its login's answer (`POST
  /api/app/session`: `/api/login`'s check and limits, no cookie), which sends it back as `Authorization: Bearer`; a
  request with that header is logged in by it alone, never by a cookie beside it, so one request can't mix the two.
  Either is kept in `user_sessions` (never the Discord login's
  `web_sessions`: a hub rolled back past Users would take any row there for an admin's) and expire server-side; the session's user and grants are read
  afresh on every request, so a disabled user or a changed grant counts at once, and an open event stream re-checks its session every 25 s
  and closes once it has ended. Every `/api` route but the logins (the dashboard's and the App's),
  the invites and, with `integrations.web.status`,
  `/api/public/status` (the Status page: only the listed servers, built field by field: name, game, state, the player
  names online and uptime; never an id, an address, a token, a path or a Discord name) needs a session; every write
  needs a rule in `web/permit.ts` that its user's grants meet (default deny: a write without a rule is 403), and four
  reads too (a server's logs, its game settings, its mods zip, the audit log). No one grants, or changes a user holding, what they
  don't hold themself; `owner` is granted, and roles edited, by owners only; the last owner stays. The dashboard
  hiding a button is never the check. Every request but GET/HEAD (the login and logout too) must also carry `Origin`
  = the public URL's origin (else 403) and a JSON content type (else 415): CSRF, alongside SameSite=Lax. A request
  with an `Authorization` header, and the App's login, need only the JSON. That is safe only because such a request
  is never logged in by its cookie (a header that isn't a live Bearer token is 401, never a fallback to the cookie)
  and the App's login sets no cookie: a browser can attach `Authorization` itself (Basic credentials), so never add
  that fallback. The one
  exception to JSON is an upload's chunk, `PUT /api/uploads/:upload` (exactly that method and path), which takes only
  `application/octet-stream` (no cross-site form can send it); its Origin is checked all the same (but for a bearer one). Chat from the
  dashboard goes through `ServerHub.say` like Discord's, under the name its user's Discord id linked (owners set it).
  The users CLI writes the live database as the hub's OS user: a shell as that user can mint an owner, which is the
  host's trust boundary already.

## Tests

`test/servers/` (`servers.test.ts` and its parts' tests, their hubs in `server-hub.ts`) drives a real socket with a fake mod (`fakeMod`, `online`, `until` helpers in `test/fake-mod.ts`) — use it
for any hub behaviour change. `test/agents/agents*.test.ts` do the same for the Agent port, one file per part of `src/agents/` (their setup in `test/agents/agent-port.ts`): a fake Agent's two connections on real
sockets on 127.0.0.1 (an ephemeral port), the expected peer address set through the Agent's config `address`. `test/fake-agent.ts` holds a whole hub with a fake Agent on the Agent port and a fake portal (`PortalFetch`, with the mod browser's list, categories, short pages and a thumbnail), for `test/updates/game-*.test.ts` (game updates, one file per part), `test/servers/game-settings*.test.ts` (game settings, sharing `test/servers/game-settings-hub.ts`) and `test/updates/agent-deploy*.test.ts` (Agent deploys: `agent-deploys`, `agent-deploy-results`, `agent-deploy-refusals`, sharing `test/updates/agent-deploys-hub.ts`); `test/updates/factorio*.test.ts` drive the catalog on a fake portal alone (`test/updates/factorio-portal.ts`), one file per part. `test/start-*.test.ts` start whole hubs via `startHub` with a stub frontend, one file per integration or part they start (`start-core`, `start-web-*`, `start-checks`, `start-host`, `start-services`, `start-service-actions`, `start-restores`, `start-agents`, `start-agent-*`), driving the web API through `app.request` (no port); their shared setup is `test/start-hub.ts`, and the web hub and login helpers are in `test/web/web-hub.ts` (`loginAs` makes a user through `HubHandle.web.users` and logs them in through their invite), which new web tests in `test/web/` share. `test/config*.test.ts` check the config, one file per part (`config-validate`, `config-servers`, `config-agents`, `config-integrations`, `config-web`, and `config` for `loadConfig`), sharing `test/config-fixtures.ts`; `test/updates/deploys.test.ts`, `deploy-rows.test.ts` and `deploy-mod.test.ts` drive `Deploys` on a fake GitHub and systemctl, sharing `test/updates/deploys-world.ts`. `test/protocol*.test.ts` check the wire's parsers, one file per part (`protocol` for a Mod's lines, `protocol-agent`, `protocol-limits`, `protocol-replies`), sharing `test/protocol-messages.ts`; `test/servers/restarts*.test.ts` drive `RestartScheduler` on mocked timers (`restarts`, `restarts-down`, `restarts-daily`, `restarts-end`), sharing `test/servers/restarts-world.ts`. `test/operations.test.ts` holds the lock's matrix, written out by hand; each part's tests check its own hold and refusal. `test/api-samples.ts` is the Android App's API contract: one `satisfies`-checked sample of each type and event kind the App reads; `api-samples.test.ts` fails when `test/fixtures/api-samples.json` (which the App's tests decode) differs from it, so change both in one commit (`pnpm samples`). Keep timing-sensitive tests on small `HubOptions` timeouts, not sleeps of seconds.
