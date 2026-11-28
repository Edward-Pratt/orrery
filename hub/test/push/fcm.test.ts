// `Fcm` (`src/push/fcm.ts`) on a fake `fetch`: the key's parse, the JWT's claims and signature (checked with the key's
// public half), the token trade and its reuse until a minute before it expires, the message, no redirect followed,
// and the answers: a 404 naming UNREGISTERED gone, another 404, 400 and the rest failed (logged without the token), 401 trading again.

import assert from 'node:assert/strict';
import { createVerify } from 'node:crypto';
import { test } from 'node:test';
import { Fcm, serviceAccount, TOKEN_URL, type FcmFetch } from '../../src/push/fcm.ts';
import type { Push } from '../../src/push/select.ts';
import { testAccount } from './fcm-key.ts';

const PUSH: Push = { kind: 'problem', tag: 'server:gtnh:state', title: 'gtnh crashed', body: 'It stopped without a clean stop' };
const SEND = 'https://fcm.googleapis.com/v1/projects/orrery-test/messages:send';
const DEVICE = 'device-token-secret';

type Call = { url: string; init: RequestInit };

/** A fake Google: the token endpoint answers `at-<n>`, the send endpoint `send(n)`'s status. */
function google(send: (n: number) => number = () => 200) {
  const calls: Call[] = [];
  let trades = 0;
  let sends = 0;
  const fetch: FcmFetch = async (url, init) => {
    calls.push({ url, init });
    if (url === TOKEN_URL) return Response.json({ access_token: `at-${++trades}`, expires_in: 3600, token_type: 'Bearer' });
    const status = send(++sends);
    const body = status === 404 ? { error: { code: 404, status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } } : {};
    return Response.json(body, { status });
  };
  return { calls, fetch, trades: () => trades };
}

test('serviceAccount reads the base64 JSON key, and refuses a broken one naming no value', () => {
  const { base64, email } = testAccount();
  assert.equal(serviceAccount(base64).email, email);
  assert.throws(() => serviceAccount('%%%'), /not base64 of a JSON key/);
  assert.throws(() => serviceAccount(Buffer.from('{"client_email":"a"}').toString('base64')), /no client_email or private_key/);
  assert.throws(() => serviceAccount(Buffer.from('{"client_email":"a","private_key":"nope"}').toString('base64')), /^Error: FCM_SERVICE_ACCOUNT: its private_key is not a key$/);
});

test('a send trades a signed JWT for an access token, then posts one data message with no redirect followed', async () => {
  const key = testAccount();
  const g = google();
  const now = 1_800_000_000_000;
  const fcm = new Fcm('orrery-test', serviceAccount(key.base64), { fetch: g.fetch, now: () => now });
  assert.equal(await fcm.send(DEVICE, PUSH), 'sent');
  const [trade, send] = g.calls;
  assert.equal(trade!.url, TOKEN_URL);
  assert.equal(trade!.init.redirect, 'manual');
  const form = new URLSearchParams(String(trade!.init.body));
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [head, claims, signature] = form.get('assertion')!.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(head!, 'base64url').toString()), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(claims!, 'base64url').toString()), {
    iss: key.email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now / 1000,
    exp: now / 1000 + 3600,
  });
  assert.ok(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(key.publicKey, Buffer.from(signature!, 'base64url')));
  assert.equal(send!.url, SEND);
  assert.equal(send!.init.redirect, 'manual');
  assert.equal((send!.init.headers as Record<string, string>).authorization, 'Bearer at-1');
  assert.deepEqual(JSON.parse(String(send!.init.body)), {
    message: { token: DEVICE, data: { kind: 'problem', tag: PUSH.tag, title: PUSH.title, body: PUSH.body }, android: { priority: 'HIGH' } },
  });
  await fcm.send(DEVICE, { ...PUSH, kind: 'recovery' });
  assert.equal(JSON.parse(String(g.calls[2]!.init.body)).message.android.priority, 'NORMAL');
});

test('the access token is kept until a minute before it expires, and traded once for sends at once', async () => {
  const g = google();
  let now = 1_800_000_000_000;
  const fcm = new Fcm('orrery-test', serviceAccount(testAccount().base64), { fetch: g.fetch, now: () => now });
  await Promise.all([fcm.send(DEVICE, PUSH), fcm.send(DEVICE, PUSH), fcm.send(DEVICE, PUSH)]);
  assert.equal(g.trades(), 1);
  now += (3600 - 61) * 1000;
  await fcm.send(DEVICE, PUSH);
  assert.equal(g.trades(), 1);
  now += 2000;
  await fcm.send(DEVICE, PUSH);
  assert.equal(g.trades(), 2);
});

test('404 is gone; 400, 500 and a failed request are failed, logged without the token; 401 trades again', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const statuses = [404, 400, 500, 401, 200];
  const g = google((n) => statuses[n - 1]!);
  const fcm = new Fcm('orrery-test', serviceAccount(testAccount().base64), { fetch: g.fetch });
  assert.deepEqual([await fcm.send(DEVICE, PUSH), await fcm.send(DEVICE, PUSH), await fcm.send(DEVICE, PUSH), await fcm.send(DEVICE, PUSH)], ['gone', 'failed', 'failed', 'failed']);
  assert.equal(g.trades(), 1);
  assert.equal(await fcm.send(DEVICE, PUSH), 'sent');
  assert.equal(g.trades(), 2); // after the 401
  const lost = new Fcm('orrery-wrong', serviceAccount(testAccount().base64), { fetch: async (url) => (url === TOKEN_URL ? Response.json({ access_token: 'at-x', expires_in: 3600 }) : Response.json({ error: { status: 'NOT_FOUND' } }, { status: 404 })) });
  assert.equal(await lost.send(DEVICE, PUSH), 'failed'); // a 404 that isn't UNREGISTERED (a wrong project) drops nothing
  const down = new Fcm('orrery-test', serviceAccount(testAccount().base64), { fetch: () => Promise.reject(new TypeError('fetch failed')) });
  assert.equal(await down.send(DEVICE, PUSH), 'failed');
  const logged = warn.mock.calls.map((c) => c.arguments.map(String).join(' ')).join('\n');
  assert.match(logged, /HTTP 400/);
  assert.match(logged, /fetch failed/);
  assert.doesNotMatch(logged, /device-token-secret|at-\d/);
});
