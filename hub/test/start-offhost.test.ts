// The hub host's Off-host copies through `startHub`: with `integrations.host.offhostCopy`, a failed copy at start is a
// notice on the live feed, and a server whose Backups are a folder here has the copy's state in its detail's
// `backups`; without it, nothing is read.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { ServerDetail, TargetEvent } from '../src/api.ts';
import type { HostIntegration } from '../src/config.ts';
import { startHub } from '../src/start.ts';
import { until } from './fake-mod.ts';
import { GB, unstamped } from './start-hub.ts';
import { config, loginCookie, WEB } from './web/web-hub.ts';

async function copyHub(t: TestContext, offhostCopy?: HostIntegration['offhostCopy']) {
  const dir = mkdtempSync(join(tmpdir(), 'offhost-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = { id: 'oracle', mounts: ['/'], memoryMaxPercent: 90, memoryMinutes: 2, diskMinFreeGB: 10, ...(offhostCopy ? { offhostCopy } : {}) };
  const cfg = config(t, { web: WEB, host });
  delete cfg.healthcheckUrl;
  cfg.servers[0]!.backupDir = dir;
  const handle = await startHub(cfg, {
    startFrontend: () => assert.fail('Discord is off'),
    get: () => assert.fail('nothing to request'),
    host: { cpu: () => ({ idle: 0, total: 0 }), load: () => [0, 0, 0], memory: async () => ({ total: GB, available: GB }), disk: async () => null },
  });
  t.after(() => handle.close());
  const events: TargetEvent[] = [];
  handle.live.on('event', (_, fed) => {
    const e = unstamped(fed);
    if ('target' in e) events.push(e);
  });
  const detail = async () => {
    const res = await handle.web!.app.request('/api/servers/gtnh', { headers: { cookie: await loginCookie(handle.web!) } });
    return ((await res.json()) as ServerDetail).backups;
  };
  return { events, detail };
}

test('a failed copy at start is told, and the server detail carries its state', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'offhost-status-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const status = join(dir, 'offhost-copy.json');
  const log = ['repository opened', 'Fatal: unable to open repository at <repository>'];
  writeFileSync(status, JSON.stringify({ outcome: 'failed', started: 1, finished: Date.now(), snapshot: null, added: null, total: null, log }));
  const { events, detail } = await copyHub(t, { status, maxAgeHours: 26 });
  await until(() => events.some((e) => e.type === 'notice' && e.kind === 'offhostCopyFailed'));
  assert.deepEqual(
    events.find((e) => e.type === 'notice'),
    { target: 'host', id: 'oracle', type: 'notice', severity: 'problem', kind: 'offhostCopyFailed', error: log[1] },
  );
  const backups = await detail();
  assert.ok(backups.configured);
  assert.equal(backups.offhost?.state, 'failed');
  assert.equal(backups.offhost?.error, log[1]);
});

test('without offhostCopy, no copy is read and the detail has none', async (t) => {
  const { events, detail } = await copyHub(t);
  const backups = await detail();
  assert.ok(backups.configured);
  assert.equal(backups.offhost, undefined);
  assert.equal(events.filter((e) => e.type === 'notice' && e.kind.startsWith('offhost')).length, 0);
});
