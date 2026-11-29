// modular-exempt: the Agent's copy of the wire contract (docs/notes/hardening.md, section 12).
// The agent's side of the wire contract (docs/protocol.md, "Agent connection"): the hub's constants, the capped line
// reader, the line encoder and the checks on what the hub sends. The message types come from hub/src/types.ts through
// `import type` only: an agent release carries no hub code, so the constants are copies, checked by test/wire.test.ts.
//
// The agent's side of the wire: `PROTOCOL_VERSION`, `NODE_RELEASE` (a copy of the hub's: the hello's `node`),
// `LIMITS` (copies of the hub's, the line cap 1 MiB, an `update`'s
// URLs 2 KiB: `LIMITS.url`, as a signed mod link is longer than 256) and `GAME_SETTINGS` (a copy of the hub's rules
// for one game settings field: the integer ranges, the characters a name or description may not hold, a game
// password's, an admin name's and a settings key's patterns, and `nameBytes`, a changed name's most UTF-8 bytes);
// `LineReader`, which splits a socket's bytes into lines and throws `LineTooLong` once a line (its `\n` included)
// passes the cap, before its end arrives; `encode`, a message as one line within the cap, dropping a command output's
// or a reply's oldest `lines` to fit and refusing (null) anything else too big, never cutting JSON; `readAgentLine`
// and `readGameLine`, which check what the hub sends against the documented fields and limits and copy only those
// fields, or say why not with the request's `id` when it had a usable one. The game connection reads `welcome`,
// `reject`, `ToGame` (`say`, its `source` `discord` when left out, as docs/protocol.md allows; `notice`;
// `linkResult`), `cmd` (a `command` of one line, 1 to 256 characters: the hub strips control characters) and `save`.
// A `restore`'s `dropMods` is optional, at most `LIMITS.mods` strings. A `settingsSet` is checked field by field by
// `GAME_SETTINGS` (every key; a name trimmed; `game_password` left out, null or by its pattern; at most 100 admins
// by theirs); the rules across fields are left to its handler (`settings-rules.ts`); a `moderate`'s `action` one of
// the five, its `player` by the admins' rule and its `reason` at most `LIMITS.reason` (200; `moderation.ts` cleans it
// again); `settingsFieldOk` gives one field's rule to `settings-rules.ts`, which reads the file by them. Cutting to the hub's limits before sending: `cut`
// (surrogate-safe), `outputLines` (an RCON reply as `cmdResult` output: the first 500 lines, each 1 KiB) and
// `replyLines` (a `log` or `journal` reply's last lines, each 1 KiB, the oldest dropped until `{ lines }` fits the
// hub's 256 KiB for a reply's `data`), both `printable` line by line: `printable` makes every control character but a
// tab (C0, DEL, C1) and U+2028/9 `?`, for anything RCON or a container-written file puts in a line the agent logs or
// reports (tabs stay: Lua tracebacks use them).
import type { AgentHello, AgentMsg, AgentRequest, GameSettingsFields, Hello, HubAgentMsg, HubMsg, ModMsg } from '../../hub/src/types.ts';

/** The protocol version in both hellos: the hub's `PROTOCOL_VERSION`, which `agentHello` shares with the Mod's. */
export const PROTOCOL_VERSION = 1;

/**
 * The hub's `NODE_RELEASE`: what the hello's `node` may be, a release's `process.version` of at most 32 characters. The
 * hub refuses a hello with any other, so the agent leaves `node` out on a Node this doesn't match (a nightly build).
 */
export const NODE_RELEASE = /^(?=.{1,32}$)v\d+\.\d+\.\d+$/;

/** The hub's field limits (`LIMITS` in hub/src/protocol.ts): characters (UTF-16 code units), entries, or bytes. */
export const LIMITS = {
  player: 64,
  message: 1024,
  players: 200,
  output: 500,
  line: 1024,
  replyData: 256 * 1024,
  logLines: 1000,
  saves: 500,
  mods: 500,
  detail: 2048,
  deployLog: 16 * 1024,
  disks: 32,
  logFiles: 32,
  /** An `update`'s download URLs (`factorio.url`, `mods[].url`): a mod's signed link is longer than `text`. */
  url: 2048,
  /** Game settings: the server's name, the admins, the `pending` (and `applied`) keys, the `extra` keys. */
  serverName: 100,
  admins: 100,
  /** Moderation: the bans in a `playerLists` answer, and a ban's (or a `moderate`'s) reason in characters. */
  bans: 500,
  reason: 200,
  pending: 16,
  extra: 32,
  text: 256,
  /** A `saveChunk`'s base64 `data` (512 KiB at most before it), and an uploaded save's size. */
  saveChunk: 700_000,
  saveBytes: 1024 * 1024 * 1024,
  /** Bytes in one line on the Agent port, its `\n` included, either way: the hub destroys a socket that sends more. */
  lineBytes: 1024 * 1024,
} as const;

/**
 * The hub's rules for one field of a factorio server's game settings (`GAME_SETTINGS` in hub/src/protocol.ts): each
 * integer key's range, the characters a name or description may not hold, a game password, an admin's name, a key,
 * and a changed name's most bytes.
 */
export const GAME_SETTINGS = {
  ranges: {
    max_players: [0, 1000],
    autosave_interval: [0, 1440],
    autosave_slots: [1, 100],
    afk_autokick_interval: [0, 1440],
  },
  control: /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/,
  password: /^[\x21-\x7e]{1,64}$/,
  admin: /^[A-Za-z0-9_.-]{1,60}$/,
  key: /^[a-z_]{1,64}$/,
  /** A new name's most UTF-8 bytes: Factorio 2.1.24 keeps no more, from the file and from `/config set`. */
  nameBytes: 50,
} as const;

/** Everything the agent sends on either connection. */
export type OutMsg = AgentHello | AgentMsg | Hello | ModMsg;

export class LineTooLong extends Error {}

/**
 * Splits a socket's bytes into lines, a line ending at `\n`. A line of more than `max` bytes (its `\n` included)
 * throws `LineTooLong` as soon as its unfinished part reaches that size, so a huge line is never held. Blank lines are
 * skipped.
 */
export class LineReader {
  #max: number;
  #parts: Buffer[] = [];
  #size = 0;

  constructor(max: number = LIMITS.lineBytes) {
    this.#max = max;
  }

  push(chunk: Buffer): string[] {
    const lines: string[] = [];
    let start = 0;
    for (let nl = chunk.indexOf(0x0a); nl !== -1; nl = chunk.indexOf(0x0a, start)) {
      const piece = chunk.subarray(start, nl);
      if (this.#size + piece.length + 1 > this.#max) throw new LineTooLong(`a line over ${this.#max} bytes`);
      const line = this.#size === 0 ? piece.toString('utf8') : Buffer.concat([...this.#parts, piece]).toString('utf8');
      this.#parts = [];
      this.#size = 0;
      if (line.trim() !== '') lines.push(line);
      start = nl + 1;
    }
    const rest = chunk.subarray(start);
    if (rest.length > 0) {
      if (this.#size + rest.length + 1 > this.#max) throw new LineTooLong(`a line over ${this.#max} bytes`);
      this.#parts.push(Buffer.from(rest)); // a copy: the chunk's memory is not kept alive by a slice
      this.#size += rest.length;
    }
    return lines;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A message as the line to send, `\n` included, of at most `LIMITS.lineBytes` bytes. A command's `output` or a
 * reply's `data.lines` that doesn't fit loses its oldest (first) lines until it does; the JSON is never cut. Null: the
 * message can't fit, and is not to be sent.
 */
export function encode(msg: OutMsg): string | null {
  const line = JSON.stringify(msg) + '\n';
  if (Buffer.byteLength(line) <= LIMITS.lineBytes) return line;
  if (msg.type === 'cmdResult' || msg.type === 'cmdLate') return fit(msg.output, (output) => ({ ...msg, output }));
  if (msg.type === 'reply' && isObject(msg.data) && Array.isArray(msg.data.lines)) {
    const data = msg.data;
    return fit(data.lines as unknown[], (lines) => ({ ...msg, data: { ...data, lines } }));
  }
  return null;
}

/** `make(lines)` as a line, without as many of the first lines as it takes to fit. */
function fit<T>(lines: T[], make: (lines: T[]) => OutMsg): string | null {
  // Each line's bytes in the list, a comma counted for every one (one more than JSON has).
  const sizes = lines.map((l) => Buffer.byteLength(JSON.stringify(l)) + 1);
  let total = Buffer.byteLength(JSON.stringify(make([]))) + 1 + sizes.reduce((a, b) => a + b, 0);
  let drop = 0;
  while (drop < lines.length && total > LIMITS.lineBytes) total -= sizes[drop++]!;
  const line = JSON.stringify(make(lines.slice(drop))) + '\n';
  return Buffer.byteLength(line) <= LIMITS.lineBytes ? line : null;
}

// ---- What the hub sends, checked like the hub checks what it gets (hub/src/protocol.ts): a fresh object holding only
// the documented fields, each within its limit.

const BAD = Symbol('bad');
type Check = (v: unknown) => unknown;
type Fields<M> = { [K in Exclude<keyof M, 'type'>]-?: Check };
type Schemas<M extends { type: string }> = { [T in M['type']]: Fields<Extract<M, { type: T }>> };

const str =
  (max: number = LIMITS.text, min = 0): Check =>
  (v) =>
    typeof v === 'string' && v.length >= min && v.length <= max ? v : BAD;
const bool: Check = (v) => (typeof v === 'boolean' ? v : BAD);
const int =
  (min: number, max: number): Check =>
  (v) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v : BAD;
const matching =
  (re: RegExp): Check =>
  (v) =>
    typeof v === 'string' && re.test(v) ? v : BAD;
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === 'string' && values.includes(v) ? v : BAD;
const list =
  (item: Check, max: number): Check =>
  (v) => {
    if (!Array.isArray(v) || v.length > max) return BAD;
    const out: unknown[] = [];
    for (const x of v) {
      const c = item(x);
      if (c === BAD) return BAD;
      out.push(c);
    }
    return out;
  };
function pick(fields: Record<string, Check>, v: Record<string, unknown>): Record<string, unknown> | typeof BAD {
  const out: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(fields)) {
    const c = check(Object.hasOwn(v, key) ? v[key] : undefined);
    if (c === BAD) return BAD;
    if (c !== undefined) out[key] = c;
  }
  return out;
}
const object =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) ? pick(fields, v) : BAD;

/** A request's id: what its reply carries back. */
const id = str(LIMITS.text, 1);

// A `settingsSet`'s fields, each by its rule in `GAME_SETTINGS`; the rules across fields are settings-rules.ts's.
const oneLine =
  (max: number, min = 0): Check =>
  (v) =>
    typeof v === 'string' && !GAME_SETTINGS.control.test(v) ? str(max, min)(v) : BAD;
const range = (key: keyof typeof GAME_SETTINGS.ranges): Check => int(GAME_SETTINGS.ranges[key][0], GAME_SETTINGS.ranges[key][1]);
const settingsFields = {
  name: (v) => (typeof v === 'string' && v === v.trim() ? oneLine(LIMITS.serverName, 1)(v) : BAD),
  description: oneLine(LIMITS.text),
  max_players: range('max_players'),
  require_user_verification: bool,
  autosave_interval: range('autosave_interval'),
  autosave_slots: range('autosave_slots'),
  afk_autokick_interval: range('afk_autokick_interval'),
  auto_pause: bool,
  auto_pause_when_players_connect: bool,
  only_admins_can_pause_the_game: bool,
  allow_commands: oneOf('true', 'false', 'admins-only'),
} satisfies Fields<GameSettingsFields>;
/**
 * Whether `value` passes the hub's rule for one game settings field (`settings-rules.ts` reads server-settings.json by
 * these rules, so what it reports is what the hub takes).
 */
export const settingsFieldOk = (key: keyof GameSettingsFields, value: unknown): boolean => settingsFields[key](value) !== BAD;
/** Left out: keep the file's; null: remove it; else a password by the rule. */
const gamePassword: Check = (v) => (v === undefined || v === null ? v : matching(GAME_SETTINGS.password)(v));

/** An upload's id: the hub's upload, 32 hex digits (it names the partial file, so nothing else may). */
const uploadId = matching(/^[0-9a-f]{32}$/);
/** A `saveChunk`'s `data`: base64, at most `LIMITS.saveChunk` characters. */
const base64: Check = (v) => (str(LIMITS.saveChunk, 1)(v) === BAD ? BAD : matching(/^[A-Za-z0-9+/]+={0,2}$/)(v));

/** The Agent connection: the handshake's answer, then the hub's requests. */
const AGENT: Schemas<HubAgentMsg> = {
  welcome: {},
  reject: { reason: str(LIMITS.detail) },
  serviceAct: { id, action: oneOf('start', 'stop', 'restart') },
  journal: { id, unit: str() },
  logs: { id },
  log: { id, name: str() },
  // `dropMods`: the save's mods the server lacks that the restore may drop; left out by an older hub (none).
  restore: { id, name: str(), dropMods: (v) => (v === undefined ? undefined : list(str(), LIMITS.mods)(v)) },
  saveInfo: { id, name: str() },
  update: {
    id,
    factorio: object({ version: str(), url: str(LIMITS.url), sha256: str() }),
    mods: list(object({ name: str(), version: str(), sha1: str(), url: str(LIMITS.url) }), LIMITS.mods),
  },
  updateResume: { id },
  updateCancel: { id },
  deploy: { id, tag: str() },
  settingsSet: { id, settings: object(settingsFields), game_password: gamePassword, admins: list(matching(GAME_SETTINGS.admin), LIMITS.admins) },
  saveUploadStart: { id, upload: uploadId, name: str(LIMITS.text, 1), size: int(1, LIMITS.saveBytes), sha256: matching(/^[0-9a-f]{64}$/) },
  saveChunk: { id, upload: uploadId, offset: int(0, LIMITS.saveBytes), data: base64 },
  saveUploadEnd: { id, upload: uploadId },
  saveUploadCancel: { id, upload: uploadId },
  playerLists: { id },
  // A player's name by the admin rule; a reason by its length only (`moderation.ts` cleans it again, and uses one only with a kick or a ban).
  moderate: {
    id,
    action: oneOf('kick', 'ban', 'unban', 'promote', 'demote'),
    player: matching(GAME_SETTINGS.admin),
    reason: (v) => (v === undefined ? undefined : str(LIMITS.reason)(v)),
  },
};

/** The hub's messages on the game connection that the agent carries out in game, as the mod's RCON commands. */
export type ToGame = Extract<HubMsg, { type: 'say' | 'notice' | 'linkResult' }>;
/** What the hub sends on the game connection: the handshake's answer, `ToGame`, a console `cmd` and `save`. */
export type GameIn = Extract<HubMsg, { type: 'welcome' | 'reject' | 'cmd' | 'save' }> | ToGame;
/** A console command: one line (the hub strips control characters, so one here is not the hub's), 1 to 256 characters. */
const command: Check = (v) => (typeof v === 'string' && !/[\u0000-\u001f\u007f]/.test(v) ? str(LIMITS.text, 1)(v) : BAD);
const GAME: Schemas<GameIn> = {
  welcome: {},
  reject: { reason: str(LIMITS.detail) },
  cmd: { id, command },
  save: {},
  // docs/protocol.md lets `source` be left out (older hubs); the mod prints anything but `dashboard` as Discord.
  say: { author: str(), message: str(LIMITS.message), source: (v) => (v === undefined ? 'discord' : oneOf('discord', 'dashboard')(v)) },
  notice: { message: str(LIMITS.message) },
  linkResult: { player: str(LIMITS.player, 1), ok: bool, message: str(LIMITS.message) },
};

/** A line from the hub: the message, or why it isn't one (`id`: the request's, if it had a usable one, to answer). */
export type Read<M> = { msg: M } | { msg: null; id: string | null; why: string };

function read<M>(line: string, schemas: Record<string, Record<string, Check>>): Read<M> {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { msg: null, id: null, why: 'not JSON' };
  }
  if (!isObject(raw) || typeof raw.type !== 'string') return { msg: null, id: null, why: 'no type' };
  const rid = id(raw.id);
  const known = rid === BAD ? null : (rid as string);
  if (!Object.hasOwn(schemas, raw.type)) return { msg: null, id: known, why: 'unknown type' };
  const fields = pick(schemas[raw.type]!, raw);
  if (fields === BAD) return { msg: null, id: known, why: `invalid ${raw.type}` };
  return { msg: { type: raw.type, ...fields } as M };
}

/** A line on the Agent connection, checked against the documented fields and limits. */
export const readAgentLine = (line: string): Read<HubAgentMsg> => read(line, AGENT);
/** A line on the game connection, checked the same way. */
export const readGameLine = (line: string): Read<GameIn> => read(line, GAME);

/** The requests, for handler tables. */
export type Request<T extends AgentRequest['type']> = Extract<AgentRequest, { type: T }>;

// ---- Text cut to the hub's limits before it is sent.

/**
 * `text` safe to print on one line: every control character but a tab (C0, DEL, C1: newlines, terminal escapes) and
 * the line and paragraph separators made `?`. For whatever RCON or a container-written file put in a line the agent
 * logs or reports, so it can neither forge a line of `agent.log` nor drive a terminal. Tabs stay: Lua tracebacks in
 * Factorio's log and in a `/c` error are indented with them.
 */
export const printable = (text: string): string => text.replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029]/g, '?');

/** `text` cut to `max` characters (UTF-16 code units), never leaving half a surrogate pair. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const c = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(c) ? c.slice(0, -1) : c;
}

/**
 * An RCON reply as a `cmdResult`'s `output`: its lines (none for an empty reply), the first 500, each `printable` and
 * cut to 1 KiB, as the hub would keep them anyway; so `encode` never has to drop any but in a reply of wide characters.
 */
export function outputLines(reply: string): string[] {
  if (reply === '') return [];
  return reply.split('\n', LIMITS.output).map((l) => cut(printable(l.endsWith('\r') ? l.slice(0, -1) : l), LIMITS.line));
}

/**
 * Lines for a `log` or `journal` reply's `data`: the last `max` (at most 1000), each `printable` and cut to 1 KiB, and
 * the oldest dropped until `{ lines }` serialised fits the hub's 256 KiB for a reply's `data` (the hub refuses the whole
 * reply otherwise; `encode`'s own trim only keeps the line under 1 MiB).
 */
export function replyLines(lines: string[], max: number = LIMITS.logLines): string[] {
  const kept = lines.slice(-Math.min(max, LIMITS.logLines)).map((l) => cut(printable(l), LIMITS.line));
  let total = JSON.stringify({ lines: [] }).length;
  let from = kept.length;
  // Newest first: each line's JSON and its comma (one more than JSON has).
  while (from > 0 && total + JSON.stringify(kept[from - 1]).length + 1 <= LIMITS.replyData) total += JSON.stringify(kept[--from]).length + 1;
  return kept.slice(from);
}
