// modular-exempt: the shared types of the hub, the dashboard and the Agent (docs/notes/hardening.md, section 12).
// The hub's plain data types (wire messages, events, notices, audit entries, stats answers): the game connection's
// (`Hello`, `ModMsg` with `milestone` and `heartbeat.paused`, `HubMsg` with Factorio's `notice` and `save`) and the
// Agent connection's (`AgentHello`, `AgentMsg` with `settings`, `AgentRequest` with `settingsSet`, `HubAgentMsg`,
// `AgentReplyData`, `Save`, `FactorioMod`/`FactorioDownload`/`FactorioModDownload`, and a factorio server's game
// settings: `AllowCommands`, `GameSettingsFields`, `GameSettingsValues` (with `game_password_set`, never the
// password), `GameSettingsReport`); `Lifecycle` with the silent `lost`; the `paused` event (`Paused`); a factorio
// server's `settings`, `verificationOff`, `verificationOn`, `settingsRolledBack`, `restoreStep`, `restoreRolledBack` and
// `restoreFailed` notices (`AgentMsg`'s `restoreResult`, `AgentRequest`'s `saveInfo`, `SaveInfo`); `agentLost`/`agentBack`
// and `eventsOff`/`eventsOn` host notices (`AgentMsg`'s `events`), the `nodeUpdate` one (`AgentHello`'s `node`);
// `DeployPart` with `agent`. Pure types that import nothing, so the dashboard and the Agent (`agent/`, with `import
// type`) can use them; the modules that own them (`protocol`, `servers`, `stats`, `summary`, `backups`) re-export
// them.

/**
 * The hub's plain data types: the wire messages, its events, audit entries and stats answers. Pure types that import
 * nothing, so the dashboard can type-check the API types (`api.ts`) without the hub's runtime or Node types. The
 * modules that own them re-export them (the wire messages from `protocol.ts`, which validates against them).
 */
export type Hello = { type: 'hello'; protocol: number; serverId: string; token: string; modVersion: string };

/**
 * A game connection's messages to the hub: a Mod's, or an Agent's for its Factorio server (`milestone` and
 * `heartbeat.paused` only from an Agent; it sends no `achievement`, `quest` or `cmdLate`).
 */

export type ModMsg =
  | { type: 'started' }
  | { type: 'stopping' }
  | { type: 'heartbeat'; tps: number; players: string[]; dims?: DimTime[]; paused?: boolean }
  | { type: 'chat'; player: string; message: string }
  | { type: 'join'; player: string }
  | { type: 'leave'; player: string }
  | { type: 'death'; player: string; message: string }
  | { type: 'achievement'; player: string; achievement: string }
  | { type: 'cmdResult'; id: string; output: string[] }
  | { type: 'cmdLate'; id: string; output: string[] }
  | { type: 'quest'; player: string; quests: QuestDone[] }
  | { type: 'link'; player: string; uuid: string; code: string }
  | { type: 'unlink'; player: string }
  | { type: 'backup'; ok: boolean; detail: string }
  | { type: 'milestone'; kind: MilestoneKind; text: string; player?: string; force?: string };

/** What a Factorio `milestone` is: a research finished, or a force's first rocket, space platform or landing on a planet. */
export type MilestoneKind = 'research' | 'rocket' | 'platform' | 'landing';

/** A dimension's mean tick time. */
export type DimTime = { id: number; name: string; ms: number };
/** A completed quest. */
export type QuestDone = { name: string; main: boolean };

export type HubMsg =
  | { type: 'welcome' }
  | { type: 'reject'; reason: string }
  | { type: 'say'; author: string; message: string; source: ChatSource }
  | { type: 'cmd'; id: string; command: string }
  | { type: 'linkResult'; player: string; ok: boolean; message: string }
  /** To an Agent's game connection only: a system line in game (countdowns); a Mod gets `cmd` `say …` instead. */
  | { type: 'notice'; message: string }
  /** To an Agent's game connection only: make a named save, answered with `backup`. */
  | { type: 'save' };

/**
 * The first line of an Agent connection, on the Agent port. `protocol` is the same number as a Mod's hello. `node` is
 * the Agent's Node (`process.version`), left out by an Agent older than it.
 */
export type AgentHello = { type: 'agentHello'; protocol: number; agentId: string; token: string; agentVersion: string; node?: string };

/**
 * An Agent connection's messages to the hub. `serviceState` is its unit's systemd ActiveState (`active`), SubState
 * (`sub`), when that last changed (`since`, epoch ms) and Result (`result`, e.g. `success`, `exit-code`).
 * `updateStep` and `updateDone` carry the id of the `update` request that started the update. `events` says whether
 * the Agent forwards its server's game events: off (`reason`: why) until Factorio's next start, or on again.
 * `settings` is its server's game settings as it read them (`GameSettingsReport`). `reply` answers a request by its
 * `id`: `error` says why when not `ok`, and `data` is the request's `AgentReplyData`, if it has any.
 */
export type AgentMsg =
  | { type: 'ping' }
  | { type: 'bye' }
  | { type: 'hostSample'; sample: HostSample }
  | { type: 'serviceState'; unit: string; active: string; sub: string; since: number; result: string }
  | { type: 'saves'; saves: Save[]; free: number }
  | { type: 'installed'; factorio: string; mods: FactorioMod[] }
  | ({ type: 'updateStep'; id: string } & PackStepState)
  | { type: 'updateDone'; id: string; outcome: PackFinished; from: string; to: string; backup?: string }
  | { type: 'deployResult'; tag: string; outcome: Exclude<DeployOutcome, 'running'>; log: string }
  | { type: 'events'; on: boolean; reason?: string }
  | ({ type: 'settings' } & GameSettingsReport)
  /** How a restored save's first start went (`name`: the restored copy), once per restore; taken once. */
  | { type: 'restoreResult'; name: string; outcome: RestoreOutcome; detail: string }
  | { type: 'reply'; id: string; ok: boolean; error?: string; data?: unknown };

/**
 * The hub's requests to an Agent, each answered by a `reply` with its `id` (30 s unless noted). `serviceAct` runs
 * `systemctl <action> --no-block` on its own unit; `journal` is the last 200 lines of a unit's log file (`unit`: the
 * server's unit or the Agent's own); `logs` lists the log files it serves and `log` is the last 1000 lines of one;
 * `restore` copies a listed save as the newest while the unit is stopped (10 min), refusing one made with a newer
 * Factorio or holding mods the server lacks but those `dropMods` lists, after copying the current world as a
 * pre-restore save; `saveInfo` reads a listed save's header (its Factorio version and mods); `update` starts a game update (the reply
 * means accepted; its id is the update's), `updateResume` continues the running one after the hub's stop and
 * `updateCancel` cancels it before the swap; `deploy` starts the Agent's own deploy of a release (the reply means
 * started); `settingsSet` writes its server's game settings and applies what it can live (`game_password` left out
 * keeps the file's, null removes it).
 */
export type AgentRequest =
  | { type: 'serviceAct'; id: string; action: ServiceVerb }
  | { type: 'journal'; id: string; unit: string }
  | { type: 'logs'; id: string }
  | { type: 'log'; id: string; name: string }
  | { type: 'restore'; id: string; name: string; dropMods?: string[] }
  | { type: 'saveInfo'; id: string; name: string }
  | { type: 'update'; id: string; factorio: FactorioDownload; mods: FactorioModDownload[] }
  | { type: 'updateResume'; id: string }
  | { type: 'updateCancel'; id: string }
  | { type: 'deploy'; id: string; tag: string }
  | { type: 'settingsSet'; id: string; settings: GameSettingsFields; game_password?: string | null; admins: string[] }
  /**
   * A save uploaded from the dashboard, sent in order: `saveUploadStart` (the upload's id, its file name, size and
   * sha256), a `saveChunk` per piece (base64, at its byte `offset`, each answered before the next), then
   * `saveUploadEnd`, which the Agent answers once the file checks out and is stored; `saveUploadCancel` drops it.
   */
  | { type: 'saveUploadStart'; id: string; upload: string; name: string; size: number; sha256: string }
  | { type: 'saveChunk'; id: string; upload: string; offset: number; data: string }
  | { type: 'saveUploadEnd'; id: string; upload: string }
  | { type: 'saveUploadCancel'; id: string; upload: string }
  /**
   * Moderation of the server's players: `playerLists` reads its bans and admins from Factorio's files; `moderate`
   * runs one of Factorio's own commands, which the Agent builds from the checked `player` and `reason` (kick and ban
   * only), and answers how it ended with the lists read again.
   */
  | { type: 'playerLists'; id: string }
  | { type: 'moderate'; id: string; action: ModerateAction; player: string; reason?: string };
/** Everything the hub sends on an Agent connection: the handshake's answer, then requests. */
export type HubAgentMsg = Extract<HubMsg, { type: 'welcome' | 'reject' }> | AgentRequest;
/** What an `ok` reply's `data` holds, for the requests that answer with data (the others send none). */
export type AgentReplyData = {
  journal: { lines: string[] };
  logs: { files: LogFile[] };
  log: { lines: string[] };
  /** The keys that applied at once, and those waiting for the next restart. */
  settingsSet: { applied: string[]; pending: string[] };
  /** The stored save's name in `saves/`. */
  saveUploadEnd: { name: string };
  saveInfo: SaveInfo;
  playerLists: PlayerLists;
  moderate: { outcome: ModerateOutcome; lists: PlayerLists };
};

/** What the dashboard may do to a factorio server's player, through its Agent and Factorio's own commands. */
export type ModerateAction = 'kick' | 'ban' | 'unban' | 'promote' | 'demote';
/** A ban as the server's banlist has it: the name (lowercased by Factorio) and the reason given, if any. */
export type Ban = { name: string; reason: string | null };
/**
 * A factorio server's bans and admins as its Agent read them from Factorio's files: at most 500 bans by name
 * (`bansTotal` counts all whose names pass the rule; `hidden`, those that don't), the admins, and whether
 * server-settings.json checks players' accounts (null: unreadable). `problem`: why a file can't be read.
 */
export type PlayerLists = { bans: Ban[]; bansTotal: number; hidden: number; admins: string[]; verification: boolean | null; problem: string | null };
/**
 * How a moderation action ended: `done`; `already` (banned already, not banned, an admin already, not an admin);
 * `notOnline` (a kick of someone not on: nothing sent); `unconfirmed` (sent, but the file or the status doesn't show it).
 */
export type ModerateOutcome = 'done' | 'already' | 'notOnline' | 'unconfirmed';

/** Who may run Lua commands on a factorio server: as server-settings.json's `allow_commands`. */
export type AllowCommands = 'true' | 'false' | 'admins-only';
/**
 * A factorio server's game settings that the dashboard changes, by their `server-settings.json` keys (the password and
 * the admins aside): `max_players` 0 means no limit, `autosave_interval` (minutes) 0 off, `afk_autokick_interval`
 * (minutes) 0 never.
 */
export type GameSettingsFields = {
  name: string;
  description: string;
  max_players: number;
  require_user_verification: boolean;
  autosave_interval: number;
  autosave_slots: number;
  afk_autokick_interval: number;
  auto_pause: boolean;
  auto_pause_when_players_connect: boolean;
  only_admins_can_pause_the_game: boolean;
  allow_commands: AllowCommands;
};
/** The game settings as its Agent read them: never the password, only whether one is set. */
export type GameSettingsValues = GameSettingsFields & { game_password_set: boolean };
/**
 * What an Agent reports of its server's game settings. `settings` is null while `server-settings.json` can't be read
 * (`problem` says why); `admins` are the adminlist's names that pass the name rule; `pending`, the keys saved but
 * waiting for a restart; `extra`, keys in the file the next save drops; `rolledBack`, why the Agent last put back the
 * settings it last started with (until the next save).
 */
export type GameSettingsReport = {
  settings: GameSettingsValues | null;
  admins: string[];
  problem: string | null;
  pending: string[];
  extra: string[];
  rolledBack: string | null;
};

/**
 * A save's header as its Agent read it: the Factorio `version` that wrote it, its `mods` (null: the list couldn't be
 * read), the ones among them its server doesn't run (`missing`: a restore drops their content for good), and
 * `refusal`, why the Agent would refuse to restore it whatever `dropMods` says (made with a newer Factorio), else null.
 */
export type SaveInfo = { version: string; mods: FactorioMod[] | null; missing: string[]; refusal: string | null };
/**
 * How a restored save's first start went: `ok`; `rolled back` (it failed, and the Agent put the previous world back);
 * `failed` (it failed, and the Agent couldn't set the copy aside: the next start loads it again).
 */
export type RestoreOutcome = 'ok' | 'rolled back' | 'failed';
/** A restore's steps from the dashboard, in order: the hub's stop, the restore, the hub's start, and the Agent's gate. */
export type RestoreStep = 'stop' | 'restore' | 'start' | 'gate';

/** A Factorio mod from the mod portal (or one that comes with the game, like `base`), at one version. */
export type FactorioMod = { name: string; version: string };
/** A Factorio release for a game update: its version, the headless download and that file's sha256. */
export type FactorioDownload = { version: string; url: string; sha256: string };
/** A mod for a game update: the release's download (a resolved link, no credentials) and its sha1. */
export type FactorioModDownload = FactorioMod & { sha1: string; url: string };

/**
 * What kind of save a Factorio server's file is: `named`, one the Agent made (`orrery-<time>.zip`, pre-update ones
 * too, and pre-restore ones: the world a restore replaced); `auto`, Factorio's own `_autosave*.zip`; `world`, anything
 * else (the setup's world, a restored copy, an uploaded save).
 */
export type SaveKind = 'named' | 'auto' | 'world';
/** A save as an Agent lists it: `mtime` in epoch ms; `current` marks the file Factorio last loaded (it saves into it on every stop). */
export type Save = { name: string; size: number; mtime: number; kind: SaveKind; current: boolean };

/** Where a chat line sent into the game came from. */
export type ChatSource = 'discord' | 'dashboard';

/** A Backup, or a factorio server's save (only those have a `kind`, and `current` on the world Factorio last loaded). */
export type Backup = { name: string; size: number; mtimeMs: number; kind?: SaveKind; current?: boolean };
export type BackupStats = { count: number; total: number; free: number | null; growth: number | null };
/** A log file or crash report in a server folder: its name (no folder), size in bytes and modified time (epoch ms). */
export type LogFile = { name: string; size: number; modified: number };

/** The daily summary, as `Stats.summary` answers it. */
export type Summary = {
  day: string;
  uptime: number | null;
  peak: number | null;
  unique: number;
  totalMs: number;
  top: { player: string; ms: number }[];
  starts: number;
  crashes: number;
  /** Only for servers with a Backup folder. */
  backups?: BackupStats;
  /** Only for servers with a Backup folder, with `offhostCopy` on. */
  offhost?: OffhostCopyStatus;
};

/** Which game a server runs: it decides what the server offers, its rate and its wording. */
export type Game = 'minecraft' | 'factorio';
/** How fast a game runs at full speed: Minecraft's ticks per second, Factorio's updates per second. */
export type Rate = { label: 'TPS' | 'UPS'; max: 20 | 60 };

export type ServerState = {
  id: string;
  name: string;
  game: Game;
  online: boolean;
  hung: boolean;
  /** A factorio server paused (auto-pause with nobody on, or an admin's pause): its rate means nothing then. */
  paused: boolean;
  tps: number | null;
  players: string[];
  /** Slowest dimensions from the latest heartbeat (empty with an older mod). */
  dims: DimTime[];
};

/**
 * A server's lifecycle events. `lost`: its Agent left (a planned exit, or lost): silent, recorded as unknown, and
 * its players and rate cleared.
 */
export type Lifecycle = 'connected' | 'started' | 'stopped' | 'crashed' | 'hung' | 'recovered' | 'offline' | 'lost';
export type GameMsg = Extract<
  ModMsg,
  { type: 'chat' | 'join' | 'leave' | 'death' | 'achievement' | 'quest' | 'link' | 'unlink' | 'backup' | 'milestone' }
>;
/** How much a notice matters; frontends pick colours from it. */
export type Severity = 'problem' | 'warning' | 'good' | 'info';
/** Something a hub-core module wants people to know about a server. Never sent by a mod. */
export type Notice = { severity: Severity } & (
  | { kind: 'restartScheduled'; ms: number; by: string; stop?: true }
  | { kind: 'restartNow'; stop?: true }
  | { kind: 'restartCancelled'; by: string }
  | { kind: 'restartCancelledDown' }
  | { kind: 'restartFailed'; error: string }
  | { kind: 'lag'; tps: number; label: Rate['label']; worst: DimTime | null }
  | { kind: 'lagRecovered'; tps: number; label: Rate['label'] }
  | { kind: 'backupOverdue'; hours: number; newest: string }
  | { kind: 'backupsMissing' }
  | { kind: 'lowDisk'; free: number; minFreeGB: number }
  | { kind: 'backupFinished'; detail: string }
  | { kind: 'backupFailed'; detail: string }
  | { kind: 'packUpdateStarted'; from: string; to: string; by: string }
  | ({ kind: 'packUpdateStep'; cancellable: boolean } & PackStepState)
  | { kind: 'packUpdateFinished'; outcome: PackFinished; from: string; to: string; ms: number; backup?: string }
  /** A factorio server's game settings changed (its Agent's report, or a save): stream only, the dashboard asks again. */
  | { kind: 'settings' }
  /**
   * User verification turned off on a factorio server (`name`: the server's), or on again: by a save from the dashboard
   * (`by`: the user's name), or as its Agent reported its file (`by` null: a rollback, or a hand edit).
   */
  | { kind: 'verificationOff'; name: string; by: string | null }
  | { kind: 'verificationOn'; name: string; by: string | null }
  /** A factorio server's start failed after its game settings changed: its Agent put back those of its last good start. */
  | { kind: 'settingsRolledBack'; name: string }
  /**
   * A restore's step (stream only): `save`, the backup or save being restored; the gate's from the Agent's
   * `restoreResult`, also when no job from the dashboard waits for it.
   */
  | { kind: 'restoreStep'; save: string; step: RestoreStep; state: 'running' | 'done' | 'failed'; detail: string }
  /**
   * A factorio server didn't start with a restored save (`save`, the copy): its Agent put the previous world back
   * (`restoreRolledBack`), or couldn't set the copy aside, so its next start loads it again (`restoreFailed`).
   */
  | { kind: 'restoreRolledBack'; name: string; save: string; detail: string }
  | { kind: 'restoreFailed'; name: string; save: string; detail: string }
  /**
   * A save uploaded from the dashboard on its way to a factorio server's Agent (stream only): `sending` with the bytes
   * `sent` of `size`, `storing` while the Agent checks it, then `done` with the stored `name`, or `failed` with `error`.
   */
  | { kind: 'saveUpload'; state: 'sending' | 'storing' | 'done' | 'failed'; file: string; sent: number; size: number; name?: string; error?: string }
  /** Newer portal mod releases fit a factorio server's Factorio: the first 10 by name, and how many in all. */
  | { kind: 'modUpdates'; factorio: string; mods: { name: string; from: string; to: string }[]; count: number }
);
/** A pack update's steps, in order; `rollback` only when the health gate saw no hello. */
export type PackStep = 'prepare' | 'backup' | 'stop' | 'swap' | 'gate' | 'rollback';
/** Where a pack update's step is, with its live detail or result ("Staged: 2,318 files"). */
export type PackStepState = { step: PackStep; state: 'waiting' | 'running' | 'done' | 'failed'; detail: string };
/** `failed before swap`: stopped, then failed before any file moved (the old pack starts again); `failed`: not back even after a rollback. */
export type PackOutcome = 'running' | 'ok' | 'rolled back' | 'failed in staging' | 'failed before swap' | 'failed' | 'cancelled';
export type PackFinished = Exclude<PackOutcome, 'running'>;
/**
 * What a hub-core module posts for people to see. `count` exceeds `quests.length` for a batched roll-up; a summary
 * carries the server's name for its heading.
 */
export type Announcement =
  | { type: 'questBatch'; player: string; quests: QuestDone[]; count: number }
  | { type: 'linked'; player: string; discordId: string }
  | { type: 'summary'; name: string; summary: Summary };
/** Chat sent into the game (`say`), and a command's output (`late`: output that came after the result). */
export type HubOutput =
  | Extract<HubMsg, { type: 'say' }>
  | { type: 'console'; command: string; by: string; output: string[]; late?: true };
export type HubEvent = { serverId: string } & (
  | GameMsg
  | { type: Lifecycle }
  | ({ type: 'notice' } & Notice)
  | Announcement
  | HubOutput
  | Tps
  | Paused
);
/** A server's TPS, from heartbeats, only when it moved by 0.1 or more. The live feed keeps just the latest. */
export type Tps = { type: 'tps'; tps: number };
/**
 * A factorio server's heartbeat changed its `paused` (a Mod's never does): the dashboard fetches its card again. The
 * live feed keeps just the latest.
 */
export type Paused = { type: 'paused'; paused: boolean };

/**
 * `GET /api/checks` (only with the checks integration): each check's current state. `up` and the rest are null
 * until its first answer; `ms` is how long that took, `error` why it was down ("HTTP 503", "timed out", ECONNREFUSED).
 * `service` is the id of its linked service, if any.
 */
export type CheckStatus = {
  id: string;
  url: string;
  up: boolean | null;
  ms: number | null;
  error: string | null;
  checkedAt: number | null;
  service: string | null;
};

/**
 * `GET /api/services` (only with the systemd integration): each listed unit's systemd ActiveState (`state`: active,
 * inactive, failed, activating…) and SubState (`sub`), null until first read, and the ids of the checks linked to
 * it. Changes come as `state` events on the stream; a failure is also a notice.
 */
export type ServiceStatus = { id: string; unit: string; state: string | null; sub: string | null; checks: string[] };

/** What `POST /api/services/:id/<verb>` does to a service. */
export type ServiceVerb = 'start' | 'stop' | 'restart';

/**
 * What an event that isn't about a server is about; its `id` is that thing's config id (a Host's: the hub's own, or
 * its Agent's; a deploy's: its target, the environment or, for a Mod, the server id, for an Agent, its id; the
 * library's: `packs`).
 */
export type Target = 'host' | 'service' | 'check' | 'deploy' | 'library' | 'install';
/** Something a hub-core module wants people to know about the host, a service, a check or a deploy. */
export type TargetNotice = { severity: Severity } & (
  | { kind: 'checkDown'; url: string; error: string }
  | { kind: 'checkUp'; url: string; ms: number }
  | { kind: 'memoryHigh'; percent: number; minutes: number }
  | { kind: 'memoryOk'; percent: number }
  | { kind: 'diskLow'; mount: string; free: number; minFreeGB: number }
  | { kind: 'diskOk'; mount: string; free: number }
  | { kind: 'serviceFailed'; unit: string }
  /** About a Host (`id`: the Agent's): its Agent went silent or closed without `bye`, then came back. */
  | { kind: 'agentLost'; name: string }
  | { kind: 'agentBack'; name: string }
  /** About a Host (`id`: the Agent's): its Agent turned its server's game events off (`reason`, the Agent's words), then on again. */
  | { kind: 'eventsOff'; name: string; reason: string }
  | { kind: 'eventsOn'; name: string }
  /**
   * About a Host (`id`: the Agent's): its Agent's Node (`node`, from its hello) is behind `newest`, the newest Node
   * release of the same major on nodejs.org (the hub's nightly check).
   */
  | { kind: 'nodeUpdate'; name: string; node: string; newest: string }
  | { kind: 'deployStarted'; part: DeployPart; from: string | null; to: string; by: string }
  | { kind: 'deployFinished'; part: DeployPart; from: string | null; to: string; outcome: DeployOutcome }
  /** About the hub's Host: its last Off-host copy failed (`error`, its first log line), and then one went through. */
  | { kind: 'offhostCopyFailed'; error: string }
  /** About the hub's Host: no Off-host copy within `maxAgeHours` (`hours` since the last; null: none yet). */
  | { kind: 'offhostCopyLate'; hours: number | null }
  | { kind: 'offhostCopyOk'; snapshot: string | null; added: number | null }
);
/** What a deploy puts in place: the hub, the dashboard (`web`), a server's Mod or a Host's Agent. */
export type DeployPart = 'hub' | 'web' | 'mod' | 'agent';
export type DeployOutcome = 'running' | 'ok' | 'failed' | 'rolled back';
/**
 * A deploy in the history: `target` is the environment, the server id for a Mod, or the Agent's id; `from` the release it replaced
 * (null: unknown); `log` the last lines of what it did (or why it failed).
 */
export type DeployRow = {
  id: number;
  part: DeployPart;
  target: string;
  from: string | null;
  to: string;
  by: string;
  started: number;
  finished: number | null;
  outcome: DeployOutcome;
  log: string;
};
/** A published GitHub release of one part: its tag (`hub-v1.2.3`), when it was published, its assets' names. */
export type Release = { tag: string; publishedAt: number; assets: string[] };
/**
 * One minute of a host: the share of CPU time busy since the previous sample (0–1), the 1/5/15-minute load averages,
 * and memory and each watched mount's disk in bytes.
 */
export type HostSample = {
  ts: number;
  cpu: number;
  load: number[];
  memory: { used: number; total: number };
  disks: { mount: string; free: number; total: number }[];
};
/**
 * An event about the host, a service or a check: a notice, a host's `sample` or a check's `checked` result after
 * each request (the live feed keeps only the latest of each), or a service's new systemd `state` (ActiveState, e.g. active, failed) and `sub` (SubState, e.g. running, dead).
 */
export type TargetEvent = { target: Target; id: string } & (
  | ({ type: 'notice' } & TargetNotice)
  | { type: 'sample'; sample: HostSample }
  | { type: 'state'; state: string; sub: string }
  | { type: 'checked'; status: CheckStatus }
  | LibraryAdd
  | InstallStep
);
/**
 * A library add (`target` `library`, `id` `packs`): its progress (`detail`: "Downloading 412 MB of 1,024 MB"; the live
 * feed keeps only the latest), then once `finished`, with why it `failed` (`reason`). `add` numbers the adds of a hub run.
 */
export type LibraryAdd = { type: 'libraryAdd'; add: number; name: string; version: string; by: string } & (
  | { phase: 'progress'; detail: string }
  | { phase: 'finished'; outcome: 'ok' | 'cancelled' | 'failed'; reason: string }
);
/**
 * A New server install (`target` `install`, `id` the new server's): each step as it starts (`unpack`, `write`, `mod`),
 * then `done` or `failed` (`detail`: why). `name` is the server's name, `by` the user's.
 */
export type InstallStep = { type: 'install'; step: 'unpack' | 'write' | 'mod' | 'done' | 'failed'; detail: string; name: string; by: string };
/** Everything on the live stream: server events and the rest. */
export type LiveEvent = HubEvent | TargetEvent;
/** A live event as the feed keeps it: `at` is when it entered the feed (epoch ms, the hub's clock). */
export type FeedEvent = LiveEvent & { at: number };

/** An action taken on a server, for the audit log. `actor` is e.g. "discord:alice (123)", or "hub:daily" for the hub itself. */
export type AuditEntry = { actor: string; action: string; target: string; details: string };
/** An audit entry as stored: `id` is its cursor for paging back. */
export type AuditRow = AuditEntry & { id: number; ts: number };

export type TpsStats = { avg: number; min: number } | null;

export type StatusAnswer = { state: ServerState; uptimeDay: number | null; uptimeWeek: number | null };
export type TpsAnswer = { state: ServerState; lastHour: { ts: number; tps: number }[]; hour: TpsStats; day: TpsStats };
export type PlaytimeAnswer =
  | { found: true; player: string; totalMs: number; weekMs: number; lastSeen: { online: true } | number | null }
  | { found: false; reason: 'noInput' | 'notLinked' };
/**
 * A Server with no Backup source (neither a Backup folder nor an Agent) has no Backup answers at all, rather than an
 * empty list. A factorio server's Backups are the saves its Agent last pushed (none, and `free` null, before its first).
 */
export type BackupsAnswer =
  | { configured: false }
  | {
      configured: true;
      backups: Backup[];
      free: number | null;
      /** Bytes per day. */
      growth: number | null;
      /** The free space (bytes) under which the hub warns: the server's `backupMinFreeGB`. */
      minFree: number;
      /** The hub host's last Off-host copy, for a server whose Backups are in a folder there, with `offhostCopy` on. */
      offhost?: OffhostCopyStatus;
    };
/**
 * The last Off-host copy as the hub read it from the copy job's status file (`hub/src/backups/offhost.ts`). `state`:
 * ok (a `partial` copy too: a file couldn't be read, the rest was copied; and one or two failed runs in a row after a
 * good copy within `maxAgeHours`, as the copy target may sleep), failed (from the third failed run in a row, or an
 * unreadable status file: `error` says why), or late (none yet, or the last good one over `maxAgeHours` ago).
 * `outcome` is the last run's own word, null before its first; `finished` its end; `lastOk` the last good copy's end;
 * `failures` the failed runs since; `added` the bytes the last run sent, after deduplication.
 */
export type OffhostCopyStatus = {
  state: 'ok' | 'failed' | 'late';
  outcome: 'ok' | 'partial' | 'failed' | null;
  finished: number | null;
  lastOk: number | null;
  failures: number;
  snapshot: string | null;
  added: number | null;
  error: string | null;
};
/** A server's state over time: up, down (stopped, crashed, offline), hung, or unknown (the hub wasn't running). */
export type UptimeState = 'up' | 'down' | 'hung' | 'unknown';
/**
 * A server's history over a period, each series oldest first. `tps` is its samples (averaged into time buckets over
 * 25 hours), null without the mod; `players` and `uptime` are step series: a point wherever the value changes, the
 * first at the period's start (uptime: if known), `players` ending with the live count.
 */
export type HistoryAnswer = {
  tps: { ts: number; tps: number }[] | null;
  players: { ts: number; count: number }[];
  uptime: { ts: number; state: UptimeState }[];
};
/** `/top` periods: the last 24 hours, the last 7 days, all time. */
export type Period = 'day' | 'week' | 'all';
