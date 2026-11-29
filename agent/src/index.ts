// The orrery agent (orrery-agent.service): `index.ts` runs it, `index.ts check` runs the first-boot check.
// ORRERY_AGENT_CONFIG and ORRERY_AGENT_ROOT move the config file and the agent's folder, for tests and the local dev
// loop only; on the Host they are unset.
//
// The entry point, wiring only. `node src/index.ts` loads the config, sends everything it logs through `logs.ts` (to
// the journal and `<root>/agent.log`, URL query strings stripped), builds the parts (`parts.ts`, with `Operations`:
// which long operation waits for which), the `HubClient` with the hub's requests and what each welcome does
// (`handlers.ts`; on the game connection `say`, `notice` and `linkResult` run as the mod's commands (`toGame`), a
// console `cmd` as typed (its reply cut by `outputLines`) and `save` as `Saves.save`), what the parts tell each other
// and the host samples (`wire-events.ts`), and starts them, stopping them on SIGTERM or SIGINT (`lifecycle.ts`: `bye`,
// both connections closed, exit 0). Every RCON command runs on one `RconSession` of its own, apart from the status
// poll's. With no hub reachable it keeps running (the hub client retries, and logs once per change). `node
// src/index.ts check` runs `check.ts` and exits 1 on any `FAIL` (a bad config among them), else 0. The version is
// `agent-v` + `package.json`'s.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { check } from './check.ts';
import { AGENT_ROOT, CONFIG_PATH, loadConfig, type Config } from './config.ts';
import { toGame } from './events.ts';
import { handlers, welcomed } from './handlers.ts';
import { HubClient } from './hub.ts';
import { startAll, stopOnSignals } from './lifecycle.ts';
import { AGENT_LOG, AgentLog, logTo } from './logs.ts';
import { buildParts } from './parts.ts';
import { wireEvents } from './wire-events.ts';
import { outputLines } from './wire.ts';

/** This release as the hub and deploys name it: `agent-v` and package.json's version (0.0.0 outside a release). */
function agentVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('package.json has no X.Y.Z "version"');
  return `agent-v${version}`;
}

/** The config file; setup's `image.json` sits beside it. */
const configPath = (): string => process.env.ORRERY_AGENT_CONFIG ?? CONFIG_PATH;
const load = (): Config => loadConfig(configPath(), process.env, process.env.ORRERY_AGENT_ROOT ?? AGENT_ROOT);

/**
 * Runs until SIGTERM or SIGINT. With no hub reachable it keeps running: RCON, the unit, game events, saves and host
 * samples go on, and the hub client retries. Every RCON command (`/orrery-hello`, `/orrery-save`, the hub's say,
 * notice, linkResult and console commands) runs on an RCON connection of its own, apart from the status poll's.
 * Everything logged also goes to `<root>/agent.log`, URL query strings stripped. A game update that a restart cut
 * short ends first thing (`Updates.start`: failed before its swap, rolled back after). A deploy's outcome
 * (`deploy-status.json`) goes to the hub once its unit has ended (`Deploys`).
 */
function run(): void {
  const config = load();
  logTo(new AgentLog(join(config.root, AGENT_LOG)));
  const version = agentVersion();
  console.log(`[agent] ${version}: agent ${config.id}, server ${config.server.id}`);
  const p = buildParts(config, version, join(dirname(configPath()), 'image.json'), () => hub);
  const hub: HubClient = new HubClient({
    config,
    version,
    toGame: (msg) => void toGame(p.run, msg),
    command: async (command) => outputLines(await p.run(command)),
    save: () => void p.saves.save(),
    welcomed: () => welcomed(p),
    handlers: handlers(p, () => hub.latestInstalled?.factorio),
  });
  const sampling = wireEvents(p, hub);
  startAll(p, hub);
  stopOnSignals(p, hub, sampling);
}

const [command] = process.argv.slice(2);
try {
  if (command === 'check') process.exit((await check(load, agentVersion())) ? 0 : 1);
  else if (command === undefined) run();
  else {
    console.error('usage: index.ts [check]');
    process.exit(2);
  }
} catch (err) {
  console.error(`[agent] ${(err as Error).message}`);
  process.exit(1);
}
