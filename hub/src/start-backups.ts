// The Backups' wiring, for `startHub`: `watchBackups` builds `Stats` before the `BackupWatcher`, armed for each server
// with a Backup source (each one's due only after play: `played`; an Agent's also `waitsForFirst`); `buildRestores`,
// called once `Services` is built, builds `Restores`, with systemd and a `RestoreSource` for any server (an Agent's, or a folder's with the injected `restore`),
// and with Agents watches each restored save's first start (`watchRestoreResults`).
// `Restores` waits on the hub's `Operations`; packs are read from `Late` when called.

import type { Agents } from './agents/agents.ts';
import { BackupWatcher } from './backups/backups.ts';
import { OffhostCopy } from './backups/offhost.ts';
import { agentRestore, folderRestore, Restores, type RestoreSource } from './backups/restore.ts';
import { watchRestoreResults } from './backups/restore-results.ts';
import type { Config } from './config.ts';
import type { Operations } from './operations.ts';
import type { Db } from './stats/db.ts';
import type { RestartScheduler } from './servers/restarts.ts';
import type { ServerHub } from './servers/servers.ts';
import type { Services } from './services/services.ts';
import { Stats } from './stats/stats.ts';
import type { Late } from './start-core.ts';
import type { HubDeps } from './start.ts';

/**
 * Builds `Stats` (each server's Backup source), the `BackupWatcher`, with a watchdog for each server that has one, and,
 * with `integrations.host.offhostCopy`, the `OffhostCopy` whose state `Stats` adds to folder Backups' answers
 * (`startHub` starts it once the frontend hears notices).
 */
export function watchBackups(config: Config, hub: ServerHub, db: Db, agents: Agents | undefined, agentOf: Map<string, string>) {
  const host = config.integrations.host;
  const offhost = host?.offhostCopy && new OffhostCopy(hub, host.id, host.offhostCopy);
  // Before anything that reads Backups: each server's Backup source (its folder, or its Agent's saves) is Stats'.
  const stats = new Stats(hub, db, config.servers, agents, offhost || undefined);
  const backups = new BackupWatcher(
    hub,
    (serverId) => stats.backupSource(serverId)?.list() ?? Promise.resolve([]),
    (serverId) => stats.backupSource(serverId)?.free() ?? Promise.resolve(null),
  );
  for (const s of config.servers) {
    if (!stats.backupSource(s.id)) continue;
    // Backups come only after play, so one is overdue only once someone has played since the newest.
    const played = (since: number) => db.sessionsSince(s.id, since).length > 0;
    backups.watchdog(s.id, { maxAgeHours: s.backupMaxAgeHours, minFreeGB: s.backupMinFreeGB, played, waitsForFirst: agentOf.has(s.id) });
  }
  return { stats, backups, offhost: offhost || undefined };
}

type RestoresParts = {
  hub: ServerHub;
  services: Services | undefined;
  agents: Agents | undefined;
  agentOf: Map<string, string>;
  stats: Stats;
  ops: Operations;
  restarts: RestartScheduler;
  late: Late;
};

/** Builds `Restores` when systemd is on and a server has a restore source; undefined otherwise. */
export function buildRestores(config: Config, deps: HubDeps, { hub, services, agents, agentOf, stats, ops, restarts, late }: RestoresParts) {
  // A restore source per server: its Agent's restore, or its folder's script.
  const restoreSources = new Map<string, RestoreSource>();
  for (const s of config.servers) {
    const agentId = agentOf.get(s.id);
    if (agents && agentId !== undefined) restoreSources.set(s.id, agentRestore(agents, agentId, stats.backupSource(s.id)!.list));
    else if (deps.restore && s.dir && s.backupDir) restoreSources.set(s.id, folderRestore(deps.restore, s.dir, s.backupDir));
  }
  // How each restored save's first start went, from its Agent: audited and announced, with systemd or without.
  if (agents) watchRestoreResults(agents, hub, agentOf);
  return services && restoreSources.size
    ? new Restores(hub, services, restoreSources, ops, (id) => late.packs?.restored(id), restarts, deps.restoreTimes)
    : undefined;
}
