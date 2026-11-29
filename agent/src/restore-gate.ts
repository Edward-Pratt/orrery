// A restored save's first start (docs/notes/factorio-world-settings.md, "Restore, extended"): `RestoreGate`, a second
// `StartGate` (`gate.ts`) armed by the hub's restore once its copy has its name (`arm`, from `Saves`' `restored`), and
// fed the unit's states and RCON's answers like `GameSettings`' (`wire-events.ts`). A newer restore replaces an armed
// one. `good` or `late` for the watched start: `restoreResult` `ok`, "started with <copy>" ("… after more than 300 s"
// when late), or "started, but it loaded <other>" when the log's last `Loading map` (`loadedSave`) isn't the copy.
// `failed`: the copy is first set aside in `saves/` (through the folder opened once: linked to `failedName`,
// `.failed-<copy>.restore`, never over a file, then its own name removed), so the restart loads the newest save left,
// the old world; then `restoreResult` `rolled back` with Factorio's last error line (`lastError`), or `failed` when
// the copy couldn't be set aside (it is still the newest save, which the next start loads). Each detail is
// `printable` and cut to `LIMITS.detail`.
//
// `<state>/restore.json` (the agent's own folder: `{ copy, armedAt, results }`, written whole by `writeAtomic`, one
// write after another, removed when empty; read back shape-checked) keeps the arming across an agent restart, and
// each result until `deliver` says its write on the Agent connection succeeded: sent when made and again on each
// connect (`connected`, from `welcomed`), the newest 10 kept. The copy's name and the log are untrusted for display.
import type { AgentMsg } from '../../hub/src/types.ts';
import { readFileSync } from 'node:fs';
import { link, mkdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { GOOD_WITHIN_MS, StartGate } from './gate.ts';
import { writeAtomic } from './hub-files.ts';
import type { UnitState } from './service.ts';
import { loadedSave, within } from './saves-folder.ts';
import { failedName } from './saves-rules.ts';
import { lastError } from './settings-files.ts';
import { LIMITS, cut, printable } from './wire.ts';

export type RestoreResult = Extract<AgentMsg, { type: 'restoreResult' }>;

export type RestoreGateOptions = {
  /** The agent's state folder: `restore.json`. */
  state: string;
  /** Factorio's saves folder, where a copy that failed is set aside. */
  dir: string;
  /** `factorio-current.log`: the map loaded, the last error. */
  log: string;
  /** Sends a result; true once its write succeeded (`HubClient.deliver`). */
  deliver: (msg: AgentMsg) => Promise<boolean>;
  goodWithinMs?: number;
  now?: () => number;
};

type State = { copy: string | null; armedAt: number | null; results: RestoreResult[] };

export const RESTORE_FILE = 'restore.json';
/** The results kept while the hub can't be told. */
const MAX_RESULTS = 10;

const copyOk = (v: unknown): v is string => typeof v === 'string' && v.endsWith('.zip') && !v.includes('/') && v.length <= 1024 && printable(v) === v;
const resultOk = (v: unknown): v is RestoreResult => {
  const r = v as Record<string, unknown> | null;
  return typeof r === 'object' && r !== null && typeof r.name === 'string' && r.name.length <= LIMITS.text && (r.outcome === 'ok' || r.outcome === 'rolled back' || r.outcome === 'failed') && typeof r.detail === 'string' && r.detail.length <= LIMITS.detail;
};

/** `restore.json` read back, each part shape-checked; what fails is left out. */
export function readRestoreState(file: string): State {
  const state: State = { copy: null, armedAt: null, results: [] };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return state;
  }
  if (typeof raw !== 'object' || raw === null) return state;
  if (copyOk(raw.copy) && Number.isSafeInteger(raw.armedAt)) Object.assign(state, { copy: raw.copy, armedAt: raw.armedAt });
  if (Array.isArray(raw.results)) {
    state.results = raw.results.filter(resultOk).slice(-MAX_RESULTS).map((r) => ({ type: 'restoreResult', name: printable(r.name), outcome: r.outcome, detail: printable(r.detail) }));
  }
  return state;
}

export class RestoreGate {
  #o: Required<RestoreGateOptions>;
  #gate: StartGate;
  #state: State;
  #file: string;
  #writing: Promise<void> = Promise.resolve();
  #sending = new Set<RestoreResult>();

  constructor(o: RestoreGateOptions) {
    this.#o = { goodWithinMs: GOOD_WITHIN_MS, now: Date.now, ...o };
    this.#file = join(o.state, RESTORE_FILE);
    this.#state = readRestoreState(this.#file);
    this.#gate = new StartGate({ armedAt: this.#state.armedAt, goodWithinMs: this.#o.goodWithinMs, now: this.#o.now });
    this.#gate.on('good', (_since, gated) => void (gated && this.#started(false)));
    this.#gate.on('late', (_since, gated) => void (gated && this.#started(true)));
    this.#gate.on('failed', (s) => void this.#failed(s));
  }

  /** The copy whose start is watched; null when none is. */
  get armed(): string | null {
    return this.#state.copy;
  }

  /** The results not yet delivered. */
  get pending(): readonly RestoreResult[] {
    return this.#state.results;
  }

  /** Watches the next start for `copy`, the restore's copy that now has its name; written before it resolves. */
  async arm(copy: string): Promise<void> {
    this.#gate.arm();
    this.#state.copy = copy;
    this.#state.armedAt = this.#gate.armedAt;
    console.log(`[restore] the next start is watched: it should load ${printable(copy)}`);
    await this.#persist();
  }

  /** Each unit state in turn (the gate's). */
  service(s: UnitState): void {
    this.#gate.service(s);
  }

  /** RCON answered (the gate's evidence of a good start). */
  rconUp(): void {
    this.#gate.rconUp();
  }

  /** The Agent connection is up again: every result not yet delivered goes again. */
  connected(): void {
    this.#flush();
  }

  /** The watched start came up: which map it loaded says whether it was the copy. */
  async #started(late: boolean): Promise<void> {
    const copy = this.#take();
    if (copy === null) return;
    const loaded = await loadedSave(this.#o.dir, this.#o.log).catch(() => ({ path: null, name: null }));
    const after = late ? ' after more than 300 s' : '';
    const detail =
      loaded.name === copy
        ? `started with ${copy}${after}`
        : `started${after}, but it loaded ${loaded.name ?? loaded.path ?? 'no map its log names'} instead of ${copy}`;
    await this.#result({ type: 'restoreResult', name: copy, outcome: 'ok', detail });
  }

  /** The watched start failed: the copy set aside first (a restart is due), then the error line read. */
  async #failed(s: UnitState): Promise<void> {
    const copy = this.#take();
    if (copy === null) return;
    let aside = '';
    let outcome: RestoreResult['outcome'] = 'rolled back';
    try {
      aside = await setAside(this.#o.dir, copy);
    } catch (err) {
      // Not rolled back: the copy is still the newest save.
      outcome = 'failed';
      aside = `; ${copy} could not be set aside (${(err as Error).message}): the next start loads it again`;
    }
    const line = await lastError(this.#o.log);
    console.error(`[restore] the server didn't start with ${printable(copy)} (${s.active} ${s.sub}, ${s.result})`);
    await this.#result({ type: 'restoreResult', name: copy, outcome, detail: `${line}${aside}` });
  }

  /** The watched copy, disarmed. */
  #take(): string | null {
    const copy = this.#state.copy;
    this.#state.copy = null;
    this.#state.armedAt = null;
    return copy;
  }

  async #result(msg: RestoreResult): Promise<void> {
    const r: RestoreResult = { ...msg, name: cut(printable(msg.name), LIMITS.text), detail: cut(printable(msg.detail), LIMITS.detail) };
    this.#state.results = [...this.#state.results, r].slice(-MAX_RESULTS);
    console.log(`[restore] ${r.name}: ${r.outcome}, ${r.detail}`);
    await this.#persist();
    this.#flush();
  }

  /** Each result not delivered nor being sent: kept until its write succeeded. */
  #flush(): void {
    for (const r of this.#state.results) {
      if (this.#sending.has(r)) continue;
      this.#sending.add(r);
      void this.#o.deliver(r).then((written) => {
        this.#sending.delete(r);
        if (!written) return;
        this.#state.results = this.#state.results.filter((x) => x !== r);
        void this.#persist();
      });
    }
  }

  /** `restore.json` written whole after each change, one write after another; removed when it holds nothing. */
  #persist(): Promise<void> {
    const run = this.#writing.then(async () => {
      const { copy, armedAt, results } = this.#state;
      try {
        if (copy === null && results.length === 0) return await rm(this.#file, { force: true });
        await mkdir(this.#o.state, { recursive: true });
        await writeAtomic(this.#file, JSON.stringify({ copy, armedAt, results }) + '\n');
      } catch (err) {
        console.error(`[restore] can't write ${this.#file}: ${(err as Error).message}`);
      }
    });
    this.#writing = run;
    return run;
  }
}

/** Moves `copy` aside in `dir` as `failedName(copy)` (linked, never over a file, then its own name removed); a note. */
async function setAside(dir: string, copy: string): Promise<string> {
  return within(dir, async (base) => {
    try {
      await link(`${base}/${copy}`, `${base}/${failedName(copy)}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return `; ${copy} was gone already`;
      throw err;
    }
    await unlink(`${base}/${copy}`);
    return `; ${copy} was set aside as ${failedName(copy)}`;
  });
}
