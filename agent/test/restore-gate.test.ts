// `RestoreGate`: a good start of the restored copy sends `restoreResult` ok ("started with <copy>"), a late one says
// so, one that loaded another map names it; a failed one sets the copy aside as `.failed-<copy>.restore` (which the
// listing skips and the sweep keeps) and sends `rolled back` with Factorio's last error line; only the watched start
// counts, a newer restore replacing an armed one; the arming and an undelivered result survive a restart
// (`restore.json`), the result going again on a connect and the file removed once delivered; every result as the
// hub's `parseAgentLine` takes it.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { parseAgentLine } from '../../hub/src/protocol.ts';
import type { AgentMsg } from '../../hub/src/types.ts';
import { RESTORE_FILE, RestoreGate } from '../src/restore-gate.ts';
import { Saves } from '../src/saves.ts';
import type { UnitState } from '../src/service.ts';
import { encode } from '../src/wire.ts';
import { eventually } from './fake-hub.ts';

const T0 = Math.floor(Date.now() / 1000) * 1000;
const COPY = 'restored-20261129T120000Z-world.zip';
const state = (active: string, sub: string, since: number, result = 'success'): UnitState => ({ unit: 'factorio.service', active, sub, since, result });

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'restore-gate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const [saves, agent] = [join(dir, 'saves'), join(dir, 'state')];
  await mkdir(saves);
  await writeFile(join(saves, COPY), 'the restored world');
  await writeFile(join(saves, 'world.zip'), 'the old world');
  const w = {
    dir,
    saves,
    agent,
    log: join(dir, 'factorio-current.log'),
    now: T0,
    connected: true,
    sent: [] as AgentMsg[],
    make: () => new RestoreGate({ state: agent, dir: saves, log: w.log, now: () => w.now, deliver: w.deliver }),
    deliver: async (msg: AgentMsg) => {
      if (!w.connected) return false;
      assert.ok(parseAgentLine(encode(msg)!.trimEnd()), `the hub takes ${JSON.stringify(msg)}`);
      w.sent.push(msg);
      return true;
    },
    gate: null as unknown as RestoreGate,
  };
  w.gate = w.make();
  return w;
}

const loading = (path: string) => `   1.500 Loading map ${path}: 1234 bytes.\n`;

test('a good start of the copy: restoreResult ok, "started with <copy>", restore.json gone once delivered', async (t) => {
  const w = await setup(t);
  await w.gate.arm(COPY);
  assert.equal(w.gate.armed, COPY);
  assert.ok(existsSync(join(w.agent, RESTORE_FILE)), 'written before arm resolves');
  w.gate.service(state('inactive', 'dead', T0 - 60_000)); // the stop before the restore: not the watched start
  w.gate.service(state('active', 'running', T0 + 2000));
  await writeFile(w.log, `   0.100 Info Something\n${loading(join(w.saves, COPY))}`);
  w.now = T0 + 30_000;
  w.gate.rconUp();
  await eventually(() => w.sent.length === 1);
  assert.deepEqual(w.sent, [{ type: 'restoreResult', name: COPY, outcome: 'ok', detail: `started with ${COPY}` }]);
  await eventually(() => !existsSync(join(w.agent, RESTORE_FILE)), 2000, 'restore.json removed');
  assert.equal(w.gate.armed, null);
  // The next start isn't the watched one: nothing more.
  w.gate.service(state('active', 'running', T0 + 100_000));
  w.gate.rconUp();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(w.sent.length, 1);
});

test('a late start says so; a start that loaded another map names it', async (t) => {
  const w = await setup(t);
  await w.gate.arm(COPY);
  w.gate.service(state('active', 'running', T0 + 2000));
  await writeFile(w.log, loading(join(w.saves, COPY)));
  w.now = T0 + 2000 + 301_000;
  w.gate.rconUp();
  await eventually(() => w.sent.length === 1);
  assert.equal((w.sent[0] as { detail: string }).detail, `started with ${COPY} after more than 300 s`);

  w.now = T0 + 400_000;
  await w.gate.arm(COPY);
  w.gate.service(state('active', 'running', T0 + 402_000));
  await writeFile(w.log, loading(join(w.saves, 'world.zip')));
  w.now = T0 + 410_000;
  w.gate.rconUp();
  await eventually(() => w.sent.length === 2);
  assert.deepEqual(w.sent[1], { type: 'restoreResult', name: COPY, outcome: 'ok', detail: `started, but it loaded world.zip instead of ${COPY}` });
});

test("a failed start whose copy can't be set aside is failed, not rolled back: the copy stays the newest", async (t) => {
  const w = await setup(t);
  await w.gate.arm(COPY);
  await writeFile(join(w.saves, `.failed-${COPY}.restore`), 'an earlier one'); // never overwritten: the link fails
  await writeFile(w.log, `${loading(join(w.saves, COPY))}   2.000 Error Mods.cpp:10: boom\n`);
  w.gate.service(state('activating', 'auto-restart', T0 + 3000, 'exit-code'));
  await eventually(() => w.sent.length === 1);
  const sent = w.sent[0] as { outcome: string; detail: string };
  assert.equal(sent.outcome, 'failed');
  assert.match(sent.detail, new RegExp(`^Error Mods\\.cpp:10: boom; ${COPY.replace(/[.]/g, '\\.')} could not be set aside \\(.*\\): the next start loads it again$`));
  assert.ok((await readdir(w.saves)).includes(COPY));
});

test('a failed start: the copy set aside as .failed-<copy>.restore, rolled back with the last error line', async (t) => {
  const w = await setup(t);
  await w.gate.arm(COPY);
  await writeFile(w.log, `${loading(join(w.saves, COPY))}   2.000 Error Mods.cpp:10: The mod foo is missing\n   2.100 Info Goodbye\n`);
  w.gate.service(state('activating', 'auto-restart', T0 + 3000, 'exit-code'));
  await eventually(() => w.sent.length === 1);
  const failed = `.failed-${COPY}.restore`;
  assert.deepEqual(w.sent, [
    { type: 'restoreResult', name: COPY, outcome: 'rolled back', detail: `Error Mods.cpp:10: The mod foo is missing; ${COPY} was set aside as ${failed}` },
  ]);
  assert.deepEqual((await readdir(w.saves)).sort(), [failed, 'world.zip']);
  // The listing skips it (no .zip: no start loads it), and the sweep at start leaves it.
  const saves = new Saves({ dir: w.saves, log: w.log, run: async () => '', unit: async () => state('inactive', 'dead', T0) });
  assert.deepEqual((await saves.list()).saves.map((s) => s.name), ['world.zip']);
  let listed = false;
  saves.on('saves', () => (listed = true));
  saves.start(); // the sweep, then the first listing
  t.after(() => saves.stop());
  await eventually(() => listed);
  assert.ok((await readdir(w.saves)).includes(failed));
});

test('a newer restore replaces the armed one', async (t) => {
  const w = await setup(t);
  await w.gate.arm('restored-20261129T110000Z-old.zip');
  w.now = T0 + 10_000;
  await w.gate.arm(COPY);
  assert.equal(w.gate.armed, COPY);
  w.gate.service(state('failed', 'failed', T0 + 12_000, 'exit-code'));
  await eventually(() => w.sent.length === 1);
  assert.equal((w.sent[0] as { name: string }).name, COPY);
});

test('the arming and an undelivered result survive a restart; the result goes again on a connect', async (t) => {
  const w = await setup(t);
  await w.gate.arm(COPY);
  const again = w.make(); // the agent restarted
  assert.equal(again.armed, COPY);
  w.connected = false;
  await writeFile(w.log, '   2.000 Error Something.cpp:1: it broke\n');
  again.service(state('failed', 'failed', T0 + 5000, 'exit-code'));
  await eventually(() => again.pending.length === 1 && again.armed === null);
  assert.deepEqual(w.sent, [], 'not connected: kept');
  const third = w.make(); // restarted again before the hub heard
  assert.equal(third.armed, null);
  assert.equal(third.pending.length, 1);
  assert.equal(third.pending[0]!.outcome, 'rolled back');
  third.connected(); // still down: nothing
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(w.sent, []);
  w.connected = true;
  third.connected();
  await eventually(() => w.sent.length === 1);
  assert.match((w.sent[0] as { detail: string }).detail, /^Error Something\.cpp:1: it broke; /);
  await eventually(() => !existsSync(join(w.agent, RESTORE_FILE)), 2000, 'restore.json removed once delivered');
  assert.equal(third.pending.length, 0);
  third.connected();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(w.sent.length, 1, 'once');
});

test('restore.json is read shape-checked: a broken one arms nothing', async (t) => {
  const w = await setup(t);
  await mkdir(w.agent, { recursive: true });
  await writeFile(join(w.agent, RESTORE_FILE), JSON.stringify({ copy: '../etc/passwd', armedAt: T0, results: [{ name: 'x', outcome: 'maybe', detail: '' }] }));
  const g = w.make();
  assert.equal(g.armed, null);
  assert.deepEqual(g.pending, []);
});
