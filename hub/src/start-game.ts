// The Factorio game extras' wiring, for `startHub`. `startGame`: one `FactorioCatalog`, shared by `GameUpdates` and
// `ModUpdates` (which follows it, with its 6-hour check) and `ModsZip` so the mod browser's cache serves them all; `Moderation` with
// agents; `GameUpdates` with agents and systemd, built and started (the last hub's running rows closed, the Agents
// listened to) before the first await, so before any Agent can connect, and `GameSettings` beside it, each waiting
// on the hub's `Operations` and holding its own kind there. Synchronous, so nothing between them awaits.
// `buildSaveUploads`: `SaveUploads`, with agents and uploads, the same.

import type { Agents } from './agents/agents.ts';
import type { Config } from './config.ts';
import type { Db } from './stats/db.ts';
import { FactorioCatalog } from './updates/factorio.ts';
import { GameSettings } from './servers/game-settings.ts';
import { GameUpdates } from './updates/game-updates.ts';
import { ModUpdates } from './updates/mod-updates.ts';
import { ModsZip } from './updates/mods-zip.ts';
import { Moderation } from './servers/moderation.ts';
import type { Operations } from './operations.ts';
import type { RestartScheduler } from './servers/restarts.ts';
import { SaveUploads } from './backups/save-uploads.ts';
import type { ServerHub } from './servers/servers.ts';
import type { Services } from './services/services.ts';
import type { Uploads } from './packs/uploads.ts';
import type { HubDeps } from './start.ts';

type GameParts = {
  hub: ServerHub;
  db: Db;
  agents: Agents | undefined;
  services: Services | undefined;
  restarts: RestartScheduler;
  ops: Operations;
};

/** Builds and starts game updates, portal mod updates and game settings, and builds moderation; each only with its integrations. */
export function startGame(config: Config, deps: HubDeps, { hub, db, agents, services, restarts, ops }: GameParts) {
  // One catalog: game updates, the mod browser and portal mod updates share its caches.
  const catalog = new FactorioCatalog(deps.portal ?? fetch, deps.factorioAccount);
  // Game updates, with an Agent's server: started (its interrupted rows closed, the Agents heard) before any can connect.
  const gameUpdates =
    agents &&
    services &&
    new GameUpdates(
      {
        hub,
        db,
        agents,
        services,
        restarts,
        catalog,
        servers: config.servers,
        ops,
      },
      deps.gameUpdates,
    );
  gameUpdates?.start();
  const modUpdates = gameUpdates && new ModUpdates({ hub, db, catalog, gameUpdates, servers: config.servers.map((s) => s.id) }, deps.modUpdates);
  modUpdates?.start();
  const modsZip = gameUpdates && new ModsZip({ catalog, fetch: deps.portal ?? fetch, gameUpdates });
  const moderation = agents && new Moderation({ hub, agents, servers: config.servers });
  // Game settings, with an Agent's server: listening before any Agent can connect.
  const gameSettings =
    agents &&
    services &&
    new GameSettings({
      hub,
      agents,
      services,
      restarts,
      servers: config.servers,
      ops,
    });
  gameSettings?.start();
  return { gameUpdates, modUpdates, modsZip, moderation, gameSettings };
}

/** Builds `SaveUploads` with agents and uploads; undefined otherwise. */
export function buildSaveUploads(hub: ServerHub, agents: Agents | undefined, uploads: Uploads | undefined, ops: Operations) {
  // Saves uploaded from the dashboard, sent to an Agent's server: not while it updates, restores, saves its game settings,
  // or the hub or its Agent deploys.
  return agents && uploads && new SaveUploads({ hub, agents, uploads, ops });
}
