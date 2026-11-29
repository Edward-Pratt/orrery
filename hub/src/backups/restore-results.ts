// How a restored save's first start went, from its Agent (`restoreResult`), for `startHub` (`watchRestoreResults`):
// each taken once (an Agent sends it again on each connect until its write went out; the last 100 taken are kept by
// Agent, copy and outcome, so a repeat is dropped), for the server that Agent runs: audited `restore` as `hub:restore`
// (`<copy>: ok: <detail>` or `<copy>: rolled back: <detail>`), the `gate` step ended on the stream (`restoreStep`, done
// or failed, also when no job from the dashboard waits: the server may have been started later by hand), and a
// rollback announced (`restoreRolledBack`, a problem, which Discord posts to the alerts channel), or a failure the Agent
// couldn't roll back (`failed`: `restoreFailed`, likewise). The copy's name and
// the detail are the Agent's: display and audit text only. Hub core.

import type { Agents } from '../agents/agents.ts';
import type { ServerHub } from '../servers/servers.ts';

const KEPT = 100;

export function watchRestoreResults(agents: Pick<Agents, 'on'>, hub: Pick<ServerHub, 'get' | 'audit' | 'publish'>, agentOf: ReadonlyMap<string, string>): void {
  const serverOf = new Map([...agentOf].map(([server, agent]) => [agent, server]));
  const taken: string[] = [];
  agents.on('restoreResult', (agentId, msg) => {
    const serverId = serverOf.get(agentId);
    const server = serverId === undefined ? undefined : hub.get(serverId);
    if (!serverId || !server) return;
    const key = JSON.stringify([agentId, msg.name, msg.outcome]);
    if (taken.includes(key)) return;
    taken.push(key);
    if (taken.length > KEPT) taken.shift();
    const ok = msg.outcome === 'ok';
    hub.audit('hub:restore', 'restore', serverId, `${msg.name}: ${msg.outcome}: ${msg.detail}`);
    hub.publish(serverId, { kind: 'restoreStep', severity: 'info', save: msg.name, step: 'gate', state: ok ? 'done' : 'failed', detail: msg.detail });
    if (!ok) hub.publish(serverId, { kind: msg.outcome === 'failed' ? 'restoreFailed' : 'restoreRolledBack', severity: 'problem', name: server.name, save: msg.name, detail: msg.detail });
  });
}
