// The parts' start and stop, for `index.ts`. `startAll`: the hub client, the unit, the status poll, game events and
// saves, then `Updates.start` (ending an update a restart cut short), `Deploys.start` (polling for a deploy's
// outcome) and `GameSettings.start`. `stopOnSignals`: on SIGTERM or SIGINT, once, the host samples and every part
// stopped, the commands' RCON closed, then `HubClient.stop` (`bye`, both connections closed) and exit 0.
import type { HubClient } from './hub.ts';
import type { Parts } from './parts.ts';

export function startAll(p: Parts, hub: HubClient): void {
  hub.start();
  p.service.start();
  p.status.start();
  p.events.start();
  p.saves.start();
  void p.updates.start();
  p.deploys.start();
  void p.settings.start();
}

export function stopOnSignals(p: Parts, hub: HubClient, sampling: NodeJS.Timeout): void {
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[agent] ${signal}: saying bye`);
    clearInterval(sampling);
    p.status.stop();
    p.service.stop();
    p.events.stop();
    p.saves.stop();
    p.updates.stop();
    p.deploys.stop();
    p.settings.stop();
    p.commands.close();
    void hub.stop().then(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
