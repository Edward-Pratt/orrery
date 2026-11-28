// Game updates leave no timer behind (#566): an update's end that arrives with the reply the hub awaited must not
// re-arm the quiet give-up of a job already ended, which no closing hub clears (a test file then never exits). Its own
// file, so the count of timers before it starts is this test's alone.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventually, PICK, ready } from '../fake-agent.ts';

test("an end that comes with the cancel's reply leaves no quiet timer behind: a closed hub holds no timer (#566)", async (t) => {
  const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
  const before = timers();
  const h = await ready(t, { players: ['Ann'] });
  await h.json(h.req('POST', '/api/servers/space/game/update', PICK), 202);
  const update = await h.answer();
  h.step(update.id, 'stop', 'waiting');
  await eventually(() => h.notices.some((n) => n.kind === 'restartScheduled'));
  assert.equal((await h.req('POST', '/api/servers/space/game/update/cancel')).status, 204);
  const cancel = (await h.agent.next()) as { id: string; type: string };
  assert.equal(cancel.type, 'updateCancel');
  // One write, so the hub reads both lines at once: the end lands before the cancel's await goes on.
  h.agent.socket.write(`${JSON.stringify({ type: 'reply', id: cancel.id, ok: true })}\n${JSON.stringify({ type: 'updateDone', id: update.id, outcome: 'cancelled', from: '2.1.24', to: '2.1.24' })}\n`);
  await eventually(async () => (await h.game()).history[0]?.outcome === 'cancelled');
  await h.close();
  await eventually(() => timers() <= before);
});
