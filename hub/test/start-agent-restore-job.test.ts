// A restore from the dashboard around a stop and a start, on a server an Agent runs: a save's header
// (`GET …/saves/:name/info`, with the Agent's release floor), the job's checks before anything stops, its requests in
// order (saveInfo, the stop, the restore with `dropMods`, the start), its `restoreStep` notices, and the Agent's
// `restoreResult` ending the gate (a rollback announced and audited once).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuditLog, RestoreStarted, SaveInfo } from '../src/api.ts';
import { RESTORE_FLOOR } from '../src/backups/restore.ts';
import { until } from './fake-mod.ts';
import { ACTOR, loginAs } from './web/web-hub.ts';
import { agentServicesHub, asked, eventually, GB, post, unstamped } from './start-hub.ts';

const SAVE = 'orrery-20261031T060000Z.zip';
const saves = { type: 'saves', saves: [{ name: SAVE, size: 200, mtime: Date.now() - 60_000, kind: 'named', current: false }], free: 50 * GB };
const state = (active: string, since: number) => ({ type: 'serviceState', unit: 'factorio.service', active, sub: active === 'active' ? 'running' : 'dead', since, result: 'success' });
const INFO: SaveInfo = { version: '2.1.24', mods: [{ name: 'base', version: '2.1.24' }, { name: 'foo', version: '1.0.0' }], missing: ['foo'], refusal: null };

async function hub(t: Parameters<typeof agentServicesHub>[0], version = 'agent-v1.6.0', players: string[] = []) {
  const h = await agentServicesHub(t, players, version);
  h.agent.send(saves);
  h.agent.send(state('active', 1));
  await eventually(async () => (await h.get<{ service?: { state: string } }>('/api/servers/space')).service?.state === 'active');
  const steps = () =>
    h.live.since().flatMap(([, e]) => ('serverId' in e && e.type === 'notice' && (e.kind === 'restoreStep' || e.kind === 'restoreRolledBack' || e.kind === 'restoreFailed') ? [unstamped(e)] : []));
  const restoreAudit = async () =>
    (await h.get<AuditLog>('/api/audit')).entries.filter((e) => e.action === 'restore').map(({ ts: _, id: __, ...e }) => e).reverse();
  return { ...h, steps, restoreAudit };
}

test("a save's header comes from its Agent; an Agent before the floor, an unknown save or server are refused", async (t) => {
  const old = await hub(t, 'agent-v1.5.2');
  const info = (name: string, server = 'space') => old.app.request(`/api/servers/${server}/saves/${encodeURIComponent(name)}/info`, { headers: { cookie: old.cookie } });
  const tooOld = await info(SAVE);
  assert.equal(tooOld.status, 409);
  assert.match(await tooOld.text(), new RegExp(`runs agent-v1\\.5\\.2, which can't read a save's mods\\. Deploy ${RESTORE_FLOOR}`));
  assert.equal((await info('other.zip')).status, 404);
  assert.equal((await info(SAVE, 'gtnh')).status, 404);

  const h = await hub(t);
  const pending = h.app.request(`/api/servers/space/saves/${encodeURIComponent(SAVE)}/info`, { headers: { cookie: h.cookie } });
  assert.deepEqual(asked(await h.answer(INFO)), { type: 'saveInfo', name: SAVE });
  const res = await pending;
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), INFO);
});

test('a job needs services.control on the server beyond servers.restore: it stops and starts the service', async (t) => {
  const h = await hub(t);
  const made = await post(h.app, h.cookie, '/api/roles', { name: 'Restorer', permissions: ['servers.restore'] });
  assert.ok(made.ok, await made.clone().text());
  const { id: roleId } = (await made.json()) as { id: string };
  const { cookie } = await loginAs(h.web, { username: 'rhea', grants: [{ roleId }] });
  for (const body of [{ name: SAVE, stop: true }, { name: SAVE, start: true }]) {
    const res = await post(h.app, cookie, '/api/servers/space/restore', body);
    assert.equal(res.status, 403);
    assert.equal(await res.text(), 'Needs services.control on space');
  }
  assert.deepEqual(h.agentGot, []); // nothing asked of the Agent
});

test('a job checks the header before anything stops: missing mods not listed in dropMods are refused, nothing sent but saveInfo', async (t) => {
  const h = await hub(t);
  const pending = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: true, start: true });
  assert.deepEqual(asked(await h.answer(INFO)), { type: 'saveInfo', name: SAVE });
  const res = await pending;
  assert.equal(res.status, 409);
  assert.equal(await res.text(), 'It needs mods this server lacks: foo. Restore it dropping exactly those.');
  assert.equal((await post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: 'yes' })).status, 400);
  assert.equal((await post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, start: true, dropMods: [3] })).status, 400);
  assert.deepEqual((h.agentGot as { type: string }[]).map((m) => m.type), ['saveInfo']);
  assert.deepEqual(await h.restoreAudit(), [
    { actor: ACTOR, action: 'restore', target: 'space', details: `${SAVE}: refused: It needs mods this server lacks: foo. Restore it dropping exactly those.` },
  ]);
});

test('a job stops the server, restores dropping the mods, starts it, and the Agent ends the gate; a rollback is announced once', async (t) => {
  const h = await hub(t);
  const pending = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: true, start: true, dropMods: ['foo'] });
  await h.answer(INFO);
  const res = await pending;
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { steps: ['stop', 'restore', 'start', 'gate'] } satisfies RestoreStarted);
  assert.deepEqual(asked(await h.answer()), { type: 'serviceAct', action: 'stop' });
  h.agent.send(state('inactive', 2));
  assert.deepEqual(asked(await h.answer()), { type: 'restore', name: SAVE, dropMods: ['foo'] });
  assert.deepEqual(asked(await h.answer()), { type: 'serviceAct', action: 'start' });
  const step = (s: string, st: string, detail: string) => ({ serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: SAVE, step: s, state: st, detail });
  await until(() => h.steps().length === 7);
  assert.deepEqual(h.steps(), [
    step('stop', 'running', 'Stopping'),
    step('stop', 'done', 'Stopped'),
    step('restore', 'running', 'Restoring'),
    step('restore', 'done', `${SAVE} is copied as the newest save: the server loads it on its next start.`),
    step('start', 'running', 'Starting'),
    step('gate', 'running', 'Waiting for the server to load it'),
    step('start', 'done', 'Started'),
  ]);

  const copy = `restored-20261101T000000Z-${SAVE}`;
  const result = { type: 'restoreResult', name: copy, outcome: 'rolled back', detail: 'Error ModManager.cpp:1: boom' };
  h.agent.send(result);
  h.agent.send(result); // a repeat, as after a reconnect: taken once
  await until(() => h.steps().length === 9);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(h.steps().slice(7), [
    { ...step('gate', 'failed', result.detail), save: copy },
    { serverId: 'space', type: 'notice', severity: 'problem', kind: 'restoreRolledBack', name: 'Space Age', save: copy, detail: result.detail },
  ]);
  assert.deepEqual(await h.restoreAudit(), [
    { actor: ACTOR, action: 'restore', target: 'space', details: `${SAVE}: started (stop, start, dropping foo)` },
    { actor: ACTOR, action: 'restore', target: 'space', details: `${SAVE}: done` },
    { actor: 'hub:restore', action: 'restore', target: 'space', details: `${copy}: rolled back: ${result.detail}` },
  ]);
  // Its hold went back at the start: another restore isn't refused as running.
  const again = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, start: true, dropMods: ['foo'] });
  assert.equal((await again).status, 202);
});

test("a restore that fails after the job stopped the server starts it again; an older Agent's job has no gate", async (t) => {
  const h = await hub(t, 'agent-v1.5.2');
  const pending = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: true, start: true });
  const res = await pending; // an older Agent reads no header: nothing is asked before the stop
  assert.deepEqual(await res.json(), { steps: ['stop', 'restore', 'start'] });
  assert.deepEqual(asked(await h.answer()), { type: 'serviceAct', action: 'stop' });
  h.agent.send(state('inactive', 2));
  const req = (await h.agent.next()) as { id: string; type: string };
  assert.equal(req.type, 'restore');
  h.agent.send({ type: 'reply', id: req.id, ok: false, error: 'the copy failed' });
  assert.deepEqual(asked(await h.answer()), { type: 'serviceAct', action: 'start' });
  await until(() => h.steps().some((s) => (s as { state: string }).state === 'failed'));
  assert.deepEqual(h.steps().at(-1), { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: SAVE, step: 'restore', state: 'failed', detail: 'the copy failed' });
  await eventually(async () => (await h.restoreAudit()).length === 2);
  assert.deepEqual((await h.restoreAudit())[1], { actor: ACTOR, action: 'restore', target: 'space', details: `${SAVE}: failed at restore: the copy failed` });
  h.agent.send(state('active', 3)); // the start it was asked for
  await eventually(async () => (await h.get<{ service?: { state: string } }>('/api/servers/space')).service?.state === 'active');
});

test('with players on, the stop counts down; a cancelled countdown fails the stop, restores nothing and gives the hold back', async (t) => {
  const h = await hub(t, 'agent-v1.6.0', ['alice']);
  const pending = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: true, start: true, dropMods: ['foo'] });
  await h.answer(INFO);
  assert.equal((await pending).status, 202);
  await until(() => h.steps().some((s) => (s as { detail: string }).detail === '1 player online: stopping after the countdown'));
  assert.equal((await post(h.app, h.cookie, '/api/servers/space/restart/cancel', {})).status, 204);
  await until(() => h.steps().some((s) => (s as { state: string }).state === 'failed'));
  assert.deepEqual(h.steps().at(-1), {
    serverId: 'space',
    type: 'notice',
    severity: 'info',
    kind: 'restoreStep',
    save: SAVE,
    step: 'stop',
    state: 'failed',
    detail: 'The countdown was cancelled: nothing was restored.',
  });
  assert.deepEqual((h.agentGot as { type: string }[]).map((m) => m.type), ['saveInfo']); // no stop, no restore
  assert.equal((await h.restoreAudit()).at(-1)?.details, `${SAVE}: cancelled with the countdown`);
  // The hold went back: the next job passes its checks (and asks for the header again).
  const again = post(h.app, h.cookie, '/api/servers/space/restore', { name: SAVE, stop: true, start: true, dropMods: ['foo'] });
  await h.answer(INFO);
  assert.equal((await again).status, 202);
  assert.equal((await post(h.app, h.cookie, '/api/servers/space/restart/cancel', {})).status, 204);
});

test("a copy the Agent couldn't set aside is announced as failed, not rolled back", async (t) => {
  const h = await hub(t);
  const copy = `restored-20261101T000000Z-${SAVE}`;
  h.agent.send({ type: 'restoreResult', name: copy, outcome: 'failed', detail: 'boom; it could not be set aside' });
  await until(() => h.steps().length === 2);
  assert.deepEqual(h.steps(), [
    { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: copy, step: 'gate', state: 'failed', detail: 'boom; it could not be set aside' },
    { serverId: 'space', type: 'notice', severity: 'problem', kind: 'restoreFailed', name: 'Space Age', save: copy, detail: 'boom; it could not be set aside' },
  ]);
});
