// `Operations`: the agent's one table of which of its long operations waits for which (`BLOCKED_BY`), the hub's
// `hub/src/operations.ts` again for this one server (`docs/notes/operation-lock.md`). An operation is busy through a
// source its part keeps (`source(op, busy)`: a game update from its check to its end, a settings save while it runs
// or waits, a restore copying, an upload open or being stored) or a hold `run` takes for one request (from its check
// to its end). `blocked(op, mine?)` names the first busy one in its row ("a game update is running"), `mine` aside;
// `ready(op)`, for a part that has marked itself busy already (`Updates.idle`, `GameSettings.ready`), throws it, then,
// for an operation that waits for deploys, `unitIdle` (`Deploys.idle`: "a deploy is running (<unit> is <state>)", the
// agent's own deploy unit, which outlives a restart). `run(op, fn)`: checks, holds `op`, waits like `ready`, checks
// again (whatever began meanwhile) and calls `fn` in that same step, so a part that marks itself only inside `fn` is
// never caught between; the hold goes when `fn` settles. A deploy's own refusals (its unit, its tag) stay `Deploys`'.
// A read is no operation: `saveInfo` (a save's header) waits for nothing and holds nothing off.

/** The agent's long operations. */
export type Op = 'update' | 'settings' | 'restore' | 'upload' | 'deploy';

/**
 * What each waits for. A deploy restarts the agent, cutting short whatever runs; a game update swaps the server's
 * files; a settings save writes its config folder and runs live commands.
 */
export const BLOCKED_BY: Readonly<Record<Op, readonly Op[]>> = {
  update: ['settings', 'deploy'],
  settings: ['update', 'deploy'],
  restore: ['update', 'settings', 'deploy'],
  upload: ['update', 'settings', 'deploy'], // as the hub's row has it
  deploy: ['update', 'settings', 'restore', 'upload'],
};

/** Each one busy, in a refusal's words. */
const RUNNING: Record<Op, string> = {
  update: 'a game update is running',
  settings: 'a game settings save is running',
  restore: 'a restore is running',
  upload: 'a save is being uploaded',
  deploy: 'a deploy is running',
};

type Hold = { op: Op };

export class Operations {
  #sources: [Op, () => boolean][] = [];
  #holds = new Set<Hold>();
  #unitIdle: () => Promise<void>;

  /** `unitIdle`: rejects while one of the agent's deploy units runs (`Deploys.idle`). */
  constructor(unitIdle: () => Promise<void>) {
    this.#unitIdle = unitIdle;
  }

  /** A part's own state of `op`, read at each check. */
  source(op: Op, busy: () => boolean): void {
    this.#sources.push([op, busy]);
  }

  /** Why `op` can't go now, naming the first busy one in its row; null: it can. */
  blocked(op: Op, mine?: Hold): string | null {
    for (const other of BLOCKED_BY[op]) {
      const held = [...this.#holds].some((h) => h !== mine && h.op === other);
      if (held || this.#sources.some(([o, busy]) => o === other && busy())) return RUNNING[other];
    }
    return null;
  }

  /** For a part already marked busy: rejects while `op` is blocked, then waits for the deploy units if `op` does. */
  async ready(op: Op): Promise<void> {
    const why = this.blocked(op);
    if (why) throw new Error(why);
    if (BLOCKED_BY[op].includes('deploy')) await this.#unitIdle();
  }

  /** Runs `fn` as `op`: checked, held, waited like `ready`, checked again and called in that step; released when it settles. */
  async run<T>(op: Op, fn: () => T | Promise<T>): Promise<T> {
    const hold: Hold = { op };
    const why = this.blocked(op);
    if (why) throw new Error(why);
    this.#holds.add(hold);
    try {
      if (BLOCKED_BY[op].includes('deploy')) await this.#unitIdle();
      const now = this.blocked(op, hold); // what began while the units were listed
      if (now) throw new Error(now);
      return await fn();
    } finally {
      this.#holds.delete(hold);
    }
  }
}
