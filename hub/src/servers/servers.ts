// `ServerHub`: the Mod port (`listen`) and the Agents' game connections (`attach(socket, serverId, modVersion)` from
// `Agents`, which keeps reading the socket and feeds the returned function its messages, parsed and within their
// budgets; the socket joins those `close` destroys), per-server state, liveness (crash/stop/hung; `start()`, which
// `startHub` always calls, runs hung detection and the 60 s grace period, after which a server that can't connect
// stays unknown: a factorio server whose Agent isn't connected, a minecraft one while the Mod port isn't open
// (`listen`, only with `integrations.minecraft`)), the Agent rules (`agentUp`/`agentDown`: an Agent leaving drops its
// server's game connection and makes it `lost`), `downs(id)` (how many times a server's game connection went away
// since the hub started, counted whether or not its down event fits the lifecycle budget), what it sends in game
// (`say`, `broadcast`, `backup`, `sendLinkResult`), `runCommand`, `audit` (entries go to the `HubOptions.audit` sink: the
// database), `event` emitter (game, lifecycle and hub-core `notice` events, plus `say` for chat sent in game, with its
// `source` (`discord` or `dashboard`), `console` for command output, late output included, `tps` and `paused` from
// heartbeats), `publish` (hub-core modules put typed notices — kind, severity, details — on it), `modVersion` (what a
// server's Mod reported in its latest hello, kept after it disconnects), and `publishTarget` for notices about the
// host, a service, a check or a deploy (`target` events, apart from server `event`s so server handlers never see
// them). The API frontends use.
// The class owns the listener and every socket; the state (`newCtx`) is shared with its flows (`ServerCtx`,
// `server-ctx.ts`): a connection's handshake, open and close and an Agent leaving (`connections.ts`), its messages and
// hung detection (`dispatch.ts`), hung detection's and the grace period's timers (`liveness.ts`), the lifecycle events
// and a factorio server's budget for them (`lifecycle-budget.ts`), `runCommand` (`commands.ts`), what it sends in game
// (`outgoing.ts`), and the text and hello checks (`server-text.ts`). This file re-exports the names callers import from
// it.

import { EventEmitter } from 'node:events';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import type { ModMsg } from '../protocol.ts';
import type { Announcement, AuditEntry, ChatSource, HubEvent, Notice, ServerState, TargetEvent } from '../types.ts';
import { runCommand } from './commands.ts';
import { agentDown, open, readHandshake } from './connections.ts';
import { clearTimers, startLiveness } from './liveness.ts';
import { backup, broadcast, say, sendLinkResult } from './outgoing.ts';
import { newCtx, type HubOptions, type ServerConfig, type ServerCtx } from './server-ctx.ts';

export { CommandRefused } from './commands.ts';
export type { HubOptions, ServerConfig } from './server-ctx.ts';
export { mcText, protocolRefusal, stripCodes, tokenMatches, truncate } from './server-text.ts';
export type {
  Announcement,
  AuditEntry,
  ChatSource,
  FeedEvent,
  GameMsg,
  HubEvent,
  CheckStatus,
  HostSample,
  HubOutput,
  Lifecycle,
  LiveEvent,
  Notice,
  Paused,
  ServerState,
  ServiceStatus,
  ServiceVerb,
  Severity,
  Target,
  TargetEvent,
  TargetNotice,
  Tps,
} from '../types.ts';

/**
 * Owns the game connections (a Mod's on the Mod port; an Agent's for its factorio server, handed over by `Agents`
 * through `attach`) and every configured server's state.
 * Frontends (Discord now, a web dashboard later) use only this public API.
 * Server events are `event`s; events about the host, services and checks are `target`s, so server handlers never see them.
 */
export class ServerHub extends EventEmitter<{ event: [HubEvent]; target: [TargetEvent] }> {
  #c: ServerCtx; // the state, and what the flows share with this (`server-ctx.ts`)
  #sockets = new Set<Socket>(); // every accepted or attached socket, including ones still before the handshake
  #server: Server | null = null;
  #stopLiveness: () => void = () => {}; // hung detection and the grace period, from `start`
  #graceMs: number;
  #audit: (entry: AuditEntry) => void;

  constructor(servers: ServerConfig[], opts: HubOptions = {}) {
    super();
    this.#graceMs = opts.graceMs ?? 60_000; // longer than the mod's 30 s max reconnect backoff
    this.#audit = opts.audit ?? (() => {});
    this.#c = newCtx(
      servers,
      opts,
      (e) => this.emit('event', e),
      (actor, action, target, details) => this.audit(actor, action, target, details),
    );
  }

  /**
   * Starts hung detection and the grace period, whichever connections come (the Mod port's, the Agent port's): the
   * hub always calls it.
   */
  start(): void {
    this.#stopLiveness = startLiveness(this.#c, this.#graceMs);
  }

  /** Opens the Mod port. Resolves with the bound port (pass 0 for a random one). */
  listen(port: number, host = '127.0.0.1'): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = createServer((socket) => this.#accept(socket));
      server.once('error', reject);
      server.listen(port, host, () => {
        this.#server = server;
        this.#c.listening = true;
        resolve((server.address() as AddressInfo).port);
      });
    });
  }

  close(): Promise<void> {
    this.#c.closing = true;
    this.#stopLiveness();
    clearTimers(this.#c);
    for (const socket of this.#sockets) socket.destroy();
    return new Promise((resolve) => (this.#server ? this.#server.close(() => resolve()) : resolve()));
  }

  list(): ServerState[] {
    return [...this.#c.states.values()].map((s) => ({ ...s, players: [...s.players], dims: [...s.dims] }));
  }

  get(id: string): ServerState | undefined {
    const s = this.#c.states.get(id);
    return s && { ...s, players: [...s.players], dims: [...s.dims] };
  }

  /**
   * How many times the server's game connection has gone away since the hub started (it closed, or went with its
   * Agent): it counts even when a factorio server's `stopped`, `crashed` or `lost` is dropped over its lifecycle
   * budget, so a restart countdown can tell the server went down since it began without that event.
   */
  downs(id: string): number {
    return this.#c.downs.get(id) ?? 0;
  }

  /** The version the server's Mod reported in its latest hello; undefined if it never connected. */
  modVersion(id: string): string | undefined {
    return this.#c.modVersions.get(id);
  }

  /**
   * Broadcasts a chat line in-game, marked with where it came from (`author`: a Discord name, or a dashboard user's
   * username or the name they linked). False if the server is offline or the text is empty after cleaning.
   */
  say(id: string, author: string, message: string, source: ChatSource): boolean {
    return say(this.#c, id, author, message, source);
  }

  /**
   * A line from the hub itself to everyone in game, such as a countdown's. A Mod's server runs `say <text>`, a console
   * command audited as `by` and put on the stream like any; a factorio server's Agent gets a `notice` and builds the
   * game's command itself. Rejects if the server is offline or the text is empty after cleaning.
   */
  broadcast(id: string, text: string, by: string): Promise<void> {
    return broadcast(this.#c, id, text, by);
  }

  /**
   * Starts a Backup now. A Mod's server runs `backup start` through `runCommand` (audited as a command, resolved with
   * its output); a factorio server's Agent gets `save` (audited as `backup`, resolved with no output) and makes a named
   * save itself. Either way the game's `backup` event follows when it is done. Rejects if the server is offline.
   */
  backup(id: string, by: string): Promise<string[]> {
    return backup(this.#c, id, by);
  }

  /** Puts a hub-core notice about a server on the event stream. */
  publish(serverId: string, notice: Notice): void {
    this.emit('event', { ...notice, type: 'notice', serverId });
  }

  /** Puts a hub-core event about the host, a service or a check (a notice, a host sample) on the event stream. */
  publishTarget(e: TargetEvent): void {
    this.emit('target', e);
  }

  /** Puts a hub-core announcement (a quest batch, a new link, the daily summary) about a server on the event stream. */
  announce(serverId: string, announcement: Announcement): void {
    this.emit('event', { ...announcement, serverId });
  }

  /** Tells a player in game how their `/discord link` or `unlink` went. False if the server is offline. */
  sendLinkResult(id: string, player: string, ok: boolean, message: string): boolean {
    return sendLinkResult(this.#c, id, player, ok, message);
  }

  /** Records an action on server `target` in the audit log. */
  audit(actor: string, action: string, target: string, details = ''): void {
    this.#audit({ actor, action, target, details });
  }

  /**
   * Runs a console command, control characters taken out; a Mod's without a leading `/`, a factorio server's as typed
   * (`/players`: Factorio's console takes plain text as chat) and at most `LIMITS.text` (256) characters, as its Agent
   * takes no longer one (else `CommandRefused`). `by` names who asked, for the audit log. `onLate` gets output that
   * arrives after the result (e.g. spark's profiler link), for 15 minutes. The output, late or not, also goes on the
   * event stream.
   */
  runCommand(id: string, command: string, by: string, onLate?: (output: string[]) => void): Promise<string[]> {
    return runCommand(this.#c, id, command, by, onLate);
  }

  /**
   * A factorio server's game connection, its hello already checked by `Agents` (the Agent's token, for its own server,
   * while its Agent connection is up). From here it is like a Mod's: the welcome goes out, and the returned function
   * takes each of its messages, which `Agents` reads with its line cap and budgets and parses with `parseModLine`.
   */
  attach(socket: Socket, serverId: string, modVersion: string): (msg: ModMsg) => void {
    this.#sockets.add(socket);
    socket.on('close', () => this.#sockets.delete(socket));
    return open(this.#c, socket, serverId, modVersion);
  }

  /** A factorio server's Agent connection is up: its game connection may come, and it is offline until it does. */
  agentUp(serverId: string): void {
    this.#c.agentsUp.add(serverId);
  }

  /**
   * A factorio server's Agent left, by `bye` or lost: its game connection (if any) is dropped and the server is `lost`
   * (unknown, nothing posted), even if that connection had just closed without `stopping`.
   */
  agentDown(serverId: string): void {
    agentDown(this.#c, serverId);
  }

  #accept(socket: Socket): void {
    this.#sockets.add(socket);
    readHandshake(this.#c, socket, () => this.#sockets.delete(socket));
  }
}
