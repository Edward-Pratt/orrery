// The App's login and bearer sessions (`src/web/auth.ts`) on a whole hub through `app.request`: `POST /api/app/session`
// answers a token and no cookie, with `/api/login`'s failures and limits; `Authorization: Bearer` logs a request in,
// the header deciding over a cookie, skipping the Origin check but not JSON; logging out by the header.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppSession, Me } from '../../src/api.ts';
import { OWNER_GRANTS } from '../../src/users/permissions.ts';
import { dashboard, loginAs, PASSWORD, webHub, type Web } from './web-hub.ts';

const OWNER = { label: 'cli:test', userId: null, grants: OWNER_GRANTS };
const JSON_ONLY = { 'content-type': 'application/json' };

/** The App's login from `address`: JSON, no Origin, as the App sends it. */
const appLogin = (web: Web, username: unknown, password: unknown, address = '10.0.0.1', headers: Record<string, string> = JSON_ONLY) =>
  web.app.request('/api/app/session', { method: 'POST', headers: { ...headers, 'x-forwarded-for': address }, body: JSON.stringify({ username, password }) });
const tokenOf = async (web: Web, username = 'alex') => {
  const res = await appLogin(web, username, PASSWORD);
  assert.equal(res.status, 200, await res.clone().text());
  return ((await res.json()) as AppSession).token;
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const me = (web: Web, headers: Record<string, string>) => web.app.request('/api/me', { headers });

test("the App logs in with a user's password: a token and no cookie, and the token is that user's session", async (t) => {
  const web = await webHub(t);
  const { id } = await loginAs(web);
  const res = await appLogin(web, 'ALEX', PASSWORD);
  assert.equal(res.status, 200);
  assert.deepEqual(res.headers.getSetCookie(), []);
  const { token } = (await res.json()) as AppSession;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const answer = await me(web, bearer(token));
  assert.equal(answer.status, 200);
  assert.equal(((await answer.json()) as Me).id, id);
});

test("the App's login fails as /api/login does: the one 401, no token, and its failures count with /api/login's", async (t) => {
  const web = await webHub(t);
  await loginAs(web);
  const dan = await loginAs(web, { username: 'dan', grants: [] });
  web.users.disable(dan.id, OWNER);
  for (const [i, [username, password]] of ([['nobody', PASSWORD], ['alex', 'wrong'], ['dan', PASSWORD], [7, PASSWORD]] as const).entries()) {
    const res = await appLogin(web, username, password, `10.0.1.${i}`);
    assert.equal(res.status, 401);
    assert.equal(await res.text(), 'Wrong username or password');
  }
  for (let i = 0; i < 4; i++) assert.equal((await appLogin(web, 'alex', 'wrong')).status, 401);
  const dashboardTry = await web.app.request('/api/login', {
    method: 'POST',
    headers: { ...dashboard(), 'x-forwarded-for': '10.0.0.1' },
    body: JSON.stringify({ username: 'alex', password: 'wrong' }),
  });
  assert.equal(dashboardTry.status, 401); // the fifth failure from that address, by either route
  const locked = await appLogin(web, 'alex', PASSWORD);
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
});

test("the App's login needs JSON but no Origin and no session", async (t) => {
  const web = await webHub(t);
  await loginAs(web);
  assert.equal((await appLogin(web, 'alex', PASSWORD, '10.0.0.1', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await appLogin(web, 'alex', PASSWORD, '10.0.0.1', dashboard())).status, 200); // an Origin is fine too
});

test('with the header, the header decides: a bad or malformed token is 401 even beside a valid cookie', async (t) => {
  const web = await webHub(t);
  const { cookie } = await loginAs(web);
  const sam = await loginAs(web, { username: 'sam', grants: [] });
  const token = await tokenOf(web, 'sam');
  assert.equal(((await (await me(web, { ...bearer(token), cookie })).json()) as Me).id, sam.id);
  assert.equal((await me(web, { authorization: `bearer ${token}` })).status, 200); // the scheme's case doesn't matter
  for (const authorization of ['Bearer nope', 'Bearer ', `Basic ${token}`, `Bearer ${token} extra`]) {
    assert.equal((await me(web, { authorization, cookie })).status, 401, authorization);
  }
  assert.equal((await me(web, { cookie })).status, 200);
});

test('a bearer write skips the Origin check but still needs JSON; a cookie write without Origin is still 403', async (t) => {
  const web = await webHub(t);
  const { cookie } = await loginAs(web);
  const token = await tokenOf(web);
  const logout = (headers: Record<string, string>) => web.app.request('/api/logout', { method: 'POST', headers, body: '{}' });
  assert.equal((await logout({ cookie, ...JSON_ONLY })).status, 403);
  assert.equal((await logout({ ...bearer(token), 'content-type': 'text/plain' })).status, 415);
  assert.equal((await logout({ ...bearer('not-a-session'), ...JSON_ONLY })).status, 401);
  assert.equal((await logout({ authorization: 'Basic eDp5', cookie, ...JSON_ONLY })).status, 401); // never the cookie
  assert.equal((await me(web, { cookie })).status, 200);
  const out = await logout({ ...bearer(token), ...JSON_ONLY });
  assert.equal(out.status, 204);
  assert.deepEqual(out.headers.getSetCookie(), []); // a bearer session has no cookie to clear
  assert.equal((await me(web, bearer(token))).status, 401);
  assert.equal((await me(web, { cookie })).status, 200); // only that session ended
});

test("an App session ends as any other: a disabled user, and Log out everywhere from either side", async (t) => {
  const web = await webHub(t);
  const { cookie } = await loginAs(web);
  const token = await tokenOf(web);
  const all = await web.app.request('/api/me/logout-all', { method: 'POST', headers: { ...bearer(token), ...JSON_ONLY }, body: '{}' });
  assert.equal(all.status, 204);
  assert.deepEqual(all.headers.getSetCookie(), []);
  assert.equal((await me(web, { cookie })).status, 401);
  assert.equal((await me(web, bearer(token))).status, 401);
  const dan = await loginAs(web, { username: 'dan', grants: [] });
  const danToken = await tokenOf(web, 'dan');
  web.users.disable(dan.id, OWNER);
  assert.equal((await me(web, bearer(danToken))).status, 401);
});
