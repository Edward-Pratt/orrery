// `Operations`: the one lock for the hub's long operations (`docs/notes/operation-lock.md`). Each operation takes a
// named `Hold`, on a server or (a hub deploy, a library add, a New server install) on the whole hub, from the moment
// it is checked until it ends, and gives it back with `release()` (once; again changes nothing). `BLOCKED_BY` is the
// one table of what waits for what: an operation is blocked by a hold of a kind in its row on the same server, or on
// any server when either of the two is global. The table is directed, as the hub's checks have always been (a hub
// deploy waits for a settings save's end, a settings save doesn't wait for a hub deploy's end): see the note.
// `blocked(op, server, mine?)` names the first hold in its way, in the words a refusal gives ("A restore is running on
// GTNH", then `: <what to do>` for the operations a person starts and then waits for), ignoring `mine` (the caller's own
// hold, for a check again after an await); `take` checks and holds in one step, throwing the caller's own error (each
// keeps its class and its 409); `held` and `holder` read the holds for display (`DeploysAnswer.packing`,
// `RestartScheduler`'s `paused`, `OneAtATime`). Holds are counted: two of one kind may stand at once where its row
// doesn't name itself. What isn't a hold stays with its operation: a countdown (`RestartScheduler.pending`), an
// Agent's connection, a unit's state, and each class's own words for its own kind running (checked first). Hub core.

/** The hub's long operations. */
export type Op =
  | 'hubDeploy'
  | 'modDeploy'
  | 'agentDeploy'
  | 'packUpdate'
  | 'gameUpdate'
  | 'restore'
  | 'settingsSave'
  | 'saveUpload'
  | 'libraryAdd'
  | 'install';

/** Those held on the whole hub, never on one server. */
const GLOBAL: ReadonlySet<Op> = new Set<Op>(['hubDeploy', 'libraryAdd', 'install']);

/**
 * What each operation waits for: a hold of any of these on its server (or anywhere, when either is global). A hub
 * deploy's restart would cut the others short; a deploy onto a server, an update, a restore, a settings save and an
 * upload each write that server's files or stop it.
 */
export const BLOCKED_BY: Readonly<Record<Op, readonly Op[]>> = {
  hubDeploy: ['restore', 'packUpdate', 'gameUpdate', 'saveUpload', 'libraryAdd', 'install'],
  modDeploy: ['packUpdate', 'gameUpdate'],
  agentDeploy: ['packUpdate', 'gameUpdate', 'restore', 'settingsSave', 'saveUpload'],
  packUpdate: ['packUpdate', 'restore', 'modDeploy', 'hubDeploy'],
  gameUpdate: ['gameUpdate', 'restore', 'settingsSave', 'saveUpload', 'hubDeploy', 'agentDeploy'],
  restore: ['packUpdate', 'gameUpdate', 'settingsSave', 'saveUpload', 'restore', 'hubDeploy', 'agentDeploy'],
  settingsSave: ['settingsSave', 'packUpdate', 'gameUpdate', 'restore', 'saveUpload', 'hubDeploy', 'agentDeploy'],
  saveUpload: ['saveUpload', 'packUpdate', 'gameUpdate', 'settingsSave', 'restore', 'hubDeploy', 'agentDeploy'],
  libraryAdd: ['install'],
  install: ['install', 'libraryAdd'],
};

/** A hold in a refusal's words (`name`: its server's). */
const RUNNING: Record<Op, (name: string) => string> = {
  hubDeploy: () => 'A hub deploy is running',
  modDeploy: (name) => `A Mod deploy onto ${name} is running`,
  agentDeploy: (name) => `${name}'s Agent is being deployed`,
  packUpdate: (name) => `A pack update is running on ${name}`,
  gameUpdate: (name) => `A game update is running on ${name}`,
  restore: (name) => `A restore is running on ${name}`,
  settingsSave: (name) => `A save of ${name}'s game settings is under way`,
  saveUpload: (name) => `A save upload is running on ${name}`,
  libraryAdd: () => 'A library add is running',
  install: () => 'A New server install is running',
};

/** What a refusal tells whoever asked for the operation; none for those whose refusal is shown as a state. */
const THEN: Partial<Record<Op, string>> = {
  hubDeploy: 'deploy the hub once it is done',
  modDeploy: 'deploy the Mod once it is done',
  agentDeploy: 'deploy the Agent once it is done',
  restore: 'restore once it is done',
  saveUpload: 'upload once it is done',
  libraryAdd: 'add once it is done',
  install: 'install once it is done',
};

/** One operation's hold; `server` null for a global one. */
export type Hold = { readonly op: Op; readonly server: string | null; release(): void };

export class Operations {
  #holds = new Set<Hold>();
  #names: Map<string, string>;

  /** `servers`: their names, for the refusals' words. */
  constructor(servers: readonly { id: string; name: string }[] = []) {
    this.#names = new Map(servers.map((s) => [s.id, s.name]));
  }

  /** Why `op` can't start on `server` (or, for a global one, at all) now, naming the first hold in its way; null: it can. */
  blocked(op: Op, server?: string, mine?: Hold): string | null {
    const scope = GLOBAL.has(op) ? null : (server ?? null);
    for (const h of this.#holds) {
      if (h === mine || !BLOCKED_BY[op].includes(h.op)) continue;
      if (h.server !== null && scope !== null && h.server !== scope) continue;
      const then = THEN[op];
      return `${RUNNING[h.op](this.#name(h.server))}${then ? `: ${then}` : ''}.`;
    }
    return null;
  }

  /** Checks `op` and holds it in the same step; throws `refused(why)` when blocked. */
  take(op: Op, server: string | undefined, refused: (why: string) => Error): Hold {
    const why = this.blocked(op, server);
    if (why) throw refused(why);
    const hold: Hold = {
      op,
      server: GLOBAL.has(op) ? null : (server ?? null),
      release: () => void this.#holds.delete(hold),
    };
    this.#holds.add(hold);
    return hold;
  }

  /** Whether `op` is held on `server` (undefined: anywhere). */
  held(op: Op, server?: string): boolean {
    return this.holder(server, [op]) !== undefined;
  }

  /** The first hold of one of `ops` on `server` (undefined: anywhere), global ones included. */
  holder(server: string | undefined, ops: readonly Op[]): Hold | undefined {
    for (const h of this.#holds) if (ops.includes(h.op) && (server === undefined || h.server === null || h.server === server)) return h;
    return undefined;
  }

  #name(server: string | null): string {
    return server === null ? '' : (this.#names.get(server) ?? server);
  }
}
