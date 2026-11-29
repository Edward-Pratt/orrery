// `Restores`: puts a backup back on a server through its `RestoreSource` (`list`, the names it may restore, and
// `run`): `folderRestore`, over a server folder with `deploy/restore-backup.sh` through the injected `RunRestore`
// (`execRestore`: bash, no shell parsing the name, the script's settings `GTNH_DIR`/`BACKUP_DIR`/`GTNH_SERVICE` in
// its environment, its prompt answered), or `agentRestore`, for a server an Agent runs, its `restore` request over
// the saves it last pushed (the Agent copies the save as the newest, which the next start loads), answered within
// `AGENT_RESTORE_MS` (10 min, not the 30 s of other requests: the copy of a big save can take longer); refusing
// (`RestoreRefused`: 404/409) unless the server's linked service is stopped (an Agent's: its pushed state), the name
// is one its source lists, and nothing its row of `Operations` names holds (a restore on it, a pack or game update, a
// save of its game settings or a save upload on it, its Agent's deploy until its result, a hub deploy: the hold's
// words, then "restore once it is done"), checked after the last await and held (`restore`) in the same step until it
// ends; a restore done tells `Packs.restored` (it ends a rollback's offer); every attempt on a known server audited as `restore`. Hub core.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Agents } from '../agents/agents.ts';
import { beforeAgentRelease } from '../agents/public.ts';
import type { Hold, Operations } from '../operations.ts';
import { listBackups } from './backups.ts';
import type { Backup, RestoreStep, SaveInfo } from '../types.ts';
import { runJob, type JobDeps } from './restore-job.ts';

/** `deploy/restore-backup.sh`'s settings, passed in its environment. */
export type RestoreEnv = { GTNH_DIR: string; BACKUP_DIR: string; GTNH_SERVICE: string };
/** Runs the restore script on a backup, answering its prompt: resolves with its output, rejects with its error output. */
export type RunRestore = (name: string, env: RestoreEnv) => Promise<string>;

const SCRIPT = fileURLToPath(new URL('../../../deploy/restore-backup.sh', import.meta.url));
const PROMPT = 'Continue? [y/N] ';

/** The real script, through bash (no shell parses the name), as the hub's own user: the server's, as it requires. */
export const execRestore: RunRestore = (name, env) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      'bash',
      [SCRIPT, name],
      { env: { ...process.env, ...env }, timeout: 30 * 60_000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => (err ? reject(new Error(stderr.replace(PROMPT, '').trim() || err.message)) : resolve(stdout)),
    );
    child.stdin?.end('y\n');
  });

/**
 * How one server's Backups are put back: `list`, the Backups it has (only a name in it is ever restored), and `run`,
 * the restore of one of them (`unit`: the server's linked service's unit; `dropMods`: the save's mods the server
 * lacks that the restore may drop), resolving with what it printed. An Agent's also has `info` (a save's header, or
 * `RestoreRefused` 409 while its Agent can't read one) and `gates` (whether its Agent reports how the restored save's
 * first start went: `restoreResult`).
 */
export type RestoreSource = {
  list: () => Promise<Backup[]>;
  run: (name: string, unit: string, dropMods?: string[]) => Promise<string>;
  info?: (name: string) => Promise<SaveInfo>;
  gates?: () => boolean;
};

/** A server folder's restore: `deploy/restore-backup.sh` through `run`, over its Backup folder's listing. */
export function folderRestore(run: RunRestore, dir: string, backupDir: string): RestoreSource {
  return { list: () => listBackups(backupDir), run: (name, unit) => run(name, { GTNH_DIR: dir, BACKUP_DIR: backupDir, GTNH_SERVICE: unit }) };
}

/**
 * How long an Agent's `restore` may take to answer: it copies the whole save first (a few hundred MB on a slow disk),
 * so the 30 s of the other requests would report a restore failed that still goes on.
 */
export const AGENT_RESTORE_MS = 10 * 60_000;
/** The first Agent release that reads a save's header (`saveInfo`), checks its mods, keeps a pre-restore save and gates the start. */
export const RESTORE_FLOOR = 'agent-v1.6.0';

/**
 * A server an Agent runs: its `restore` request (the Agent checks the name against its own listing and that its unit
 * is stopped, then copies the save as the newest, which the next start loads), over the saves it pushed (`list`),
 * answered within `AGENT_RESTORE_MS`.
 */
export function agentRestore(agents: Pick<Agents, 'request' | 'get'>, agentId: string, list: () => Promise<Backup[]>): RestoreSource {
  const version = () => agents.get(agentId)?.version ?? null;
  const tooOld = () => beforeAgentRelease(version(), RESTORE_FLOOR);
  return {
    list,
    run: async (name, _unit, dropMods) => {
      await agents.request(agentId, { type: 'restore', name, ...(dropMods ? { dropMods } : {}) }, { timeoutMs: AGENT_RESTORE_MS });
      return `${name} is copied as the newest save: the server loads it on its next start.`;
    },
    info: async (name) => {
      if (!agents.get(agentId)?.connected) throw new RestoreRefused(409, "This server's Agent isn't connected: its saves can't be read now.");
      if (tooOld()) {
        throw new RestoreRefused(409, `This server's Agent runs ${version()}, which can't read a save's mods. Deploy ${RESTORE_FLOOR} or later from the Host page (Releases).`);
      }
      return agents.request(agentId, { type: 'saveInfo', name });
    },
    gates: () => !tooOld(),
  };
}

/** Why a restore wasn't run: 404 (no such server or backup) or 409 (not now). */
export class RestoreRefused extends Error {
  readonly status: 404 | 409;
  constructor(status: 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/** What a restore may do around the copy: drop the save's missing mods, stop the server first, start it after. */
export type RestoreOptions = { dropMods?: string[]; stop?: boolean; start?: boolean };

/**
 * Puts a listed backup back on a server through its `RestoreSource` (a folder's script, or its Agent), one at a time
 * per server: `restore` only while the server's linked service is stopped; `job`, with `stop` or `start`, around a
 * stop and a start of its service (`restore-job.ts`). Every attempt on a known server is audited. Hub core.
 */
export class Restores {
  #hub: JobDeps['hub'];
  #services: JobDeps['services'];
  #sources: Map<string, RestoreSource>;
  #ops: Operations;
  #restored: (serverId: string) => void;
  #o: JobDeps['o'];
  #restarts: JobDeps['restarts'];

  /**
   * `sources`: each server that can be restored, by id; `ops`: what a restore must not race; `restored` hears of each
   * one done; `restarts`, to cancel a job's countdown that outlived its wait; `o`, the job's times.
   */
  constructor(
    hub: JobDeps['hub'],
    services: JobDeps['services'],
    sources: Map<string, RestoreSource>,
    ops: Operations,
    restored: (serverId: string) => void = () => {},
    restarts?: JobDeps['restarts'],
    o: Partial<JobDeps['o']> = {},
  ) {
    this.#restarts = restarts;
    this.#hub = hub;
    this.#services = services;
    this.#sources = sources;
    this.#ops = ops;
    this.#restored = restored;
    this.#o = { stopMs: 10 * 60_000, countdownMs: 15 * 60_000, pollMs: 2000, ...o };
  }

  /** Resolves with what the restore printed; rejects with `RestoreRefused`, or the script's (or the Agent's) error. */
  async restore(serverId: string, name: string, by: string, { dropMods }: RestoreOptions = {}): Promise<string> {
    const server = this.#hub.get(serverId);
    if (!server) throw new RestoreRefused(404, 'No such server.');
    let run: () => Promise<string>;
    let hold: Hold;
    try {
      ({ run, hold } = await this.#check(serverId, server.name, name, { dropMods }));
    } catch (err) {
      this.#hub.audit(by, 'restore', serverId, `${name}: refused: ${(err as Error).message}`);
      throw err;
    }
    try {
      const output = await run();
      this.#hub.audit(by, 'restore', serverId, `${name}: done`);
      this.#restored(serverId);
      return output;
    } catch (err) {
      this.#hub.audit(by, 'restore', serverId, `${name}: failed: ${(err as Error).message}`);
      throw err;
    } finally {
      hold.release();
    }
  }

  /**
   * A restore around a stop (`stop`) and a start (`start`) of the server's service: checked (an Agent's save's header
   * among the checks, before anything stops), held, then run in the background; resolves with its steps. Rejects with
   * `RestoreRefused` (audited) when a check fails.
   */
  async job(serverId: string, name: string, by: string, byName: string, opts: RestoreOptions): Promise<RestoreStep[]> {
    const server = this.#hub.get(serverId);
    if (!server) throw new RestoreRefused(404, 'No such server.');
    const { run, hold, service, gates, agent } = await this.#check(serverId, server.name, name, opts).catch((err: Error) => {
      this.#hub.audit(by, 'restore', serverId, `${name}: refused: ${err.message}`);
      throw err;
    });
    try {
      const stopFirst = Boolean(opts.stop) && service.state !== 'inactive' && service.state !== 'failed';
      const steps: RestoreStep[] = [...(stopFirst ? ['stop' as const] : []), 'restore', ...(opts.start ? (['start', ...(gates ? ['gate' as const] : [])] as const) : [])];
      const what = [opts.stop && 'stop', opts.start && 'start', opts.dropMods?.length && `dropping ${opts.dropMods.join(', ')}`].filter(Boolean).join(', ');
      this.#hub.audit(by, 'restore', serverId, `${name}: started${what ? ` (${what})` : ''}`);
      const d: JobDeps = { hub: this.#hub, services: this.#services, restarts: this.#restarts, o: this.#o };
      // Only an Agent's restore is all or nothing (a copy linked once whole): after a failed one the old world is there.
      const job = { serverId, serviceId: service.id, name, by, byName, steps, run, hold, untouchedOnFailure: agent, restored: () => this.#restored(serverId) };
      runJob(d, job).catch((err: Error) => console.error(`[restore] ${serverId}: the job failed: ${err.message}`));
      return steps;
    } catch (err) {
      hold.release(); // runJob never began: its finally won't give it back
      throw err;
    }
  }

  /** A listed save's header from the server's Agent (`SaveInfo`); `RestoreRefused` 404 for an unknown server or save, 409 when it can't be read now. */
  async info(serverId: string, name: string): Promise<SaveInfo> {
    const source = this.#sources.get(serverId);
    if (!this.#hub.get(serverId) || !source?.info) throw new RestoreRefused(404, 'No such server.');
    if (!(await source.list()).some((b) => b.name === name)) throw new RestoreRefused(404, `No save ${name}.`);
    return source.info(name);
  }

  /** The restore to run, held, once every check passed. */
  async #check(serverId: string, serverName: string, name: string, { dropMods, stop }: RestoreOptions) {
    const service = this.#services.ofServer(serverId);
    if (!service) throw new RestoreRefused(409, `${serverName} has no linked service: restore it on the host with deploy/restore-backup.sh.`);
    const source = this.#sources.get(serverId);
    if (!source) throw new RestoreRefused(409, `${serverName} has no server folder.`);
    // Only a name the hub listed itself (its folder's, or its Agent's latest saves) reaches the script or the Agent.
    if (!(await source.list()).some((b) => b.name === name)) throw new RestoreRefused(404, `No backup ${name}.`);
    const gates = source.gates?.() ?? false;
    // Before anything stops: a save the Agent would refuse is refused here (an older Agent reads no header). One whose
    // header can't be read is restored unchecked, as the Agent does; an Agent that can't answer fails the stop anyway.
    if (stop && source.info && gates) {
      const info = await source.info(name).catch(() => null);
      if (info) refuseByHeader(info, dropMods ?? []);
    }
    // Checked after the last await, and held in the same turn, so two requests can't both pass.
    if (this.#ops.held('restore', serverId)) throw new RestoreRefused(409, `A restore is already running on ${serverName}.`);
    const busy = this.#ops.blocked('restore', serverId);
    if (busy) throw new RestoreRefused(409, busy);
    if (!stop && service.state !== 'inactive' && service.state !== 'failed') {
      throw new RestoreRefused(409, `${service.unit} is ${service.state ?? 'not read yet'}: stop it first.`);
    }
    const hold = this.#ops.take('restore', serverId, (why) => new RestoreRefused(409, why));
    return { run: () => source.run(name, service.unit, dropMods), hold, service, gates, agent: source.info !== undefined };
  }
}

/** A save its Agent would refuse to restore: made with a newer Factorio, or missing mods `dropMods` doesn't list exactly. */
function refuseByHeader(info: SaveInfo, dropMods: string[]): void {
  if (info.refusal) throw new RestoreRefused(409, `It can't be restored: ${info.refusal}.`);
  const drop = new Set(dropMods);
  if (info.missing.length !== drop.size || info.missing.some((m) => !drop.has(m))) {
    throw new RestoreRefused(409, info.missing.length ? `It needs mods this server lacks: ${info.missing.join(', ')}. Restore it dropping exactly those.` : 'It needs no mods dropped.');
  }
}
