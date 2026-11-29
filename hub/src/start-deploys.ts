// `startDeploys`, for `startHub`: `Deploys` with GitHub, given `Agents` for the Agents' releases and deploys, waiting on
// the hub's `Operations` and holding each deploy there; built and started. `startHub` checks the GitHub reader and
// the systemctl runner first.

import type { Agents } from './agents/agents.ts';
import type { Config } from './config.ts';
import type { Db } from './stats/db.ts';
import { Deploys } from './updates/deploys.ts';
import type { Operations } from './operations.ts';
import type { RestartScheduler } from './servers/restarts.ts';
import type { ServerHub } from './servers/servers.ts';
import type { HubDeps } from './start.ts';

type DeploysParts = {
  hub: ServerHub;
  db: Db;
  restarts: RestartScheduler;
  agents: Agents | undefined;
  ops: Operations;
  /** Where the database's copies go before a hub deploy. */
  dbCopies: string;
};

/** Builds and starts `Deploys` with the GitHub integration; undefined otherwise. */
export function startDeploys(config: Config, deps: HubDeps, { hub, db, restarts, agents, ops, dbCopies }: DeploysParts) {
  const { minecraft, github } = config.integrations;
  const deploys =
    github &&
    new Deploys(
      {
        hub,
        db,
        restarts,
        github: deps.github!, // checked above
        run: deps.run!,
        config: github,
        servers: config.servers,
        hasMod: (id) => Boolean(minecraft?.tokens[id]),
        agents,
        ops,
        mcOf: (id) => {
          const libraryId = db.pack(id)?.libraryId;
          return libraryId ? db.library().find((e) => e.id === libraryId)?.mc : undefined;
        },
        dbCopies,
      },
      deps.deploys,
    );
  deploys?.start();
  return deploys;
}
