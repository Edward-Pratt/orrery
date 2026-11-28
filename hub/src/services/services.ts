// `Services`: the listed units only, each with a backend: local, or an Agent's (a service is agent-backed when it is
// the `service` of the server an Agent runs; there is no other key). A local unit's ActiveState/SubState is read at
// startup and every 5 s through the injected `Run` (`execRun`: `execFile` of systemctl/journalctl, no shell); an
// agent-backed one's is what its Agent last pushed (`serviceState`, its first state streamed too), and it is never
// passed to `Run`. Changes are published as `state` target events and a failure as a `serviceFailed` notice (an
// agent-backed one's at most once per `FAILED_NOTICE_MS`, 10 min: every change still goes on the stream); `logs(id)`
// reads the last 200 journal lines (agent-backed: the Agent's `journal` request for the configured unit, the last 200
// lines of its log file); `act(id, verb)` runs `systemctl <verb> --no-block` (agent-backed: the Agent's `serviceAct`,
// which runs that on its own unit), audited as `service <verb>`, but for a stop or restart whose linked server has
// players online it first runs the server's 5-minute countdown (`RestartScheduler`), firing the action at its end
// (`CountdownRunning` if one already runs: 409); `now(id, verb, by)` acts at once, with no countdown whoever is
// online (how a factorio server's countdown ends: `RestartScheduler`'s `restart`), audited the same; `ofServer` is a
// server's linked service, `serverOf` a service's server; `read(id)` reads one unit now (a pack update polls a stop with it; agent-backed: its last
// pushed state); `environment(id)` its `Environment=` (whether it names a server's Java link; none for an
// agent-backed one). A start or restart that would put two servers of a `oneAtATime` group up at once is refused
// (`OneAtATimeRefused`, `one-at-a-time.ts`), in `act` and `now` alike. Units go after `--` or as `--unit=`. Agent-backed services are left out of the hub host's polkit
// `UNITS` (`deploy/orrery-hub.rules`): an explicit exception to keeping it in sync with `integrations.systemd`, as
// the hub never runs systemctl on them. Hub core.

import { execFile } from 'node:child_process';
import type { Agents } from '../agents/agents.ts';
import type { CheckConfig, ServerSettings, ServiceConfig } from '../config.ts';
import type { RestartScheduler } from '../servers/restarts.ts';
import type { ServerHub, ServiceStatus, ServiceVerb } from '../servers/servers.ts';
import { OneAtATime, OneAtATimeRefused } from './one-at-a-time.ts';
export { OneAtATimeRefused } from './one-at-a-time.ts';

/** Runs systemctl or journalctl (no shell): resolves with its output, rejects with its error output. */
export type Run = (command: 'systemctl' | 'journalctl', args: string[]) => Promise<string>;

export const execRun: Run = (command, args) =>
  new Promise((resolve, reject) =>
    execFile(command, args, { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout),
    ),
  );

const WATCH_MS = 5_000;
const LOG_LINES = 200;
/** The in-game countdown before a linked server with players online is stopped or restarted. */
const CLEAN_STOP_MINUTES = 5;
/** How long after its last `serviceFailed` notice an agent-backed service's next failure goes on the stream only. */
export const FAILED_NOTICE_MS = 10 * 60_000;

export const VERBS: ServiceVerb[] = ['start', 'stop', 'restart'];

/** A stop or restart was asked for while a countdown already runs on the linked server. */
export class CountdownRunning extends Error {
  constructor(serverName: string) {
    super(`a countdown is already running on ${serverName}`);
  }
}

type Hub = Pick<ServerHub, 'publishTarget' | 'audit' | 'get'>;

/** Where a service runs: on this machine (systemctl and journalctl through `Run`) or on an Agent's Host. */
type Backend = { act: (verb: ServiceVerb) => Promise<void>; logs: () => Promise<string[]> };

/**
 * The listed systemd units: reads each one's state at startup and every 5 s, and puts changes on the event stream
 * (a failure is also a notice); reads their recent logs from journald; starts, stops and restarts them. Stopping or
 * restarting one whose linked server has players online runs the server's countdown first. Only listed units are
 * ever passed to `run`, after `--` or as `--unit=`. A service an Agent backs (the `service` of the server it runs) is
 * never passed to `run`: its state is what the Agent last pushed (`serviceState`), and its actions and logs are the
 * Agent's `serviceAct` and `journal` requests; its failures are a notice at most once per 10 min (`FAILED_NOTICE_MS`),
 * so an Agent's pushes can't flood the alerts. Hub core.
 */
export class Services {
  #hub: Hub;
  #run: Run;
  #restarts: RestartScheduler;
  #services: Map<string, ServiceConfig>;
  #checks: CheckConfig[];
  #servers = new Map<string, string>(); // service id -> the id of the server that runs as it
  #agents: Pick<Agents, 'request'> | undefined;
  #agentOf = new Map<string, string>(); // service id -> the id of the Agent that backs it
  #states = new Map<string, { state: string; sub: string }>();
  #failedTold = new Map<string, number>(); // agent-backed service id -> when its last serviceFailed notice went out
  #timer: NodeJS.Timeout | undefined;
  #watching = false;
  #alone: OneAtATime;
  /** Local units started since their last read: they count as activating for one at a time until then. */
  #starting = new Set<string>();

  constructor(
    hub: Hub,
    restarts: RestartScheduler,
    services: ServiceConfig[],
    servers: Pick<ServerSettings, 'id' | 'service' | 'oneAtATime'>[],
    checks: CheckConfig[],
    run: Run,
    agents?: Pick<Agents, 'list' | 'request' | 'on'>,
    updating?: (serverId: string) => string | null,
  ) {
    this.#hub = hub;
    this.#restarts = restarts;
    this.#run = run;
    this.#services = new Map(services.map((s) => [s.id, s]));
    for (const s of servers) if (s.service) this.#servers.set(s.service, s.id);
    this.#alone = new OneAtATime(hub, servers, (id) => (this.#starting.has(id) ? 'activating' : this.#states.get(id)?.state), updating);
    this.#checks = checks;
    this.#agents = agents;
    for (const a of agents?.list() ?? []) {
      const id = [...this.#servers].find(([, server]) => server === a.server)?.[0];
      if (id !== undefined && this.#services.has(id)) this.#agentOf.set(id, a.id);
    }
    agents?.on('serviceState', (agentId, msg) => {
      const id = [...this.#agentOf].find(([, agent]) => agent === agentId)?.[0];
      // Its first state too: unlike a local unit's, read at startup, it comes whenever the Agent connects.
      if (id !== undefined) this.#set(this.#services.get(id)!, { state: msg.active, sub: msg.sub }, true);
    });
  }

  start(): void {
    void this.#watch();
    this.#timer = setInterval(() => void this.#watch(), WATCH_MS);
    this.#timer.unref();
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  has(id: string): boolean {
    return this.#services.has(id);
  }

  /** The service a server runs as, if it is linked to one. */
  ofServer(serverId: string): ServiceStatus | undefined {
    const id = [...this.#servers].find(([, server]) => server === serverId)?.[0];
    return this.list().find((s) => s.id === id);
  }

  /** The server a service runs as (`ofServer`'s inverse), if it is linked to one: the dashboard's permissions check it as that server. */
  serverOf(serviceId: string): string | undefined {
    return this.#servers.get(serviceId);
  }

  /**
   * Starts, stops or restarts a listed service (`by` goes to the audit log, `byName` to players), without waiting
   * for systemd to finish. With players online on its linked server, a stop or restart first counts down in game,
   * and it resolves with when the action will run; otherwise at once, with null. Audited once it is run or counting
   * down. Rejects if systemctl (or the Agent) fails, or with `CountdownRunning`.
   */
  async act(id: string, verb: ServiceVerb, by: string, byName: string): Promise<number | null> {
    const s = this.#services.get(id)!;
    const serverId = this.#servers.get(id);
    const server = serverId === undefined ? undefined : this.#hub.get(serverId);
    this.#refuseTwo(id, verb);
    const run = () => this.#backend(s).act(verb);
    let at: number | null = null;
    if (verb !== 'start' && server?.online && server.players.length) {
      if (this.#restarts.pending(server.id)) throw new CountdownRunning(server.name);
      // systemctl stop, not the game's own stop: systemd's Restart=always must not bring the server back.
      this.#restarts.schedule(server.id, CLEAN_STOP_MINUTES, by, byName, { stop: verb === 'stop', fire: run });
      at = this.#restarts.pending(server.id)!.at;
    } else {
      await run();
      this.#started(id, verb);
    }
    this.#hub.audit(by, `service ${verb}`, id, at === null ? s.unit : `${s.unit}, after a ${CLEAN_STOP_MINUTES} min countdown`);
    return at;
  }

  /**
   * Starts, stops or restarts a listed service now, with no countdown whoever is online (a countdown that already ran
   * ends in it: a factorio server's restart), without waiting for systemd to finish. Audited as `by`. Rejects for an
   * unlisted id, or if systemctl (or the Agent) fails.
   */
  async now(id: string, verb: ServiceVerb, by: string): Promise<void> {
    const s = this.#services.get(id);
    if (!s) throw new Error(`no service ${id}`);
    this.#refuseTwo(id, verb);
    await this.#backend(s).act(verb);
    this.#started(id, verb);
    this.#hub.audit(by, `service ${verb}`, id, s.unit);
  }

  /** Throws `OneAtATimeRefused` when `verb` would put two servers of a `oneAtATime` group up at once. */
  #refuseTwo(id: string, verb: ServiceVerb): void {
    const why = this.#alone.refusal(id, verb);
    if (why !== null) throw new OneAtATimeRefused(why);
  }

  /** A local unit just started counts as activating until its next read, so a second start can't slip in before it. */
  #started(id: string, verb: ServiceVerb): void {
    if (verb !== 'stop' && !this.#agentOf.has(id)) this.#starting.add(id);
  }

  list(): ServiceStatus[] {
    return [...this.#services.values()].map((s) => ({
      id: s.id,
      unit: s.unit,
      state: this.#states.get(s.id)?.state ?? null,
      sub: this.#states.get(s.id)?.sub ?? null,
      checks: this.#checks.filter((c) => c.service === s.id).map((c) => c.id),
    }));
  }

  /** A listed unit's `Environment=` settings as systemd shows them (`A=b C=d`); undefined if unknown or unreadable. */
  async environment(id: string): Promise<string | undefined> {
    const s = this.#services.get(id);
    if (!s || this.#agentOf.has(id)) return undefined; // an Agent's unit isn't on this machine
    try {
      const out = await this.#run('systemctl', ['show', '--property=Environment', '--', s.unit]);
      return /^Environment=(.*)$/m.exec(out)?.[1];
    } catch (err) {
      console.error(`[services] reading ${s.unit}'s environment failed:`, (err as Error).message);
      return undefined;
    }
  }

  /**
   * Reads a listed service's state from systemd now (rather than at the next round); an Agent's, as it last pushed
   * it. Undefined if unlisted or unread.
   */
  async read(id: string): Promise<ServiceStatus | undefined> {
    const s = this.#services.get(id);
    if (!s) return undefined;
    if (!this.#agentOf.has(id)) await this.#read(s);
    return this.list().find((x) => x.id === id);
  }

  /**
   * A listed service's recent log lines, oldest first (an Agent's: its unit's log file); undefined for an id that
   * isn't listed. Rejects if journalctl (or the Agent) fails.
   */
  async logs(id: string): Promise<string[] | undefined> {
    const s = this.#services.get(id);
    return s && this.#backend(s).logs();
  }

  /** How a listed service is run: through its Agent's requests, else systemctl and journalctl here. */
  #backend(s: ServiceConfig): Backend {
    const agentId = this.#agentOf.get(s.id);
    if (agentId !== undefined) {
      const agents = this.#agents!; // set whenever an Agent backs a service
      return {
        act: (action) => agents.request(agentId, { type: 'serviceAct', action }),
        logs: async () => (await agents.request(agentId, { type: 'journal', unit: s.unit })).lines,
      };
    }
    return {
      act: async (verb) => void (await this.#run('systemctl', [verb, '--no-block', '--', s.unit])),
      logs: async () => {
        const out = await this.#run('journalctl', [`--unit=${s.unit}`, `--lines=${LOG_LINES}`, '--no-pager', '--output=short-iso']);
        return out.split('\n').filter((line) => line !== '');
      },
    };
  }

  async #watch(): Promise<void> {
    if (this.#watching) return; // the last round is still waiting on systemctl
    this.#watching = true;
    try {
      for (const s of this.#services.values()) if (!this.#agentOf.has(s.id)) await this.#read(s);
    } finally {
      this.#watching = false;
    }
  }

  async #read(s: ServiceConfig): Promise<void> {
    let out: string;
    try {
      out = await this.#run('systemctl', ['show', '--property=ActiveState,SubState', '--', s.unit]);
    } catch (err) {
      console.error(`[services] reading ${s.unit} failed:`, (err as Error).message);
      return;
    }
    const prop = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(out)?.[1] ?? 'unknown';
    this.#starting.delete(s.id);
    this.#set(s, { state: prop('ActiveState'), sub: prop('SubState') });
  }

  /** Keeps a service's state, putting a change (with `first`, the first state too) on the stream, a failure also as a notice. */
  #set(s: ServiceConfig, now: { state: string; sub: string }, first = false): void {
    const was = this.#states.get(s.id);
    this.#states.set(s.id, now);
    const at = { target: 'service', id: s.id } as const;
    if (was ? was.state !== now.state || was.sub !== now.sub : first) this.#hub.publishTarget({ ...at, type: 'state', ...now });
    if (now.state === 'failed' && was?.state !== 'failed' && this.#tell(s.id)) {
      this.#hub.publishTarget({ ...at, type: 'notice', severity: 'problem', kind: 'serviceFailed', unit: s.unit });
    }
  }

  /** Whether a failure of service `id` is a notice now: always for a local unit, else once per `FAILED_NOTICE_MS`. */
  #tell(id: string): boolean {
    if (!this.#agentOf.has(id)) return true;
    const now = Date.now();
    if (now - (this.#failedTold.get(id) ?? -Infinity) < FAILED_NOTICE_MS) return false;
    this.#failedTold.set(id, now);
    return true;
  }
}
