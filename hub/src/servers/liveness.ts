// `ServerHub`'s timers, over its state (`ServerCtx`): `startLiveness` (`ServerHub.start`) runs hung detection and the
// grace period, whichever connections come (the Mod port's, the Agent port's), and returns what stops them;
// `clearTimers` (`ServerHub.close`) clears the timers the flows keep in the state: a game connection waiting on its
// Agent, a factorio server's lifecycle budget and the handlers of late output. Hub core.

import { checkHung } from './dispatch.ts';
import { emitLifecycle } from './lifecycle-budget.ts';
import type { ServerCtx } from './server-ctx.ts';

/** Starts hung detection and the grace period (`graceMs`); the returned function stops both. */
export function startLiveness(c: ServerCtx, graceMs: number): () => void {
  const timer = setInterval(() => checkHung(c), Math.min(5_000, c.hungMs / 2));
  // Servers still not connected after the grace period are down (else uptime stays 'unknown' forever); one that
  // can't connect stays unknown: a factorio server whose Agent isn't connected, a minecraft one with no Mod port.
  const grace = setTimeout(() => {
    for (const s of c.states.values()) {
      const canConnect = s.game === 'factorio' ? c.agentsUp.has(s.id) : c.listening;
      if (!c.conns.has(s.id) && canConnect) emitLifecycle(c, s.id, 'offline');
    }
  }, graceMs);
  return () => {
    clearInterval(timer);
    clearTimeout(grace);
  };
}

export function clearTimers(c: ServerCtx): void {
  for (const timer of c.settling.values()) clearTimeout(timer);
  for (const b of c.lifecycle.values()) clearTimeout(b.timer);
  for (const late of c.late.values()) clearTimeout(late.timer);
}
