// The App's push (`startPush`), a frontend: every live event `ServerHub` emits, servers' and the rest, goes through
// `pushOf`, and each push it makes goes to every live device (`Devices.live`) through `Fcm`; a device FCM calls gone is
// dropped. An Agent's `agentLost` and `agentBack` go through their own `agentAlerts` hold first (Discord has another),
// so a flapping Agent can't buzz the phone more than once per 10 minutes. Sends run in the background: an event's
// listener never waits on Google. Returns what stops it (held alerts dropped).

import { agentAlerts, isAgentNotice } from '../agents/agents.ts';
import type { HubEvent, ServerHub, TargetEvent } from '../servers/servers.ts';
import type { Devices } from './devices.ts';
import type { Fcm } from './fcm.ts';
import { pushOf } from './select.ts';

export function startPush(hub: Pick<ServerHub, 'on' | 'off'>, devices: Pick<Devices, 'live' | 'drop'>, fcm: Pick<Fcm, 'send'>): () => void {
  const push = (e: HubEvent | TargetEvent) => {
    const message = pushOf(e);
    if (!message) return;
    for (const { token } of devices.live()) {
      void fcm.send(token, message).then((outcome) => outcome === 'gone' && devices.drop(token));
    }
  };
  const agents = agentAlerts(push);
  const onTarget = (e: TargetEvent) => (isAgentNotice(e) ? agents.seen(e) : push(e));
  hub.on('event', push);
  hub.on('target', onTarget);
  return () => {
    hub.off('event', push);
    hub.off('target', onTarget);
    agents.stop();
  };
}
