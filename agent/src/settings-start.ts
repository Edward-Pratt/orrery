// What `GameSettings` does on each of the start gate's events (`gate.ts`'s `StartGate`; `settings.ts` wires them).
// `onStart`: the file read at a start is `startedWith` (kept with the run's change time, so an agent restarted during a
// run keeps it), emptying the failed ones; `onGood` makes that `lastGood` when fully readable (a password the rule lets
// through), and so does `onLate` while there is no `lastGood` yet (an agent deployed onto a server that has run past
// 300 s: its `startedWith` is the file as read at the agent's start); `onFailed` writes `lastGood` back as a write does
// (none: nothing written) and sets `rolledBack` to the time and Factorio's last `Error` line from `factorio-current.log`
// (`printable`, 2 KiB). Never logs a value: key names only.
import type { SettingsCtx } from './settings-ctx.ts';
import type { UnitState } from './service.ts';
import { lastError, readSettingsFile, writeIn } from './settings-files.ts';
import { SETTINGS_FILE, passwordOk, renderSettings } from './settings-rules.ts';
import { LIMITS, cut, printable } from './wire.ts';

export async function onStart(c: SettingsCtx, since: number): Promise<void> {
  if (c.state.startedWith?.since === since) return; // this run's, kept across an agent restart
  const file = await readSettingsFile(c.o.config);
  c.state.startedWith = { since, model: file.model };
  c.state.failedLive = [];
  c.persist();
  await c.refresh();
}

export function onGood(c: SettingsCtx, since: number, gated: boolean): void {
  if (startedOk(c, since)) c.state.lastGood = c.state.startedWith!.model;
  if (gated) console.log('[settings] the server started with the settings written last');
  c.persist();
}

/**
 * RCON first answered past `GOOD_WITHIN_MS` (a run the agent came to late, as after its own deploy onto a server that
 * has run for a while, or a slow load): never a good start, but with no `lastGood` yet the settings that run started
 * with become it, so the first write after such a deploy has something to put back. A later good start replaces it.
 */
export function onLate(c: SettingsCtx, since: number, gated: boolean): void {
  if (c.state.lastGood === null && startedOk(c, since)) {
    c.state.lastGood = c.state.startedWith!.model;
    console.log('[settings] no good start seen yet: the settings the running server started with are the last good ones');
  }
  if (gated) console.log('[settings] the server started with the settings written last, after more than 300 s');
  c.persist();
}

/** Whether the run with this change time started with settings the Agent may put back: fully readable, a password by its rule. */
function startedOk(c: SettingsCtx, since: number): boolean {
  const started = c.state.startedWith;
  return started?.since === since && started.model !== null && passwordOk(started.model.password);
}

export async function onFailed(c: SettingsCtx, s: UnitState): Promise<void> {
  const at = new Date(c.o.now()).toISOString();
  const line = await lastError(c.o.log);
  const good = c.state.lastGood;
  let detail: string;
  if (!good) detail = `${at}: the start failed, and no earlier start had readable settings to put back (${line})`;
  else {
    try {
      await writeIn(c.o.config, SETTINGS_FILE, renderSettings(good));
      detail = `${at}: ${line}`;
    } catch (err) {
      detail = `${at}: ${line}; putting the settings back failed (${(err as Error).message})`;
    }
  }
  c.state.rolledBack = cut(printable(detail), LIMITS.detail);
  console.error(`[settings] the server didn't start (${s.active} ${s.sub}, ${s.result}) after a write: ${c.state.rolledBack}`);
  c.persist();
  await c.refresh();
}
