// Where an event is posted (`channelFor`): its server's channel, or the alerts channel for the host's, services' and
// checks' notices and a factorio server's `verificationOff`, `verificationOn`, `settingsRolledBack` and `restoreRolledBack` (`ADMINS_ONLY`:
// not in the players' channel, and not posted without an alerts channel); `postTargets` posts the target events there,
// an Agent's `agentLost` and `agentBack` through the hold in `agents/alert-hold.ts` (`agentAlerts`: each at most once per
// 10 minutes per Agent); the stream and the dashboard keep every event.

import { formatTargetEvent } from './format-target.ts';
import { agentAlerts, isAgentNotice } from '../agents/agents.ts';
import type { Post } from './format-text.ts';
import type { DiscordConfig } from '../config.ts';
import type { LiveEvent, ServerHub, TargetEvent } from '../servers/servers.ts';

/**
 * A server's notices for the admins alone: user verification turned off or on, and game settings put back (a
 * rollback can bring back a leaked game password), and a restore rolled back (with Factorio's error). The server's channel is where its players read: saying there that
 * names aren't checked would tell anyone with the game password they can join under an admin's name.
 */
const ADMINS_ONLY = new Set<string>(['verificationOff', 'verificationOn', 'settingsRolledBack', 'restoreRolledBack', 'restoreFailed']);

/**
 * Where an event is posted: its server's channel, or the alerts channel for the host, services and checks and for a
 * server's notices for the admins alone (`ADMINS_ONLY`); without an alerts channel those are not posted.
 */
export function channelFor(e: LiveEvent, cfg: DiscordConfig): string | undefined {
  if ('target' in e || (e.type === 'notice' && ADMINS_ONLY.has(e.kind))) return cfg.alertsChannel;
  return Object.hasOwn(cfg.channels, e.serverId) ? cfg.channels[e.serverId] : undefined;
}

/**
 * Posts each announced event about the host, a service or a check to the alerts channel (none: not posted), an
 * Agent's lost and back through `agentAlerts`. Server events never come this way: they go to their own server's
 * channel. Returns what stops it (held alerts dropped).
 */
export function postTargets(hub: ServerHub, cfg: DiscordConfig, post: (channelId: string, message: Post) => Promise<void>): () => void {
  const send = (e: TargetEvent) => {
    const channelId = channelFor(e, cfg);
    const message = formatTargetEvent(e);
    if (!channelId || !message) return;
    post(channelId, message).catch((err) => console.error(`[discord] alert for ${e.target} ${e.id} failed:`, err));
  };
  const agents = agentAlerts(send);
  const listener = (e: TargetEvent) => (isAgentNotice(e) ? agents.seen(e) : send(e));
  hub.on('target', listener);
  return () => {
    hub.off('target', listener);
    agents.stop();
  };
}
