// `OneAtATime` (docs/notes/fabric-astral.md): servers that share the host's memory (`oneAtATime`, a group name in
// their config), so the hub starts one only while every other of its group is down. `refusal(serviceId, verb)`: for a
// `start` or `restart` of a server's linked service that isn't running (active, activating or reloading), the reason
// it can't (another server of its group is online, or its service runs or is still stopping), else null; a restart of the running one, a
// stop, and a service of no group always pass. Another server counts as up while a pack or game update runs on it
// (`updating`: its job stops it and starts it again). `Services.act` and `now` ask it before every start, so the
// dashboard, Discord, a pack update's start and a countdown's restart all hold to it; it reads `Services`' last
// states (a start just run counts as `activating` until the next read) and `ServerHub`'s. Hub core.

import type { ServerSettings } from '../config.ts';
import type { ServerHub, ServiceVerb } from '../servers/servers.ts';

/** A start refused because another server of its group is up: 409, naming it. */
export class OneAtATimeRefused extends Error {}

const RUNNING = ['active', 'activating', 'reloading'];
/** Another server's unit still holds its memory while it stops, too. */
const HOLDING = [...RUNNING, 'deactivating'];

export class OneAtATime {
  #hub: Pick<ServerHub, 'get'>;
  #state: (serviceId: string) => string | undefined;
  #updating: (serverId: string) => string | null;
  /** service id -> its server's id and group */
  #members = new Map<string, { server: string; group: string }>();

  constructor(
    hub: Pick<ServerHub, 'get'>,
    servers: Pick<ServerSettings, 'id' | 'service' | 'oneAtATime'>[],
    state: (serviceId: string) => string | undefined,
    updating: (serverId: string) => string | null = () => null,
  ) {
    this.#hub = hub;
    this.#state = state;
    this.#updating = updating;
    for (const s of servers) if (s.service && s.oneAtATime) this.#members.set(s.service, { server: s.id, group: s.oneAtATime });
  }

  /** Why `verb` on this service would put two servers of a group up at once; null if it may go ahead. */
  refusal(serviceId: string, verb: ServiceVerb): string | null {
    const me = this.#members.get(serviceId);
    if (!me || verb === 'stop' || RUNNING.includes(this.#state(serviceId) ?? '')) return null;
    for (const [other, o] of this.#members) {
      if (other === serviceId || o.group !== me.group) continue;
      const server = this.#hub.get(o.server);
      const mine = this.#hub.get(me.server)?.name ?? me.server;
      const job = this.#updating(o.server);
      if (job) return `A ${job} runs on ${server?.name ?? o.server}, which shares the host one at a time with ${mine}: wait for it to end.`;
      if (server?.online || HOLDING.includes(this.#state(other) ?? '')) {
        return `Stop ${server?.name ?? o.server} first: it shares the host one at a time with ${mine}.`;
      }
    }
    return null;
  }
}
