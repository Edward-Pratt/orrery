// The orrery agent (orrery-agent.service): `index.ts` runs it, `index.ts check` runs the first-boot check.
// ORRERY_AGENT_CONFIG and ORRERY_AGENT_ROOT move the config file and the agent's folder, for tests and the local dev
// loop only; on the Host they are unset.
//
// The entry point. `node src/index.ts` loads the config, sends everything it logs through `logs.ts` (to the journal
// and `<root>/agent.log`, URL query strings stripped) and wires the rest: the unit's state (to `HubClient` and
// `GameEvents`) and the agent's own stops (`ServiceWatch`'s `stopping`, to `HubClient.stopping`); RCON's answers (to
// `HubClient`, to `GameEvents` for its hello, and to `Saves.played`); the Factorio mod's game events and their
// `state`, the saves list and each save's `backup`, and a host sample every 60 s go to `HubClient`. The hub's
// requests: `serviceAct` (`ServiceWatch.act`), `logs`, `log` and `journal` (`Logs`), `restore` (`Saves`; refused
// while a game update or a game settings save runs (`GameSettings.busy`), and while a deploy unit runs:
// `Deploys.idle`), `update`, `updateResume` and `updateCancel` (`Updates`, on the same `ServiceWatch` and `Saves`,
// with `image.json` from beside the config, `HubClient.connected`, `HubClient.latestInstalled` and `Deploys.idle`, an
// update refused while `GameSettings.busy` too; `updateResume` and `updateCancel` act on the one update running,
// whatever their request ids), `deploy` (`Deploys`, with this release's version; refused while `Updates.busy` or
// `GameSettings.busy`: "a game settings save is running"), `settingsSet` (`GameSettings`, on the config folder,
// `ServiceWatch.read` and the commands' `RconSession`; refused while `Updates.busy` and while a deploy unit runs:
// `Deploys.idle`), `saveUploadStart` (refused while `Updates.busy`), `saveChunk` (its base64 decoded),
// `saveUploadEnd` and `saveUploadCancel` (`Saves`), `playerLists` and `moderate` (`Moderation`, on the data folder,
// the commands' `RconSession`, `StatusPoller.players`, `ServiceWatch.state`, `GameSettings.verification`, and
// `GameSettings.refresh` after a promote or demote). Each `/orrery-status` answer also goes to `Updates.status` (the
// gate's evidence), to `GameSettings.rconUp` (a good or late start) and, as `installedOf`, to `HubClient.installed`;
// each unit state to `GameSettings.service` too; `StatusPoller` takes `auto_pause` from `GameSettings.autoPause`;
// each welcome calls `Updates.connected`, `Deploys.connected` and `GameSettings.refresh` (the `settings` push);
// `Updates.start` runs first thing, ending an update a restart cut short, and `Deploys.start` polls for a deploy's
// outcome. On the game connection `say`, `notice` and `linkResult` run as the mod's commands (`toGame`), a console
// `cmd` as typed (its reply cut by `outputLines`) and `save` as `Saves.save`. Every RCON command runs on one
// `RconSession` of its own, apart from the status poll's. With no hub reachable it keeps running (the hub client
// retries, and logs once per change). SIGTERM or SIGINT: `HubClient.stop` (`bye`, both connections closed), then exit
// 0. `node src/index.ts check` runs `check.ts` and exits 1 on any `FAIL` (a bad config among them), else 0. The
// version is `agent-v` + `package.json`'s.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { check } from './check.ts';
import { AGENT_ROOT, CONFIG_PATH, loadConfig, type Config } from './config.ts';
import { Deploys } from './deploy.ts';
import { GameEvents, toGame } from './events.ts';
import { HostSampler } from './host.ts';
import { HubClient } from './hub.ts';
import { AGENT_LOG, AgentLog, Logs, logTo } from './logs.ts';
import { Moderation } from './moderation.ts';
import { RconSession } from './rcon-session.ts';
import { Saves } from './saves.ts';
import { GameSettings } from './settings.ts';
import { ServiceWatch } from './service.ts';
import { StatusPoller } from './status.ts';
import { Updates, installedOf } from './update.ts';
import { outputLines } from './wire.ts';

/** This release as the hub and deploys name it: `agent-v` and package.json's version (0.0.0 outside a release). */
function agentVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('package.json has no X.Y.Z "version"');
  return `agent-v${version}`;
}

/** The config file; setup's `image.json` sits beside it. */
/** Why a game update, a restore or a deploy is refused while a `settingsSet` runs or waits. */
const SETTINGS_BUSY = 'a game settings save is running';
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
  const data = config.server.data;
  const commands = new RconSession(config.server.rconPort, config.rconPassword);
  const run = (command: string) => commands.exec(command);
  const service = new ServiceWatch(config.server.unit);
  const logs = new Logs({ data, root: config.root, unit: config.server.unit });
  const saves = new Saves({ dir: join(data, 'saves'), log: join(data, 'factorio-current.log'), run, unit: () => service.read() });
  const hub: HubClient = new HubClient({
    config,
    version,
    toGame: (msg) => void toGame(run, msg),
    command: async (command) => outputLines(await run(command)),
    save: () => void saves.save(),
    welcomed: () => {
      updates.connected();
      deploys.connected();
      void settings.refresh();
      void saves.dropUploads(); // an upload the last connection cut off never ends: its hub has none on this one
    },
    handlers: {
      serviceAct: ({ action }) => service.act(action),
      logs: () => logs.list(),
      log: ({ name }) => logs.log(name),
      journal: ({ unit }) => logs.journal(unit),
      // Neither during a game update or a game settings save nor during a deploy, whose restart of the agent would cut it short.
      // Checked again after `idle`: an update or a settings save may have begun while the deploy units were listed.
      restore: async ({ name }) => {
        const refuse = () => {
          if (updates.busy) throw new Error('a game update is running');
          if (settings.busy) throw new Error(SETTINGS_BUSY);
        };
        refuse();
        await deploys.idle();
        refuse();
        return saves.restore(name);
      },
      update: (req) => updates.update(req),
      // Their request ids are their own (docs/protocol.md): each acts on the one update running.
      updateResume: () => updates.resume(),
      updateCancel: () => updates.cancel(),
      deploy: ({ tag }) => deploys.deploy(tag),
      settingsSet: (req) => settings.set(req),
      // An upload from the dashboard: stored next to the world as a save of its own (loading it is a restore).
      saveUploadStart: async ({ upload, name, size, sha256 }) => {
        if (updates.busy) throw new Error('a game update is running');
        await saves.uploadStart(upload, name, size, sha256);
      },
      saveChunk: ({ upload, offset, data }) => saves.uploadChunk(upload, offset, Buffer.from(data, 'base64')),
      saveUploadEnd: async ({ upload }) => ({ name: await saves.uploadEnd(upload, hub.latestInstalled?.factorio) }),
      saveUploadCancel: ({ upload }) => saves.uploadCancel(upload),
      playerLists: () => moderation.lists(),
      moderate: (req) => moderation.act(req),
    },
  });
  const updates: Updates = new Updates({
    install: config.server.install,
    data,
    state: config.state,
    image: join(dirname(configPath()), 'image.json'),
    unit: service,
    saves,
    send: (msg) => hub.send(msg),
    deliver: (msg) => hub.deliver(msg),
    gameUp: () => hub.gameUp,
    connected: () => hub.connected,
    installed: () => hub.latestInstalled,
    // Not during a game settings save, which writes the config folder and runs live commands, nor a deploy.
    idle: async () => {
      if (settings.busy) throw new Error(SETTINGS_BUSY);
      await deploys.idle();
    },
  });
  const deploys: Deploys = new Deploys({
    root: config.root,
    state: config.state,
    version,
    // A deploy restarts the agent: not during a game update, a game settings save, a restore or an upload, which it would cut short.
    busy: () => (updates.busy ? 'a game update is running' : settings.busy ? SETTINGS_BUSY : saves.busy),
    send: (msg) => hub.deliver(msg),
  });
  const settings: GameSettings = new GameSettings({
    config: join(data, 'config'),
    state: config.state,
    log: join(data, 'factorio-current.log'),
    unit: service,
    run,
    // Neither during a game update, which swaps the server's files, nor during a deploy, whose restart cuts it short.
    ready: async () => {
      if (updates.busy) throw new Error('a game update is running');
      await deploys.idle();
    },
    push: (report) => hub.settings(report),
  });
  const status = new StatusPoller({
    port: config.server.rconPort,
    password: config.rconPassword,
    settings: join(config.server.data, 'config', 'server-settings.json'),
    autoPause: () => settings.autoPause,
  });
  const moderation = new Moderation({
    data,
    run,
    players: () => status.players,
    unit: () => service.state,
    verification: () => settings.verification,
    adminsChanged: () => void settings.refresh(),
  });
  const events = new GameEvents({
    port: config.server.agentUdpPort,
    factorioPort: config.server.factorioUdpPort,
    log: join(config.server.data, 'factorio-current.log'),
    players: () => status.players,
    run,
  });
  const host = new HostSampler(config.mounts);
  service.on('change', (s) => {
    hub.service(s);
    events.service(s);
    settings.service(s);
  });
  service.on('stopping', () => hub.stopping());
  status.on('status', (r, s) => {
    hub.status(r);
    events.rconUp();
    settings.rconUp();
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
  const sampling = setInterval(() => void sample(), 60_000);
  hub.start();
  service.start();
  status.start();
  events.start();
  saves.start();
  void updates.start();
  deploys.start();
  void settings.start();

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[agent] ${signal}: saying bye`);
    clearInterval(sampling);
    status.stop();
    service.stop();
    events.stop();
    saves.stop();
    updates.stop();
    deploys.stop();
    settings.stop();
    commands.close();
    void hub.stop().then(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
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
