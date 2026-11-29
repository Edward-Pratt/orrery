// Servers: their features, cards and detail, logs, players, history, the audit log, the event stream, chat, commands,
// restarts, restores and save uploads: part of the HTTP API's types, which `api.ts` re-exports for the dashboard (type-
// only). Pure types: it imports only pure type files, so `tsconfig.api.json` compiles it without Node's types.

import type {
  AuditRow,
  RestoreStep,
  SaveInfo,
  BackupsAnswer,
  HistoryAnswer,
  FeedEvent,
  Game,
  LogFile,
  Period,
  PlaytimeAnswer,
  Rate,
  ServiceStatus,
  StatusAnswer,
  TpsAnswer,
} from './types.ts';
import type { PackRollback } from './api-packs.ts';

/**
 * What a server has: chat, the rate (`tps`) and the console for a Minecraft server with the Mod (a token configured)
 * and for a factorio server; quests for a Minecraft server with the Mod only; game updates (`update`, the Game tab)
 * and game settings (`settings`, the Settings tab) for a factorio server only.
 */
export type Features = {
  chat: boolean;
  tps: boolean;
  quests: boolean;
  console: boolean;
  update: boolean;
  /** Left out by a hub before `hub-v2.16.0`, which has no game settings. */
  settings?: boolean;
  /** Uploading a save (a factorio server's Saves tab); left out by a hub before `hub-v2.19.0`. */
  upload?: boolean;
};

/** `POST /api/servers/:id/saves`: a finished upload (`POST /api/uploads`) to send to the server's Agent as a save. */
export type SaveUploadRequest = { upload: string };
/** Its 202 answer: the file's name; the rest arrives as `saveUpload` notices on the stream. */
export type SaveUploadAnswer = { file: string };

/**
 * `GET /api/servers/:id/saves/:name/info` (a factorio server's, `servers.restore`): the listed save's header as its
 * Agent reads it (`SaveInfo`), for the restore's confirm. 404 for an unknown server or save, 409 while its Agent isn't
 * connected or runs a release before the one that reads headers (the text names it), 502 with the Agent's refusal.
 */
export type SaveInfoAnswer = SaveInfo;

/** A countdown restart (or, with `stop`, a countdown stop of its service) in progress: when it fires and who scheduled it. */
export type PendingRestart = { at: number; by: string; stop: boolean };

/**
 * `GET /api/servers`: one card per server. `tps` is null without the TPS feature. `lagging` is true while the server
 * is in a lag alert (the rule and `lagTps`/`lagMinutes` thresholds of Discord's lag notice; refetch on the `lag` and
 * `lagRecovered` notices). `service` is the systemd service it runs as: its id and active state (null until the hub
 * has read it); the whole field is null with no linked service or with systemd off (refetch on that service's
 * `state` events). `rate` is its game's: what `tps` is called and its full speed (TPS 20 or UPS 60).
 */
export type ServerCard = {
  id: string;
  name: string;
  game: Game;
  rate: Rate;
  online: boolean;
  hung: boolean;
  /** A factorio server is paused (nobody on, or an admin's pause): show "Paused", not its rate. A change comes as a `paused` event. */
  paused: boolean;
  tps: number | null;
  players: string[];
  /** Share of the last 24 h the server was up (0–1), null if unknown. */
  uptimeDay: number | null;
  restart: PendingRestart | null;
  lagging: boolean;
  service: { id: string; state: string | null } | null;
  features: Features;
  /**
   * Without packs null; else whether a pack update runs on it (refetch on `packUpdateStarted`/`packUpdateFinished`),
   * and the restore offer after one rolled back (see `PackState.rolledBack`).
   */
  packUpdate: { running: boolean; rolledBack: PackRollback | null } | null;
};

/**
 * `GET /api/servers/:id`. `tps` is null without the TPS feature; `top` is the 10 most-played per period; `service`
 * is the service it runs as, if linked.
 */
export type ServerDetail = {
  card: ServerCard;
  service: ServiceStatus | null;
  status: StatusAnswer;
  tps: TpsAnswer | null;
  top: Record<Period, { player: string; ms: number }[]>;
  backups: BackupsAnswer;
  /** Whether the server can have a pack: a folder, a linked service and a Mod token. Only then are there pack routes. */
  pack: boolean;
  /** Whether the server's logs can be read (`GET /api/servers/:id/logs`): it has a folder, or an Agent runs it. */
  logs: boolean;
};

/**
 * `GET /api/servers/:id/logs`: the server folder's readable logs, newest first: the files directly in `logs/`
 * (`*.log`, `*.log.gz`) and its crash reports (`crash-reports/*.txt`, `hs_err_pid*.log`). Symlinks and folders are
 * left out. A server an Agent runs: the files the Agent serves (`factorio-current.log`, `factorio-previous.log`,
 * `agent.log`), newest first, and no crash reports; 502 if the Agent can't answer. 404 for an unknown server or one
 * with neither a folder nor an Agent. Not audited.
 */
export type ServerLogFiles = LogFile[];

/**
 * `GET /api/servers/:id/logs/:name`: the last 1000 lines of one listed file, oldest first, a `.gz` decompressed (the
 * shape of `ServiceLogs`). The name must be one the listing holds right now: anything else (`..`, a slash, a symlink)
 * is 404, as is an unknown server or one with neither a folder nor an Agent. 502 if the file can't be read (e.g. a
 * broken `.gz`) or the Agent can't answer.
 */
export type ServerLog = { lines: string[] };

/** `GET /api/servers/:id/players/:name`: playtime and last seen; 404 for a name never seen on the server. */
export type PlayerAnswer = PlaytimeAnswer;

/**
 * `GET /api/servers/:id/history[?hours=1–2160]`: the last `hours` (default 24), see `HistoryAnswer`. `asOf` is the
 * newest event id when it was read: stream events up to it are already counted in. 404 unknown, 400 bad hours.
 */
export type ServerHistory = HistoryAnswer & { asOf: number };

/**
 * `GET /api/audit[?server=id][&actor=who][&before=id]`: a batch (200) of entries, newest first, and whether `older`
 * ones remain. `before` is an entry's `id`: only entries strictly older than it come back. 404 unknown server, 400 bad
 * `before`.
 */
export type AuditLog = { entries: AuditRow[]; older: boolean };

/**
 * The `data` of each `GET /api/events` message (JSON); the message's SSE `id` is its event id. A server's events
 * have `serverId`; the host's, a service's and a check's have `target` and `id` instead. `tps` events come from
 * heartbeats when TPS moved by 0.1 or more, and `paused` ones when a factorio server's heartbeat changed its `paused`;
 * a replay holds only each online server's latest of each. `at` is when the hub saw
 * the event (epoch ms), the same in a replay. A `say` (chat sent into the game) has its `source`: `discord` or `dashboard`.
 */
export type LiveEvent = FeedEvent;

/**
 * Every request but GET/HEAD — the actions below, logout too — must send `Origin` (the dashboard's) and
 * `content-type: application/json`, even with no body (else 403/415). Actions answer 404 for an unknown server,
 * 409 if it is offline, 400 for bad input and 502 if it doesn't answer.
 */
/** `POST /api/servers/:id/chat`: said in game as the user (the name their Discord id linked, else their username). 204. */
export type ChatRequest = { message: string };

/**
 * `POST /api/servers/:id/command`: a console command, answered with `CommandOutput`; later output comes as `console`
 * events. 400 for an empty one, and for a factorio server's over 256 characters (its Agent runs no longer one; the
 * answer's text says so).
 */
export type CommandRequest = { command: string };

/** `POST /api/servers/:id/restart`: a countdown restart in 0–60 whole minutes. 204; cancel with `POST …/restart/cancel`. */
export type RestartRequest = { minutes: number };

/**
 * `POST /api/servers/:id/restore` (only with systemd): puts the named backup (one of the server's listed ones) back over
 * its world with `deploy/restore-backup.sh`, keeping the current world as a pre-restore copy; answered with the
 * script's output (`CommandOutput`: its next steps). A factorio server's Agent instead copies the named save as the
 * newest, which its next start loads (nothing is overwritten), after copying the current world as a pre-restore save;
 * it refuses a save made with a newer Factorio, or holding mods the server lacks unless `dropMods` lists exactly those
 * (`SaveInfo.missing`). Without `stop` and `start`: only while the server's linked service is stopped (inactive or
 * failed), else 409, as without a linked service or with a restore already running; 404 for an unknown server or
 * backup; 502 with the script's error output (or the Agent's error) if it fails. With `stop` (stop it first, with the
 * usual countdown while players are on) or `start` (start it after): a job, which also needs `services.control` on the
 * server (else 403), answered 202 (`RestoreStarted`) once its
 * checks pass (a factorio save's header among them, before anything stops), its steps then `restoreStep` notices.
 * Every attempt is audited.
 */
export type RestoreRequest = { name: string; stop?: boolean; start?: boolean; dropMods?: string[] };
/** A restore job's 202 answer: the steps it will run, in order; each follows as `restoreStep` notices. */
export type RestoreStarted = { steps: RestoreStep[] };

/**
 * The answer to a command, to `POST /api/servers/:id/backup` (a Mod's `backup start` output; a factorio server's save
 * has none) and to a restore (the script's output; an Agent's restore, one line).
 */
export type CommandOutput = { output: string[] };
