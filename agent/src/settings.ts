// A factorio server's game settings (docs/notes/factorio-world-settings.md, stage A; docs/protocol.md "Game
// settings"): server-settings.json and server-adminlist.json in the server's config folder, read as untrusted (the
// container writes them), written only from checked fields, applied live where Factorio has a `/config set` option,
// and put back as they were at the last good start when the next start fails.
//
// `GameSettings`, a factorio server's game settings, the state and the order of its flows; the rules are
// `settings-rules.ts`'s, the files (and `<state>/settings.json`) `settings-files.ts`'s, the live commands
// `settings-live.ts`'s, each re-exported here; a write is `settings-set.ts`'s and what the start gate's events do
// `settings-start.ts`'s, both through `SettingsCtx` (`settings-ctx.ts`). `autoPause` and `verification`: `auto_pause` and
// `require_user_verification` as the running server started with them (null when unknown). `report` (the `settings`
// push, `game_password_set` only, never the password) on `start`, `refresh` (each welcome), after its own writes and
// when a start's file was read; pushes go out in order. `set` (`settingsSet`), one at a time (`busy` while one runs or
// waits: a game update, a restore and a deploy are refused meanwhile). The reply is `{ applied, pending }`, then the
// push. `StartGate`'s `start` reads the file as `startedWith`; its `good` and `late` make it `lastGood` when readable;
// its `failed` puts `lastGood` back and sets `rolledBack`. `<state>/settings.json` is written whole after each change,
// one write after another. `start` removes partial files an exit left in the config folder. Never logs a value: key
// names only.
import { join } from 'node:path';
import type { GameSettingsReport } from '../../hub/src/types.ts';
import { StartGate } from './gate.ts';
import type { UnitState } from './service.ts';
import { STATE_FILE, readAdminsFile, readSettingsFile, readState, removePartials, saveState, type State } from './settings-files.ts';
import type { GameSettingsOptions, SettingsCtx } from './settings-ctx.ts';
import type { SettingsAnswer } from './settings-live.ts';
import { setSettings } from './settings-set.ts';
import { onFailed, onGood, onLate, onStart } from './settings-start.ts';
import { ordered, restartPending, type Key, type Model } from './settings-rules.ts';
import { LIMITS, cut, printable, type Request } from './wire.ts';

export { ADMINS_FILE, KEYS, NAME_BYTES, RESTART_ONLY, SETTINGS_FILE, parseAdmins, parseSettings, renderSettings, type FileRead, type Model } from './settings-rules.ts';
export { LIVE, type SettingsAnswer } from './settings-live.ts';
export type { GameSettingsOptions } from './settings-ctx.ts';

/**
 * The game settings (`settingsSet`, and the `settings` push). Reads `server-settings.json` and the adminlist through
 * the config folder opened once, as untrusted files that drive display only. `set`: one at a time; refused while a
 * game update or a deploy runs (`ready`) and while the unit starts or stops (a fresh `systemctl show`); then the file
 * written from the checked fields alone and the start gate armed; then, with the unit active, each changed key with a
 * live option (and each one a write before couldn't apply) as `/config set`, counted applied only on Factorio's own
 * reply for it, and the admins as `/promote` and `/demote`, counted applied once the adminlist shows them; a failure,
 * or 20 s spent, leaves the rest pending. With the unit stopped the adminlist is written instead. At each start
 * (`StartGate`'s `start`) the file read then is `startedWith`; a good start makes it `lastGood` when fully readable
 * (a late one too, while there is none);
 * a failed start the gate watched puts `lastGood` back and reports `rolledBack`, until the next write.
 */
export class GameSettings {
  #o: Required<Omit<GameSettingsOptions, 'goodWithinMs'>>;
  #gate: StartGate;
  #state: State;
  #file: string;
  #c: SettingsCtx; // what the flows outside the class share with it (`settings-ctx.ts`)
  #queue: Promise<unknown> = Promise.resolve();
  #saving: Promise<void> = Promise.resolve();
  /** Pushes, one after another, so they go out in the order of the changes. */
  #pushing: Promise<void> = Promise.resolve();
  /** The read of the file a start began with: a good start waits for it. */
  #starting: Promise<void> = Promise.resolve();
  #stopped = false;
  /** `settingsSet`s running or queued. */
  #sets = 0;

  constructor(o: GameSettingsOptions) {
    this.#o = { now: Date.now, liveMs: 20_000, adminWaitMs: 2000, pollMs: 100, ...o };
    this.#file = join(o.state, STATE_FILE);
    this.#state = readState(this.#file);
    this.#gate = new StartGate({ armedAt: this.#state.armedAt, goodWithinMs: o.goodWithinMs, now: this.#o.now });
    this.#c = { o: this.#o, state: this.#state, gate: this.#gate, persist: () => this.#persist(), refresh: () => this.refresh() };
    this.#gate.on('start', (since) => void (this.#starting = onStart(this.#c, since)));
    this.#gate.on('good', (since, gated) => void this.#starting.then(() => onGood(this.#c, since, gated)));
    this.#gate.on('late', (since, gated) => void this.#starting.then(() => onLate(this.#c, since, gated)));
    this.#gate.on('failed', (s) => void onFailed(this.#c, s));
  }

  /** Removes partial files a write left when the agent exited during it, then pushes the first report. */
  async start(): Promise<void> {
    await removePartials(this.#o.config);
    await this.refresh();
  }

  stop(): void {
    this.#stopped = true;
  }

  /** Each unit state in turn (the start gate's). */
  service(s: UnitState): void {
    this.#gate.service(s);
  }

  /** RCON answered (the start gate's evidence of a good start). */
  rconUp(): void {
    this.#gate.rconUp();
  }

  /** `auto_pause` as the running server started with it; null when that isn't known (the file decides then). */
  get autoPause(): boolean | null {
    return this.#state.startedWith?.model?.fields.auto_pause ?? null;
  }

  /** `require_user_verification` as the running server started with it; null when that isn't known. */
  get verification(): boolean | null {
    return this.#state.startedWith?.model?.fields.require_user_verification ?? null;
  }

  /** The files read now, as the `settings` push. */
  async report(): Promise<GameSettingsReport> {
    const rolledBack = this.#state.rolledBack; // as it was before the files were read: never newer than they are
    const [file, admins] = await Promise.all([readSettingsFile(this.#o.config), readAdminsFile(this.#o.config)]);
    const m = file.model;
    return {
      settings: m ? { ...m.fields, game_password_set: m.password !== '' } : null,
      admins: admins ?? [],
      problem: file.problem === null ? null : cut(printable(file.problem), LIMITS.detail),
      pending: this.#pending(m),
      extra: file.extra,
      rolledBack,
    };
  }

  /** Reads the files and pushes them (on each connect, and after the Agent's own changes). */
  refresh(): Promise<void> {
    const run = this.#pushing.then(async () => {
      if (this.#stopped) return;
      try {
        this.#o.push(await this.report());
      } catch (err) {
        console.error(`[settings] can't read the game settings: ${printable((err as Error).message)}`);
      }
    });
    this.#pushing = run;
    return run;
  }

  /** A `settingsSet`, after any running one. */
  set(req: Request<'settingsSet'>): Promise<SettingsAnswer> {
    this.#sets++;
    const run = this.#queue.then(() => setSettings(this.#c, req)).finally(() => this.#sets--);
    this.#queue = run.catch(() => {});
    return run;
  }

  /** Whether a `settingsSet` runs or waits: a game update, a restore and a deploy are refused meanwhile. */
  get busy(): boolean {
    return this.#sets > 0;
  }

  /** The keys saved but not in the running server: restart-only ones that differ from what it started with, and failed live ones. */
  #pending(m: Model | null): string[] {
    return ordered([...(m ? this.#restartPending(m, []) : []), ...this.#state.failedLive]);
  }

  /** The restart-only keys of `m` the running server doesn't have: those that differ from what it started with, else those `changed`. */
  #restartPending(m: Model, changed: string[]): Key[] {
    return restartPending(this.#state.startedWith?.model, m, changed);
  }

  /** `<state>/settings.json`, written whole (mode 600: it holds the last good password), one write after another. */
  #persist(): void {
    const s = this.#state;
    const content = JSON.stringify({ ...s, armedAt: this.#gate.armedAt }) + '\n';
    const file = this.#file;
    this.#saving = this.#saving
      .then(() => saveState(this.#o.state, file, content))
      .catch((err: Error) => console.error(`[settings] can't write ${file}: ${(err as NodeJS.ErrnoException).code ?? err.message}`));
  }

  /** Resolves once the state file writes queued so far are done (tests). */
  get saved(): Promise<void> {
    return this.#saving;
  }
}
