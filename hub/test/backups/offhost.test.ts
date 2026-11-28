// OffhostCopy: the copy job's status file read into ok, failed or late, and a notice on each change of state only.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OffhostCopy, offhostState, parseJobStatus } from '../../src/backups/offhost.ts';
import type { TargetEvent } from '../../src/servers/servers.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 10, 28, 12);
const job = (o: Record<string, unknown>) =>
  JSON.stringify({ outcome: 'ok', started: T0 - 60_000, finished: T0, snapshot: 'a1b2c3d4', added: 10, total: 99, lastOk: T0, failures: 0, log: [], ...o });
const failed = (failures: number, lastOk: number | null = T0 - HOUR) =>
  job({ outcome: 'failed', snapshot: null, added: null, lastOk, failures, log: ['opened', 'Fatal: gone'] });

test('parseJobStatus checks every field and keeps only what is the job s', () => {
  assert.deepEqual(parseJobStatus(job({})), { outcome: 'ok', finished: T0, lastOk: T0, failures: 0, snapshot: 'a1b2c3d4', added: 10, log: [] });
  // A file from before lastOk and failures: a failure is told at once, a good copy is its own lastOk.
  const old = (o: string) => JSON.stringify({ outcome: o, started: 1, finished: T0, snapshot: null, added: null, total: null, log: [] });
  assert.deepEqual([parseJobStatus(old('failed'))].map((j) => typeof j === 'object' && [j.lastOk, j.failures]), [[null, 3]]);
  assert.deepEqual([parseJobStatus(old('ok'))].map((j) => typeof j === 'object' && [j.lastOk, j.failures]), [[T0, 0]]);
  assert.equal(parseJobStatus('{'), 'not JSON');
  assert.equal(parseJobStatus('[]'), 'not an object');
  assert.equal(parseJobStatus(job({ outcome: 'great' })), 'no outcome');
  assert.equal(parseJobStatus(job({ finished: 'now' })), 'no finish time');
  const odd = parseJobStatus(job({ snapshot: '../x', added: -1, log: ['a', 3, 'x'.repeat(400)] }));
  assert.ok(typeof odd === 'object');
  assert.equal(odd.snapshot, null);
  assert.equal(odd.added, null);
  assert.deepEqual(odd.log.map((l) => l.length), [1, 300]);
});

test('offhostState: ok, partial as ok, a blip as ok, failed from the third, late by age or with no file', () => {
  const ok = parseJobStatus(job({}));
  assert.equal(offhostState(ok, 26, T0 + HOUR).state, 'ok');
  assert.equal(offhostState(ok, 26, T0 + 27 * HOUR).state, 'late');
  const partial = offhostState(parseJobStatus(job({ outcome: 'partial', log: ['/x: denied', 'Warning'] })), 26, T0);
  assert.deepEqual([partial.state, partial.error], ['ok', '/x: denied']);
  const blip = offhostState(parseJobStatus(failed(2)), 26, T0);
  assert.deepEqual([blip.state, blip.error, blip.lastOk], ['ok', 'Fatal: gone', T0 - HOUR]);
  assert.equal(offhostState(parseJobStatus(failed(1, null)), 26, T0).state, 'late'); // failing before any good copy
  assert.equal(offhostState(parseJobStatus(failed(2, T0 - 27 * HOUR)), 26, T0).state, 'late');
  const told = offhostState(parseJobStatus(failed(3)), 26, T0);
  assert.deepEqual([told.state, told.error, told.failures], ['failed', 'Fatal: gone', 3]);
  assert.deepEqual(offhostState(null, 26, T0), { state: 'late', outcome: null, finished: null, lastOk: null, failures: 0, snapshot: null, added: null, error: null });
  assert.equal(offhostState('not JSON', 26, T0).error, 'status file unreadable: not JSON');
});

test('a problem is told at once, from the first read; ok only after a problem; nothing while the state holds', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'offhost-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const status = join(dir, 'offhost-copy.json');
  const told: TargetEvent[] = [];
  let now = T0;
  const copy = new OffhostCopy({ publishTarget: (e) => told.push(e) }, 'oracle', { status, maxAgeHours: 26 }, () => now);
  const kinds = () => told.map((e) => (e.type === 'notice' ? e.kind : e.type));

  assert.equal(copy.last(), null);
  await copy.read(); // no file yet
  assert.deepEqual(kinds(), ['offhostCopyLate']);
  assert.deepEqual(told[0], { target: 'host', id: 'oracle', type: 'notice', severity: 'problem', kind: 'offhostCopyLate', hours: null });
  await copy.read();
  assert.equal(told.length, 1);

  await writeFile(status, job({}));
  await copy.read();
  assert.deepEqual(told.at(-1), { target: 'host', id: 'oracle', type: 'notice', severity: 'good', kind: 'offhostCopyOk', snapshot: 'a1b2c3d4', added: 10 });
  assert.equal(copy.last()?.state, 'ok');

  for (const n of [1, 2]) {
    await writeFile(status, job({ outcome: 'failed', lastOk: T0, failures: n, log: ['Fatal: unable to open repository at <repository>'] }));
    await copy.read(); // the copy target asleep for an hour or two: shown, not told
  }
  assert.deepEqual(kinds(), ['offhostCopyLate', 'offhostCopyOk']);
  await writeFile(status, job({ outcome: 'failed', lastOk: T0, failures: 3, log: ['Fatal: unable to open repository at <repository>'] }));
  await copy.read();
  await copy.read();
  assert.deepEqual(kinds(), ['offhostCopyLate', 'offhostCopyOk', 'offhostCopyFailed']);
  assert.equal((told.at(-1) as { error: string }).error, 'Fatal: unable to open repository at <repository>');

  await writeFile(status, job({ finished: T0, lastOk: T0 }));
  now = T0 + 30 * HOUR;
  await copy.read();
  assert.deepEqual(told.at(-1), { target: 'host', id: 'oracle', type: 'notice', severity: 'problem', kind: 'offhostCopyLate', hours: 30 });

  await writeFile(status, 'x'.repeat(70_000));
  await copy.read();
  assert.equal(copy.last()?.error, 'status file unreadable: too big');
});

test('a copy that is fine at start says nothing', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'offhost-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const status = join(dir, 'offhost-copy.json');
  await writeFile(status, job({}));
  const told: TargetEvent[] = [];
  const copy = new OffhostCopy({ publishTarget: (e) => told.push(e) }, 'oracle', { status, maxAgeHours: 26 }, () => T0 + HOUR);
  await copy.read();
  assert.deepEqual(told, []);
  assert.equal(copy.last()?.snapshot, 'a1b2c3d4');
});
