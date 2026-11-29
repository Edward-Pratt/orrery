// The two first lines of the Agent port, for `Agents`, over its state (`Handshake`, by reference). `agentHello`: an
// `agentHello` whose id is in config with the peer's `address`, its token by `timingSafeEqual` and the protocol in
// range is welcomed (a second connection replaces the first, its version and Node kept, `agentUp` and, after a loss,
// `agentBack` with a host notice); its lines then go to `dispatch.ts`'s `agentLine`, and when it closes (`closed`) its
// pending requests are dropped and, unless a newer one replaced it, `ServerHub.agentDown` and, without `bye`, one
// `agentLost` host notice. `gameHello`: a game `hello` for that Agent's own `server` while its Agent connection is up
// goes to `ServerHub.attach`, whose handler gets its lines, parsed with `parseModLine` and within their budgets
// (`cmdLate`, `quest` and `achievement`, which an Agent never sends, dropped: `NOT_FROM_AGENTS`). Either is refused
// (`reconnecting too fast`) under `handshakeMs` after the last one of its kind for that Agent was welcomed (`tooSoon`).
// Hub core.

import type { Socket } from 'node:net';
import type { AgentConfig, AgentsIntegration } from '../config.ts';
import { parseModLine, type AgentHello, type Hello, type ModMsg } from '../protocol.ts';
import { protocolRefusal, tokenMatches, type ServerHub } from '../servers/servers.ts';
import { ago, connBudgets, type Budget } from './budgets.ts';
import { agentLine, newPlayers, dropPending, type Conn, type Dispatch } from './dispatch.ts';
import { reject, send, type Next } from './listener.ts';

/** What a Mod sends but an Agent's game connection never does (docs/protocol.md): dropped from it. */
const NOT_FROM_AGENTS = new Set<string>(['cmdLate', 'quest', 'achievement'] satisfies ModMsg['type'][]);

/** What the first lines need of `Agents`: its config, its registry and counts (by reference) and its timings. */
export type Handshake = {
  hub: Pick<ServerHub, 'attach' | 'agentUp' | 'agentDown' | 'publishTarget' | 'get'>;
  cfg: AgentsIntegration;
  byId: Map<string, AgentConfig>;
  conns: Map<string, Conn>;
  versions: Map<string, string>;
  nodes: Map<string, string>; // each Agent's Node, as its latest hello named it
  lost: Set<string>; // lost (not after `bye`) and not back yet
  welcomed: Map<string, number>; // when each `agent <id>` and `game <server id>` was last welcomed
  silenceMs: number;
  handshakeMs: number;
  closing: boolean;
  /** A connection's budgets by its key. */
  budget: (key: string) => Budget;
  /** What `agentLine` needs of `Agents`. */
  dispatch: Dispatch;
  /** The `Agents` emitter's `agentUp`, `agentLost` and `agentBack`. */
  emit: (event: 'agentUp' | 'agentLost' | 'agentBack', agentId: string) => void;
};

/** Whether connection `key` was welcomed under `handshakeMs` ago; if not, it is being welcomed now. */
function tooSoon(h: Handshake, key: string): boolean {
  const now = Date.now();
  if (ago(now, h.welcomed.get(key) ?? -Infinity) < h.handshakeMs) return true;
  h.welcomed.set(key, now);
  return false;
}

export function agentHello(h: Handshake, socket: Socket, peer: string, hello: AgentHello): Next {
  const cfg = h.byId.get(hello.agentId);
  const reason =
    protocolRefusal(hello.protocol) ??
    (cfg && cfg.address === peer && tokenMatches(cfg.token, hello.token) ? null : 'unknown agentId or bad token');
  if (!cfg || reason) return reject(socket, reason ?? 'unknown agentId or bad token');
  const key = `agent ${cfg.id}`;
  if (tooSoon(h, key)) return reject(socket, 'reconnecting too fast');
  const budget = h.budget(key);
  const conn: Conn = { socket, bye: false, silence: setTimeout(() => socket.destroy(), h.silenceMs), pending: new Map(), budgets: connBudgets(budget) };
  const old = h.conns.get(cfg.id);
  h.conns.set(cfg.id, conn);
  old?.socket.destroy();
  h.versions.set(cfg.id, hello.agentVersion);
  if (hello.node === undefined) h.nodes.delete(cfg.id);
  else h.nodes.set(cfg.id, hello.node);
  send(socket, { type: 'welcome' });
  h.hub.agentUp(cfg.server);
  h.emit('agentUp', cfg.id);
  if (h.lost.delete(cfg.id)) {
    h.hub.publishTarget({ target: 'host', id: cfg.id, type: 'notice', severity: 'good', kind: 'agentBack', name: cfg.name });
    h.emit('agentBack', cfg.id);
  }
  socket.on('close', () => closed(h, cfg, conn));
  return { lines: budget.lines, onLine: (line) => agentLine(cfg, conn, line, h.dispatch) };
}

export function gameHello(h: Handshake, socket: Socket, peer: string, hello: Hello): Next {
  const cfg = h.cfg.agents.find((a) => a.server === hello.serverId);
  const reason =
    protocolRefusal(hello.protocol) ??
    (cfg && cfg.address === peer && tokenMatches(cfg.token, hello.token)
      ? h.conns.has(cfg.id)
        ? null
        : 'its agent is not connected'
      : 'unknown serverId or bad token');
  if (reason) return reject(socket, reason);
  const key = `game ${hello.serverId}`;
  if (tooSoon(h, key)) return reject(socket, 'reconnecting too fast');
  const budget = h.budget(key);
  const budgets = connBudgets(budget);
  const handle = h.hub.attach(socket, hello.serverId, hello.modVersion);
  return {
    lines: budget.lines,
    onLine: (line) => {
      const msg = parseModLine(line);
      // Junk after the handshake, and what an Agent never sends, is ignored; a message over its type's budget is dropped.
      if (!msg || msg.type === 'hello' || NOT_FROM_AGENTS.has(msg.type) || !budgets.allows(msg)) return;
      handle(msg.type === 'heartbeat' ? newPlayers(h.hub, hello.serverId, budget, msg) : msg);
    },
  };
}

function closed(h: Handshake, cfg: AgentConfig, conn: Conn): void {
  clearTimeout(conn.silence);
  dropPending(conn, cfg.id);
  if (h.conns.get(cfg.id) !== conn) return; // replaced by a newer connection
  h.conns.delete(cfg.id);
  if (h.closing) return;
  h.hub.agentDown(cfg.server);
  if (conn.bye) return;
  h.lost.add(cfg.id);
  h.hub.publishTarget({ target: 'host', id: cfg.id, type: 'notice', severity: 'warning', kind: 'agentLost', name: cfg.name });
  h.emit('agentLost', cfg.id);
}
