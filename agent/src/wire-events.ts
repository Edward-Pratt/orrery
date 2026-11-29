// What the parts tell each other, for `index.ts`: the unit's state to `HubClient`, `GameEvents`, `GameSettings` and
// `RestoreGate`, and the agent's own stops (`ServiceWatch`'s `stopping`) to `HubClient.stopping`; each
// `/orrery-status` answer to `HubClient`, to `GameEvents` for its hello, to `GameSettings.rconUp` and
// `RestoreGate.rconUp`, to `Saves.played`, to `Updates.status` (the gate's evidence) and, as `installedOf`, to
// `HubClient.installed`; the saves list and each save's `backup`, the Factorio mod's game events and their `state`,
// and a stalled or down poll to `HubClient`; and a host sample every 60 s (`wireEvents` returns its interval, for the
// shutdown).
import type { HubClient } from './hub.ts';
import type { Parts } from './parts.ts';
import { installedOf } from './update.ts';

export function wireEvents({ service, status, saves, events, settings, restoreGate, updates, host }: Parts, hub: HubClient): NodeJS.Timeout {
  service.on('change', (s) => {
    hub.service(s);
    events.service(s);
    settings.service(s);
    restoreGate.service(s);
  });
  service.on('stopping', () => hub.stopping());
  status.on('status', (r, s) => {
    hub.status(r);
    events.rconUp();
    settings.rconUp();
    restoreGate.rconUp();
    saves.played(r.players.length > 0);
    updates.status(s);
    hub.installed(installedOf(s));
  });
  saves.on('saves', (m) => hub.saves(m));
  saves.on('backup', (b) => hub.backup(b));
  events.on('event', (e) => hub.event(e));
  events.on('state', (s) => hub.events(s));
  status.on('stalled', () => hub.stalled());
  status.on('down', () => hub.down());
  const sample = () =>
    host.sample().then(
      (s) => s && hub.sample(s),
      (err: Error) => console.error(`[host] sample failed: ${err.message}`),
    );
  void sample(); // the first CPU reading, which the next sample measures from
  return setInterval(() => void sample(), 60_000);
}
