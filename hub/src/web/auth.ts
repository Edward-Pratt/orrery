// Web login and sessions (`authRoutes`, registered by `webApi` right after the reads without a session). First the
// CSRF check (Origin and a JSON content type on everything but GET/HEAD; an upload's chunk is raw bytes), so the login
// gets it too; a request with an `Authorization` header (the App's) and the App's login need no Origin, only JSON. That
// holds only because such a request is never logged in by its cookie (a bad header is 401, never a cookie fallback)
// and the App's login sets none: keep both, or the skip is a CSRF hole. Then, without a session:
// `POST /api/login` (`LoginRequest`: 204 and the `session` cookie; 401 "Wrong
// username or password" for an unknown name, a wrong password, a user without one and a disabled user alike; 429
// with `Retry-After` while `LoginLimit` locks the name from that address, or the address, and while `MAX_VERIFYING`
// password checks run, so a flood can't fill Node's thread pool), `GET /api/invites/:token` (`InviteInfo`; 404
// unknown, used or expired), `POST /api/invites/:token` (`PasswordRequest`: `Users.acceptInvite`, then logged in as
// a login is) and `POST /api/app/session` (the App's login: `/api/login`'s check, limits and answers, but 200
// `AppSession`, its token, and no cookie). Then the session check every later route sits behind: the session's row
// (`Authorization: Bearer <token>` when the header is there, never then the cookie, so one request can't mix the two;
// else the `session` cookie), then its user, read afresh on
// every request (`sessionUser`: a missing or disabled user is 401, so a changed grant counts at once; the event stream re-checks it); `c.get('user')` is a
// `SessionUser`, `c.get('session')` the session's hash, `c.get('bearer')` whether it came by the header (the App's). Then the session's own routes: `GET /api/me` (`Me` only), `PUT
// /api/me/password` (`PasswordChange`: the current one checked, and limited, as a login is; the user's other sessions
// end), `POST /api/me/logout-all` and `POST /api/logout` (a cookie cleared only on a cookie session). A login's address is the last `X-Forwarded-For` entry
// (Caddy's: the hub binds loopback, so the header is always Caddy's), else the socket's. Session ids are random, sent
// in an httpOnly, Secure, SameSite=Lax cookie on `/api` or, to the App alone, in its login's answer, stored as
// `hashToken`, and expire after `sessionDays`; an App session is a dashboard one that arrived another way. A login is
// one console line (a failure with its address); passwords and tokens are never logged.

import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppSession, InviteInfo, Me } from '../api.ts';
import type { WebIntegration } from '../config.ts';
import type { LoginLimit } from '../users/login-limit.ts';
import { isOwner, permissionsOf } from '../users/permissions.ts';
import { hashToken, type UserRow, type UsersStore } from '../users/store.ts';
import { UsersRefused, type Users } from '../users/users.ts';
import { jsonBody, usersActor } from './request.ts';
import type { Env } from './web.ts';

export type AuthDeps = { users: Users; sessions: UsersStore; limit: LoginLimit };

const DAY_S = 24 * 60 * 60;
const COOKIE = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/api' } as const;
/** An upload's chunk: the one request that isn't JSON. */
const CHUNK = /^\/api\/uploads\/[^/]+$/;
/** Password checks at once, at most: each holds one of the 4 threads of Node's pool (files, DNS) for ~40 ms. */
export const MAX_VERIFYING = 2;
const WRONG = 'Wrong username or password';
/** The App's login: it has no token yet, so no header to skip the Origin check by. */
const APP_LOGIN = '/api/app/session';

/**
 * The App's session token: what follows `Bearer ` in the `Authorization` header; '' for a header that holds none (no
 * session, never the cookie's); undefined without the header (a dashboard request, by its cookie).
 */
function bearerOf(c: Context<Env>): string | undefined {
  const header = c.req.header('authorization');
  if (header === undefined) return undefined;
  return /^Bearer ([A-Za-z0-9_-]{1,128})$/i.exec(header)?.[1] ?? '';
}

/** The user a session (its hash) logs in, with their grants: undefined once it has expired or ended, or its user is gone or disabled. */
export function sessionUser({ users, sessions }: Pick<AuthDeps, 'users' | 'sessions'>, session: string): ReturnType<Users['resolve']> {
  const userId = sessions.session(session);
  const found = userId ? users.resolve(userId) : undefined;
  return found && !found.user.disabled ? found : undefined;
}

/** The client's address: the last `X-Forwarded-For` entry (Caddy's), else the socket's. */
function addressOf(c: Context<Env>): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
  return forwarded || ((c.env as { incoming?: IncomingMessage } | undefined)?.incoming?.socket.remoteAddress ?? 'unknown');
}

/** A name from a request, fit for one console line. */
const shown = (name: string) => JSON.stringify(name.slice(0, 64));

/** Registers the CSRF check, the login and invites, the session check and the session's own routes on `app`, in that order. */
export function authRoutes(app: Hono<Env>, web: WebIntegration, { users, sessions, limit }: AuthDeps): void {
  const origin = new URL(web.publicUrl).origin;
  // CSRF, with SameSite=Lax: a state-changing request must come from the dashboard, and be JSON (a cross-site form
  // can't send that without a CORS preflight, which is never answered).
  app.use(async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    const app = bearerOf(c) !== undefined || (c.req.method === 'POST' && c.req.path === APP_LOGIN);
    if (!app && c.req.header('origin') !== origin) return c.text('Wrong origin', 403);
    const type = c.req.header('content-type')?.split(';')[0]!.trim().toLowerCase();
    // The one exception: an upload's chunk is raw bytes (a cross-site form can't send that type either).
    const chunk = c.req.method === 'PUT' && CHUNK.test(c.req.path);
    if (type !== (chunk ? 'application/octet-stream' : 'application/json')) return c.text(chunk ? 'Send the chunk as application/octet-stream' : 'Send JSON', 415);
    await next();
  });

  /** A new session of `user`'s: its id, stored as its hash. */
  const mintSession = (user: UserRow) => {
    const id = randomBytes(32).toString('base64url');
    sessions.addSession(hashToken(id), user.id, Date.now() + web.sessionDays * DAY_S * 1000);
    return id;
  };
  const startSession = (c: Context<Env>, user: UserRow) => setCookie(c, 'session', mintSession(user), { ...COOKIE, maxAge: web.sessionDays * DAY_S });
  /** Clears the cookie, on a cookie session only: an App request carries none. */
  const endCookie = (c: Context<Env>) => void (bearerOf(c) === undefined && deleteCookie(c, 'session', COOKIE));
  let verifying = 0;
  /**
   * Runs a password check of `name` from the request's address within the limits: a 429 while the pair or the address
   * is locked, or while `MAX_VERIFYING` checks run. The try counts as a failure before the check, so tries sent at
   * once can't all pass the lock; the caller forgives it on a success (`limit.clear`).
   */
  async function limited<T>(c: Context<Env>, name: string, check: () => Promise<T>): Promise<T | Response> {
    const address = addressOf(c);
    const wait = limit.locked(name, address);
    if (wait) return c.text(`Too many tries: wait ${Math.ceil(wait / 60)} min and try again`, 429, { 'retry-after': String(wait) });
    if (verifying >= MAX_VERIFYING) return c.text('The hub is busy: try again in a moment', 429, { 'retry-after': '1' });
    limit.fail(name, address);
    verifying++;
    try {
      return await check();
    } finally {
      verifying--;
    }
  }

  /** A login's check within the limits, the dashboard's and the App's alike: its user, or the answer refusing it. */
  async function login(c: Context<Env>): Promise<UserRow | Response> {
    const { username, password } = await jsonBody(c.req);
    const name = typeof username === 'string' ? username : '';
    const user = await limited(c, name, () => users.login(username, password));
    if (user instanceof Response) return user;
    if (!user) {
      console.log(`[web] a failed login as ${shown(name)} from ${addressOf(c)}`);
      return c.text(WRONG, 401);
    }
    limit.clear(name, addressOf(c));
    return user;
  }

  app.post('/login', async (c) => {
    const user = await login(c);
    if (user instanceof Response) return user;
    startSession(c, user);
    console.log(`[web] ${user.username} (${user.id}) logged in`);
    return c.body(null, 204);
  });
  app.post('/app/session', async (c) => {
    const user = await login(c);
    if (user instanceof Response) return user;
    console.log(`[web] ${user.username} (${user.id}) logged in to the App`);
    return c.json({ token: mintSession(user) } satisfies AppSession);
  });
  app.get('/invites/:token', (c) => {
    const username = users.invitee(c.req.param('token'));
    return username ? c.json({ username } satisfies InviteInfo) : c.text('That invite is no longer valid', 404);
  });
  app.post('/invites/:token', async (c) => {
    try {
      const user = await users.acceptInvite(c.req.param('token'), (await jsonBody(c.req)).password);
      startSession(c, user); // after: accepting ends every earlier session of theirs
      console.log(`[web] ${user.username} (${user.id}) set a password from an invite and logged in`);
      return c.body(null, 204);
    } catch (err) {
      if (err instanceof UsersRefused) return c.text(err.message, err.status);
      throw err;
    }
  });

  app.use(async (c, next) => {
    const id = bearerOf(c) ?? getCookie(c, 'session'); // with the header, never the cookie
    const session = id ? hashToken(id) : undefined;
    const found = session ? sessionUser({ users, sessions }, session) : undefined;
    if (!session || !found) return c.text('Not logged in', 401);
    const { user, grants } = found;
    c.set('user', { id: user.id, username: user.username, owner: isOwner(grants), permissions: permissionsOf(grants), discordId: user.discordId, grants });
    c.set('session', session);
    c.set('bearer', bearerOf(c) !== undefined);
    await next();
  });
  app.get('/me', (c) => {
    const { id, username, owner, permissions } = c.get('user');
    return c.json({ id, username, owner, permissions } satisfies Me);
  });
  app.put('/me/password', async (c) => {
    const user = c.get('user');
    const { current, password } = await jsonBody(c.req);
    const outcome = await limited(c, user.username, async () => {
      try {
        await users.changePassword(user.id, current, password, c.get('session'));
      } catch (err) {
        if (err instanceof UsersRefused) return err;
        throw err;
      }
    });
    if (outcome instanceof Response) return outcome;
    if (outcome?.status !== 403) limit.clear(user.username, addressOf(c)); // the current password was right
    return outcome ? c.text(outcome.message, outcome.status) : c.body(null, 204);
  });
  app.post('/me/logout-all', (c) => {
    users.endSessions(c.get('user').id, usersActor(c.get('user')));
    endCookie(c);
    return c.body(null, 204);
  });
  app.post('/logout', (c) => {
    sessions.deleteSession(c.get('session'));
    endCookie(c);
    return c.body(null, 204);
  });
}
