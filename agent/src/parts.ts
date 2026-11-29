// The agent's parts, built for `index.ts` and none started (`lifecycle.ts` starts and stops them): one `RconSession`
// for every command (`run`), apart from the status poll's; the unit's `ServiceWatch`; `Logs`; `RestoreGate` (a
// restored copy's first start, delivered through `HubClient.deliver`); `Saves` (arming it, and reading what the server
// runs: `installedNow` from `HubClient.latestInstalled`, `Updates.release` and `mods/mod-list.json`); `Operations`,
// whose sources are `Updates.busy`, `GameSettings.busy`, `Saves.restoring` and `Saves.uploading` and whose deploy units
// are `Deploys.idle`; `Updates` (with `image.json`, `HubClient.connected` and `HubClient.latestInstalled`, waiting on
// `Operations.ready`), `Deploys` (with this release's version, `Operations.blocked`), `GameSettings` (on the config
// folder, `ServiceWatch` and the commands, `Operations.ready`), `StatusPoller` (`auto_pause` from
// `GameSettings.autoPause`), `Moderation` (on the data folder, the commands, `StatusPoller.players`,
// `ServiceWatch.state`, `GameSettings.verification`, and `GameSettings.refresh` after a promote or demote),
// `GameEvents` and `HostSampler`. Every part reads the `HubClient` through `hub()`, built after them, only when called.
import { join } from 'node:path';
import type { Config } from './config.ts';
import { Deploys } from './deploy.ts';
import { GameEvents } from './events.ts';
import { HostSampler } from './host.ts';
import type { HubClient } from './hub.ts';
import { Logs } from './logs.ts';
import { Moderation } from './moderation.ts';
import { Operations } from './operations.ts';
import { RconSession } from './rcon-session.ts';
import { RestoreGate } from './restore-gate.ts';
import { installedNow } from './save-info.ts';
import { Saves } from './saves.ts';
import { GameSettings } from './settings.ts';
import { ServiceWatch } from './service.ts';
import { StatusPoller } from './status.ts';
import { Updates } from './update.ts';

export type Parts = ReturnType<typeof buildParts>;

/** Builds every part; `image`: setup's `image.json`, beside the config. */
export function buildParts(config: Config, version: string, image: string, hub: () => HubClient) {
  const data = config.server.data;
  const commands = new RconSession(config.server.rconPort, config.rconPassword);
  const run = (command: string) => commands.exec(command);
  const service = new ServiceWatch(config.server.unit);
  const logs = new Logs({ data, root: config.root, unit: config.server.unit });
  const [dir, log] = [join(data, 'saves'), join(data, 'factorio-current.log')];
  const restoreGate = new RestoreGate({ state: config.state, dir, log, deliver: (msg) => hub().deliver(msg) });
  const saves = new Saves({
    dir,
    log,
    run,
    unit: () => service.read(),
    installed: () => installedNow(hub().latestInstalled, () => jobs.updates.release(), data),
    restored: (copy) => restoreGate.arm(copy),
  });
  const jobs = buildJobs(config, version, image, { run, service, saves }, hub);
  const { settings } = jobs;
  const status = new StatusPoller({
    port: config.server.rconPort,
    password: config.rconPassword,
    settings: join(data, 'config', 'server-settings.json'),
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
    log: join(data, 'factorio-current.log'),
    players: () => status.players,
    run,
  });
  const host = new HostSampler(config.mounts);
  return { commands, run, service, logs, restoreGate, saves, ...jobs, status, moderation, events, host };
}

type Core = { run: (command: string) => Promise<string>; service: ServiceWatch; saves: Saves };

/** The long operations: `Operations`, `Updates`, `Deploys` and `GameSettings`. */
function buildJobs(config: Config, version: string, image: string, { run, service, saves }: Core, hub: () => HubClient) {
  const data = config.server.data;
  const ops = new Operations(() => deploys.idle());
  const updates: Updates = new Updates({
    install: config.server.install,
    data,
    state: config.state,
    image,
    unit: service,
    saves,
    send: (msg) => hub().send(msg),
    deliver: (msg) => hub().deliver(msg),
    gameUp: () => hub().gameUp,
    connected: () => hub().connected,
    installed: () => hub().latestInstalled,
    idle: () => ops.ready('update'),
  });
  const deploys: Deploys = new Deploys({
    root: config.root,
    state: config.state,
    version,
    busy: () => ops.blocked('deploy'),
    send: (msg) => hub().deliver(msg),
  });
  const settings: GameSettings = new GameSettings({
    config: join(data, 'config'),
    state: config.state,
    log: join(data, 'factorio-current.log'),
    unit: service,
    run,
    ready: () => ops.ready('settings'),
    push: (report) => hub().settings(report),
  });
  ops.source('update', () => updates.busy);
  ops.source('settings', () => settings.busy);
  ops.source('restore', () => saves.restoring);
  ops.source('upload', () => saves.uploading);
  return { ops, updates, deploys, settings };
}
