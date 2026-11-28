// What `Users` (`users.ts`) checks in untrusted input before a change, and how it refuses: `UsersRefused` (with its
// HTTP status), the `Actor` who asks, `checkGrants` (known roles, each once, servers known and not empty, `owner` only
// unscoped and only by an owner, any other role only with every permission the actor holds), `checkDiscordId` (17 to
// 20 digits or none, set by owners only, held by no other user) and `describeGrants`, a grant list in the audit's
// words. Hub core.

import { can, isOwner, type Grant } from './permissions.ts';
import { OWNER_ROLE, type Roles } from './roles.ts';
import type { GrantRow, UsersStore } from './store.ts';

export class UsersRefused extends Error {
  readonly status: 400 | 403 | 404 | 409;
  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/** Who asks: their audit label, their user id (null for the CLI) and their grants. */
export type Actor = { label: string; userId: string | null; grants: readonly Grant[] };

const DISCORD_ID = /^\d{17,20}$/;

/** Grants from untrusted input, within what the actor may hand out. */
export function checkGrants(roles: Roles, known: (id: string) => boolean, actor: Actor, input: unknown): GrantRow[] {
  if (!Array.isArray(input)) throw new UsersRefused(400, 'Give grants as a list');
  const out: GrantRow[] = [];
  for (const raw of input as Record<string, unknown>[]) {
    const role = typeof raw?.roleId === 'string' ? roles.get(raw.roleId) : undefined;
    if (!role) throw new UsersRefused(400, 'Unknown role');
    if (out.some((g) => g.roleId === role.id)) throw new UsersRefused(400, `${role.name} is granted twice`);
    const servers = checkServers(known, raw.servers);
    if (role.id === OWNER_ROLE) {
      if (servers) throw new UsersRefused(400, 'Owner is for every server');
      if (!isOwner(actor.grants)) throw new UsersRefused(403, 'Only an owner may grant Owner');
    } else if (!isOwner(actor.grants)) {
      const missing = role.permissions.find((p) => !can(actor.grants, p));
      if (missing) throw new UsersRefused(403, `You can't grant ${role.name}: it has ${missing}, which you don't hold`);
    }
    out.push({ roleId: role.id, servers });
  }
  return out;
}

function checkServers(known: (id: string) => boolean, input: unknown): string[] | null {
  if (input === undefined || input === null) return null;
  if (!Array.isArray(input) || !input.length) throw new UsersRefused(400, 'Pick at least one server, or every server');
  const servers = [...new Set(input as unknown[])];
  const unknown = servers.find((s) => typeof s !== 'string' || !known(s));
  if (unknown !== undefined) throw new UsersRefused(400, `Unknown server: ${String(unknown)}`);
  return servers as string[];
}

/** A Discord id, 17 to 20 digits or none; owners set them (a chat line goes out under the linked name), and no two users share one. */
export function checkDiscordId(store: Pick<UsersStore, 'userByDiscordId'>, input: unknown, actor: Actor, self?: string): string | null {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string' || !DISCORD_ID.test(input)) throw new UsersRefused(400, 'A Discord id is 17 to 20 digits');
  if (!isOwner(actor.grants)) throw new UsersRefused(403, 'Only an owner may set a Discord id');
  const holder = store.userByDiscordId(input);
  if (holder && holder.id !== self) throw new UsersRefused(409, `${holder.username} has that Discord id`);
  return input;
}

/** A grant list as the audit words it: each role's name, and its servers when scoped. */
export function describeGrants(roles: Roles, grants: GrantRow[]): string {
  if (!grants.length) return 'no roles';
  return grants.map((g) => `${roles.get(g.roleId)?.name ?? g.roleId}${g.servers ? ` on ${g.servers.join(', ')}` : ''}`).join('; ');
}
