// The App's phones: `POST`/`DELETE /api/app/devices` on a whole hub (bearer sessions only, the token and name
// checked, `push` in the answer), and a device's life: it ends with its session on every path (logout, a password
// change's other sessions, Log out everywhere, a disabled user, expiry), and `Devices.live` never holds one whose
// session is gone or whose user is disabled.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { AppDeviceAnswer, AppSession } from '../../src/api.ts';
import { startHub } from '../../src/start.ts';
import { Db } from '../../src/stats/db.ts';
import { OWNER_GRANTS } from '../../src/users/permissions.ts';
import { testAccount } from './fcm-key.ts';
import { config, dashboard, loginAs, PASSWORD, WEB, type Web } from '../web/web-hub.ts';

const OWNER = { label: 'cli:test', userId: null, grants: OWNER_GRANTS };
const JSON_ONLY = { 'content-type': 'application/json' };
const FCM = 'fcm:token_one-2';

async function hub(t: TestContext, push?: { projectId: string }, fcmAccount?: string) {
  const cfg = config(t, { web: { ...WEB, ...(push && { push }) } });
  const handle = await startHub(cfg, { startFrontend: () => assert.fail('Discord is off'), get: async () => ({ ok: true, status: 200 }), fcmAccount });
  t.after(() => handle.close());
  const db = new DatabaseSync(cfg.dbPath);
  t.after(() => db.close());
  const devices = () => (db.prepare('SELECT session_id AS session FROM app_devices').all() as { session: string }[]).length;
  return { web: handle.web!, devices };
}

const token = async (web: Web, username = 'alex') => {
  const res = await web.app.request('/api/app/session', { method: 'POST', headers: JSON_ONLY, body: JSON.stringify({ username, password: PASSWORD }) });
  return ((await res.json()) as AppSession).token;
};
const register = (web: Web, headers: Record<string, string>, body: object = { fcmToken: FCM, name: 'Pixel 9' }) =>
  web.app.request('/api/app/devices', { method: 'POST', headers: { ...JSON_ONLY, ...headers }, body: JSON.stringify(body) });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

test('only a bearer session registers a phone; the token and name are checked; DELETE takes it out', async (t) => {
  const { web, devices } = await hub(t);
  const { cookie } = await loginAs(web);
  assert.equal((await register(web, dashboard(cookie))).status, 403);
  const app = bearer(await token(web));
  for (const body of [{ name: 'Pixel' }, { fcmToken: 'has space', name: 'Pixel' }, { fcmToken: 'x'.repeat(4097), name: 'Pixel' }, { fcmToken: FCM, name: '\u0007' }, { fcmToken: FCM, name: 'n'.repeat(65) }]) {
    assert.equal((await register(web, app, body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal(devices(), 0);
  const res = await register(web, app);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { push: false } satisfies AppDeviceAnswer);
  assert.equal((await register(web, app)).status, 200); // again: still one row
  assert.equal(devices(), 1);
  const other = bearer(await token(web));
  assert.equal((await register(web, other)).status, 200); // the same phone under a new session moves
  assert.equal(devices(), 1);
  assert.equal((await web.app.request('/api/app/devices', { method: 'DELETE', headers: { ...JSON_ONLY, ...other } })).status, 204);
  assert.equal(devices(), 0);
});

test('push is on with the section and a key: the register answer says so', async (t) => {
  const { web } = await hub(t, { projectId: 'orrery-test' }, testAccount().base64);
  await loginAs(web);
  assert.deepEqual(await (await register(web, bearer(await token(web)))).json(), { push: true });
});

test('the section without a key, or a broken key, warns and push is off; the hub starts', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const key of [undefined, 'bm90IGpzb24=']) {
    const { web } = await hub(t, { projectId: 'orrery-test' }, key);
    await loginAs(web);
    assert.deepEqual(await (await register(web, bearer(await token(web)))).json(), { push: false });
  }
  const lines = warn.mock.calls.map((c) => String(c.arguments[0]));
  assert.ok(lines.some((l) => l.includes('FCM_SERVICE_ACCOUNT is not') && l.endsWith('push is off')), lines.join('\n'));
  assert.ok(lines.some((l) => l.includes('not base64 of a JSON key')), lines.join('\n'));
});

test("a device ends with its session: logout, a password change's other sessions, Log out everywhere, a disabled user", async (t) => {
  const { web, devices } = await hub(t);
  await loginAs(web);
  const post = (path: string, headers: Record<string, string>, body: object = {}) => web.app.request(path, { method: 'POST', headers: { ...JSON_ONLY, ...headers }, body: JSON.stringify(body) });

  let app = bearer(await token(web));
  await register(web, app);
  assert.equal((await post('/api/logout', app)).status, 204);
  assert.equal(devices(), 0);

  app = bearer(await token(web));
  await register(web, app);
  const { cookie } = await loginAs(web);
  const change = await web.app.request('/api/me/password', { method: 'PUT', headers: dashboard(cookie), body: JSON.stringify({ current: PASSWORD, password: PASSWORD }) });
  assert.equal(change.status, 204);
  assert.equal(devices(), 0);

  app = bearer(await token(web));
  await register(web, app);
  assert.equal((await post('/api/me/logout-all', app)).status, 204);
  assert.equal(devices(), 0);

  app = bearer(await token(web));
  await register(web, app);
  const dan = await loginAs(web, { username: 'dan', grants: [] });
  const danApp = bearer(await token(web, 'dan'));
  await register(web, danApp, { fcmToken: 'dans-phone', name: 'Dan' });
  web.users.disable(dan.id, OWNER);
  assert.equal(devices(), 1); // alex's stays
});

test('Devices.live holds only live sessions of enabled users; the nightly prune deletes an expired session\'s device', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'devices-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new Db(join(dir, 'hub.db'));
  t.after(() => db.close());
  const raw = new DatabaseSync(join(dir, 'hub.db'));
  t.after(() => raw.close());
  const now = Date.now();
  for (const [user, session, expires] of [['u1', 's1', now + 60_000], ['u2', 's2', now + 60_000], ['u3', 's3', now - 1]] as const) {
    db.users.addUser({ id: user, username: user, discordId: null, created: now });
    db.users.addSession(session, user, expires);
    db.devices.register(session, `token-${session}`, user, now);
  }
  db.users.setDisabled('u2', true);
  assert.deepEqual(db.devices.live(now), [{ session: 's1', token: 'token-s1' }]);
  const rows = () => (raw.prepare('SELECT session_id AS s FROM app_devices ORDER BY s').all() as { s: string }[]).map((r) => r.s);
  db.users.pruneSessions(now);
  assert.deepEqual(rows(), ['s1', 's2']); // s3's expired session took its device with it
  db.users.deleteUser('u2');
  assert.deepEqual(rows(), ['s1']);
  db.devices.drop('token-s1');
  assert.deepEqual(db.devices.live(now), []);
});
