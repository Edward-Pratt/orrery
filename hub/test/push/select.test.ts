// `pushOf` (`src/push/select.ts`): which live events reach the phones (by severity; lifecycle crashed, hung, lost and
// recovered; never `saveUpload` or `backupFinished`), a problem and its recovery sharing a tag, and no error, detail,
// reason or log text in what goes through Google.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pushOf } from '../../src/push/select.ts';
import type { HubEvent, LiveEvent, TargetEvent } from '../../src/servers/servers.ts';

const SECRET = 'SECRET-from-a-log';
const server = (e: Record<string, unknown>) => ({ serverId: 'gtnh', type: 'notice', ...e }) as unknown as HubEvent;
const target = (target: string, id: string, e: Record<string, unknown>) => ({ target, id, type: 'notice', ...e }) as unknown as TargetEvent;

const PROBLEMS: LiveEvent[] = [
  { serverId: 'gtnh', type: 'crashed' },
  { serverId: 'gtnh', type: 'hung' },
  { serverId: 'gtnh', type: 'lost' },
  server({ severity: 'problem', kind: 'restartFailed', error: SECRET }),
  server({ severity: 'problem', kind: 'backupFailed', detail: SECRET }),
  server({ severity: 'problem', kind: 'settingsRolledBack', name: 'GTNH' }),
  server({ severity: 'problem', kind: 'packUpdateFinished', outcome: 'rolled back', from: '2.7.0', to: '2.8.0', ms: 1, backup: SECRET }),
  server({ severity: 'warning', kind: 'lag', tps: 12.34, label: '1m', worst: null }),
  server({ severity: 'warning', kind: 'backupOverdue', hours: 7.6, newest: SECRET }),
  server({ severity: 'warning', kind: 'backupsMissing' }),
  server({ severity: 'warning', kind: 'lowDisk', free: 5 * 1024 ** 3, minFreeGB: 10 }),
  server({ severity: 'warning', kind: 'verificationOff', name: 'GTNH', by: null }),
  target('check', 'site', { severity: 'problem', kind: 'checkDown', url: 'https://orrery.run', error: SECRET }),
  target('service', 'gtnh', { severity: 'problem', kind: 'serviceFailed', unit: 'gtnh.service' }),
  target('deploy', 'production', { severity: 'problem', kind: 'deployFinished', part: 'hub', from: null, to: 'hub-v2.27.0', outcome: 'failed' }),
  target('host', 'hub', { severity: 'problem', kind: 'offhostCopyFailed', error: SECRET }),
  target('host', 'hub', { severity: 'problem', kind: 'offhostCopyLate', hours: null }),
  target('host', 'hub', { severity: 'warning', kind: 'memoryHigh', percent: 93, minutes: 5 }),
  target('host', 'hub', { severity: 'warning', kind: 'diskLow', mount: '/home\u0007', free: 1, minFreeGB: 10 }),
  target('host', 'friend', { severity: 'warning', kind: 'agentLost', name: 'friend' }),
  target('host', 'friend', { severity: 'warning', kind: 'eventsOff', name: 'friend', reason: SECRET }),
];
const RECOVERIES: LiveEvent[] = [
  { serverId: 'gtnh', type: 'recovered' },
  server({ severity: 'good', kind: 'lagRecovered', tps: 20, label: '1m' }),
  server({ severity: 'good', kind: 'verificationOn', name: 'GTNH', by: 'alex' }),
  server({ severity: 'good', kind: 'packUpdateFinished', outcome: 'ok', from: '2.7.0', to: '2.8.0', ms: 1 }),
  target('check', 'site', { severity: 'good', kind: 'checkUp', url: 'https://orrery.run', ms: 80 }),
  target('host', 'hub', { severity: 'good', kind: 'memoryOk', percent: 40 }),
  target('host', 'hub', { severity: 'good', kind: 'diskOk', mount: '/home\u0007', free: 50 }),
  target('host', 'friend', { severity: 'good', kind: 'agentBack', name: 'friend' }),
  target('host', 'friend', { severity: 'good', kind: 'eventsOn', name: 'friend' }),
  target('host', 'hub', { severity: 'good', kind: 'offhostCopyOk', snapshot: 'abc', added: 1 }),
  target('deploy', 'production', { severity: 'good', kind: 'deployFinished', part: 'web', from: null, to: 'web-v0.25.0', outcome: 'ok' }),
];
const NONE: LiveEvent[] = [
  { serverId: 'gtnh', type: 'stopped' },
  { serverId: 'gtnh', type: 'started' },
  { serverId: 'gtnh', type: 'tps', tps: 19 },
  server({ severity: 'good', kind: 'backupFinished', detail: SECRET }),
  server({ severity: 'problem', kind: 'saveUpload', state: 'failed', file: 'a.zip', sent: 0, size: 1, error: SECRET }),
  server({ severity: 'info', kind: 'restartScheduled', ms: 1, by: 'alex' }),
  server({ severity: 'info', kind: 'settings' }),
  target('host', 'friend', { severity: 'info', kind: 'nodeUpdate', name: 'friend', node: 'v24.1.0', newest: 'v24.2.0' }),
  target('deploy', 'production', { severity: 'info', kind: 'deployStarted', part: 'hub', from: null, to: 'hub-v2.27.0', by: 'alex' }),
  { target: 'service', id: 'gtnh', type: 'state', state: 'failed', sub: 'failed' },
];

test('problems and warnings are Problems, good is a Recovery; info, stream-only and routine events are never pushed', () => {
  for (const e of PROBLEMS) assert.equal(pushOf(e)?.kind, 'problem', JSON.stringify(e));
  for (const e of RECOVERIES) assert.equal(pushOf(e)?.kind, 'recovery', JSON.stringify(e));
  for (const e of NONE) assert.equal(pushOf(e), undefined, JSON.stringify(e));
});

test('a recovery shares its problem\'s tag, per server or target', () => {
  const tag = (e: LiveEvent) => pushOf(e)!.tag;
  assert.equal(tag(PROBLEMS[0]!), tag(RECOVERIES[0]!)); // crashed, recovered
  assert.equal(tag(server({ severity: 'warning', kind: 'lag', tps: 1, label: '1m', worst: null })), tag(RECOVERIES[1]!));
  assert.equal(tag(PROBLEMS[11]!), tag(RECOVERIES[2]!)); // verification
  assert.equal(tag(PROBLEMS[12]!), tag(RECOVERIES[4]!)); // check
  assert.equal(tag(PROBLEMS[17]!), tag(RECOVERIES[5]!)); // memory
  assert.equal(tag(PROBLEMS[18]!), tag(RECOVERIES[6]!)); // disk, per mount
  assert.equal(tag(PROBLEMS[19]!), tag(RECOVERIES[7]!)); // agent
  assert.equal(tag(PROBLEMS[20]!), tag(RECOVERIES[8]!)); // events
  assert.equal(tag(PROBLEMS[15]!), tag(RECOVERIES[9]!)); // off-host copy
  assert.equal(tag(PROBLEMS[16]!), tag(RECOVERIES[9]!));
  assert.notEqual(tag(PROBLEMS[0]!), tag({ serverId: 'astral', type: 'crashed' }));
  assert.notEqual(tag(PROBLEMS[18]!), tag(target('host', 'hub', { severity: 'warning', kind: 'diskLow', mount: '/', free: 1, minFreeGB: 10 })));
});

test('what goes through Google is fixed words, ids, names and numbers: no error, detail, reason or control character', () => {
  for (const e of [...PROBLEMS, ...RECOVERIES]) {
    const { title, body, tag } = pushOf(e)!;
    assert.ok(title && body, JSON.stringify(e));
    for (const text of [title, body, tag]) {
      assert.doesNotMatch(text, /SECRET/, JSON.stringify(e));
      assert.doesNotMatch(text, /\p{Cc}/u, JSON.stringify(e));
    }
  }
  assert.deepEqual(pushOf({ serverId: 'gtnh', type: 'crashed' }), { kind: 'problem', tag: 'server:gtnh:state', title: 'gtnh crashed', body: 'It stopped without a clean stop' });
  assert.equal(pushOf(PROBLEMS[7]!)!.body, 'TPS 12.3');
  assert.doesNotMatch(pushOf(PROBLEMS[12]!)!.body, /orrery\.run/); // a check's URL can hold a credential
  const long = pushOf(server({ severity: 'good', kind: 'packUpdateFinished', outcome: 'ok', from: `1\u0000${'9'.repeat(500)}`, to: '2', ms: 1 }))!;
  assert.ok(long.body.length <= 200 && !/\p{Cc}/u.test(long.body) && long.title.length <= 100);
});
