// `startPush` (`src/push/push.ts`) on a fake hub, devices and sender: each push to every live device, a gone device
// dropped, nothing for events `pushOf` leaves out, an Agent's lost and back held to one per 10 minutes, and stop.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { startPush } from '../../src/push/push.ts';
import type { Push } from '../../src/push/select.ts';
import type { ServerHub } from '../../src/servers/servers.ts';

function world(gone = new Set<string>()) {
  const hub = new EventEmitter() as unknown as Pick<ServerHub, 'on' | 'off'> & EventEmitter;
  const sent: [string, Push][] = [];
  const dropped: string[] = [];
  const devices = { live: () => [{ session: 's1', token: 'a' }, { session: 's2', token: 'b' }], drop: (t: string) => void dropped.push(t) };
  const fcm = { send: async (token: string, push: Push) => (sent.push([token, push]), gone.has(token) ? ('gone' as const) : ('sent' as const)) };
  const stop = startPush(hub, devices, fcm);
  return { hub, sent, dropped, stop };
}
const settle = () => new Promise((r) => setImmediate(r));

test('a push goes to every live device; a gone one is dropped; an event pushOf leaves out sends nothing', async () => {
  const w = world(new Set(['b']));
  w.hub.emit('event', { serverId: 'gtnh', type: 'started' });
  w.hub.emit('event', { serverId: 'gtnh', type: 'crashed' });
  await settle();
  assert.deepEqual(w.sent.map(([token, p]) => [token, p.title]), [['a', 'gtnh crashed'], ['b', 'gtnh crashed']]);
  assert.deepEqual(w.dropped, ['b']);
  w.hub.emit('target', { target: 'check', id: 'site', type: 'notice', severity: 'problem', kind: 'checkDown', url: 'https://orrery.run', error: 'x' });
  await settle();
  assert.equal(w.sent.length, 4);
  w.stop();
  w.hub.emit('event', { serverId: 'gtnh', type: 'crashed' });
  await settle();
  assert.equal(w.sent.length, 4);
});

test("an Agent's lost and back are held to one per 10 minutes, as on Discord", async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 });
  const w = world();
  t.after(w.stop);
  const notice = (kind: 'agentLost' | 'agentBack') => w.hub.emit('target', { target: 'host', id: 'friend', type: 'notice', severity: kind === 'agentLost' ? 'warning' : 'good', kind, name: 'friend' });
  const titles = () => w.sent.filter(([token]) => token === 'a').map(([, p]) => p.title);
  notice('agentLost');
  notice('agentBack');
  notice('agentLost'); // held: lost was pushed under 10 minutes ago
  await settle();
  assert.deepEqual(titles(), ['friend: agent lost', 'friend: agent back']);
  t.mock.timers.tick(10 * 60_000 - 1);
  await settle();
  assert.equal(titles().length, 2);
  t.mock.timers.tick(1); // still its latest word: pushed now
  await settle();
  assert.deepEqual(titles(), ['friend: agent lost', 'friend: agent back', 'friend: agent lost']);
});
