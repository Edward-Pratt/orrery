// What `ServerHub` sends to a server's game connection (over `ServerCtx`, `server-ctx.ts`): `say` (a chat line in game,
// marked with where it came from), `broadcast` (a line from the hub itself to everyone in game, such as a countdown's: a
// Mod's server runs `say <text>`; a factorio server's Agent gets a `notice`), `backup` (a Backup now: a Mod's server runs
// `backup start`; a factorio server's Agent gets `save`) and `sendLinkResult` (how a player's `/discord link` or `unlink`
// went). Hub core.

import { LIMITS } from '../protocol.ts';
import type { ChatSource } from '../types.ts';
import { runCommand } from './commands.ts';
import { send, type ServerCtx } from './server-ctx.ts';
import { mcText } from './server-text.ts';

/** `ServerHub.say`: see there. */
export function say(c: ServerCtx, id: string, author: string, message: string, source: ChatSource): boolean {
  const conn = c.conns.get(id);
  const text = mcText(message, 256);
  if (!conn || !text) return false;
  const msg = { type: 'say', author: mcText(author, 32) || '?', message: text, source } as const;
  send(conn.socket, msg);
  c.emit({ ...msg, serverId: id });
  return true;
}

/** `ServerHub.broadcast`: see there. */
export function broadcast(c: ServerCtx, id: string, text: string, by: string): Promise<void> {
  if (c.states.get(id)?.game !== 'factorio') return runCommand(c, id, `say ${text}`, by).then(() => {});
  const conn = c.conns.get(id);
  const message = mcText(text, LIMITS.message);
  if (!conn) return Promise.reject(new Error(`${c.states.get(id)!.name} is offline`));
  if (!message) return Promise.reject(new Error('empty notice'));
  send(conn.socket, { type: 'notice', message });
  return Promise.resolve();
}

/** `ServerHub.backup`: see there. */
export function backup(c: ServerCtx, id: string, by: string): Promise<string[]> {
  if (c.states.get(id)?.game !== 'factorio') return runCommand(c, id, 'backup start', by);
  const conn = c.conns.get(id);
  if (!conn) return Promise.reject(new Error(`${c.states.get(id)!.name} is offline`));
  c.audit(by, 'backup', id, 'save');
  send(conn.socket, { type: 'save' });
  return Promise.resolve([]);
}

/** `ServerHub.sendLinkResult`: see there. */
export function sendLinkResult(c: ServerCtx, id: string, player: string, ok: boolean, message: string): boolean {
  const conn = c.conns.get(id);
  if (!conn) return false;
  send(conn.socket, { type: 'linkResult', player, ok, message });
  return true;
}
