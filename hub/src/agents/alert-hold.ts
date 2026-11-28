// An Agent's `agentLost` and `agentBack` held for a frontend that alerts on them (`agentAlerts`, `AGENT_ALERT_MS`):
// each kind at most once per 10 minutes per Agent; one sooner is held and passed on when its 10 minutes are up if it
// is still that Agent's latest, and one that would repeat what the frontend last said is not passed on, so a back
// after a held lost is held too. Discord's alerts channel uses it; the stream and the dashboard keep every event.

import type { TargetEvent } from '../servers/servers.ts';

/** How often an Agent's `agentLost`, and its `agentBack`, may each be passed on: once per 10 minutes. */
export const AGENT_ALERT_MS = 10 * 60_000;

export type AgentNotice = Extract<TargetEvent, { type: 'notice'; kind: 'agentLost' | 'agentBack' }>;

export const isAgentNotice = (e: TargetEvent): e is AgentNotice =>
  e.type === 'notice' && (e.kind === 'agentLost' || e.kind === 'agentBack');

/**
 * An Agent's `agentLost` and `agentBack` for a frontend (`seen` takes each; `post` puts one up): each kind at most once
 * per `AGENT_ALERT_MS` per Agent. One that comes sooner is held and posted when its 10 minutes are up, if it is still
 * the Agent's latest; one that would only repeat what the frontend last said is not posted, so a back after a held lost
 * is held too. A flapping Agent can't flood the frontend, and its last word is never wrong for longer than 10 minutes;
 * the stream and the dashboard keep every event. `stop` drops what is held.
 */
export function agentAlerts(post: (e: AgentNotice) => void): { seen: (e: AgentNotice) => void; stop: () => void } {
  type Agent = { shown: AgentNotice['kind'] | null; at: Record<AgentNotice['kind'], number>; latest: AgentNotice; timer?: NodeJS.Timeout };
  const agents = new Map<string, Agent>(); // by host id: configured Agents only
  const ago = (now: number, stamp: number) => (now < stamp ? Infinity : now - stamp); // a clock stepped back: long ago
  const show = (a: Agent) => {
    clearTimeout(a.timer);
    a.timer = undefined;
    const e = a.latest;
    if (e.kind === a.shown) return; // the frontend says so already
    const now = Date.now();
    const wait = AGENT_ALERT_MS - ago(now, a.at[e.kind]);
    if (wait > 0) return void (a.timer = setTimeout(() => show(a), wait).unref());
    a.shown = e.kind;
    a.at[e.kind] = now;
    post(e);
  };
  return {
    seen: (e) => {
      let a = agents.get(e.id);
      if (!a) agents.set(e.id, (a = { shown: null, at: { agentLost: -Infinity, agentBack: -Infinity }, latest: e }));
      a.latest = e;
      show(a);
    },
    stop: () => {
      for (const a of agents.values()) clearTimeout(a.timer);
    },
  };
}
