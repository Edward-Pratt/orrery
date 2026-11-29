// `Operations`: the matrix of which operation waits for which, written out by hand from the checks `index.ts` made
// before the lock (and an upload waiting for a settings save and a deploy, as the hub's) (every pair, busy through a source and through a hold), the refusals' words, `ready` and `run`
// waiting for the deploy units only where the row has a deploy, `run`'s second check after that wait, its call in the
// same step, and its hold going when `fn` settles. The wiring is `index.test.ts`'s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Operations, type Op } from '../src/operations.ts';

const OPS: Op[] = ['update', 'settings', 'restore', 'upload', 'deploy'];
/** What each waited for before the lock, from `index.ts`'s closures. */
const WAITS: Record<Op, Op[]> = {
  update: ['settings', 'deploy'], // Updates.idle: a settings save, then Deploys.idle
  settings: ['update', 'deploy'], // GameSettings.ready: a game update, then Deploys.idle
  restore: ['update', 'settings', 'deploy'], // the restore handler: both, Deploys.idle, both again
  upload: ['update', 'settings', 'deploy'], // saveUploadStart: a game update; a settings save and a deploy since #402, as the hub
  deploy: ['update', 'settings', 'restore', 'upload'], // Deploys.busy: both, then Saves.busy
};
const idle = async () => {};

test('every operation waits for exactly what the agent checked before the lock, busy through a source', () => {
  for (const op of OPS) {
    for (const other of OPS) {
      const ops = new Operations(idle);
      ops.source(other, () => true);
      assert.equal(ops.blocked(op) !== null, WAITS[op].includes(other), `${op} while ${other} is busy`);
    }
  }
});

test('and the same through a hold run takes for its request', async () => {
  for (const op of OPS) {
    for (const other of OPS) {
      const ops = new Operations(idle);
      let release!: () => void;
      const held = ops.run(other, () => new Promise<void>((r) => (release = r)));
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(ops.blocked(op) !== null, WAITS[op].includes(other), `${op} while ${other} holds`);
      release();
      await held;
      assert.equal(ops.blocked(op), null, `${op} once ${other} is done`);
    }
  }
});

test('the refusals name what is busy', () => {
  const ops = new Operations(idle);
  ops.source('update', () => true);
  assert.equal(ops.blocked('deploy'), 'a game update is running');
  const saves = new Operations(idle);
  saves.source('upload', () => true);
  assert.equal(saves.blocked('deploy'), 'a save is being uploaded');
  const settings = new Operations(idle);
  settings.source('settings', () => true);
  assert.equal(settings.blocked('restore'), 'a game settings save is running');
});

test('ready and run wait for the deploy units only where the row has a deploy', async () => {
  const asked: string[] = [];
  const ops = new Operations(async () => {
    asked.push('units');
    throw new Error('a deploy is running (orrery-agent-deploy@agent-v1.2.3.service is active)');
  });
  await assert.rejects(ops.ready('update'), /a deploy is running \(orrery-agent-deploy@agent-v1\.2\.3\.service is active\)/);
  await assert.rejects(ops.run('restore', () => 'ran'), /a deploy is running/);
  assert.equal(await ops.run('deploy', () => 'deployed'), 'deployed');
  await assert.rejects(ops.run('upload', () => 'stored'), /a deploy is running/);
  assert.deepEqual(asked, ['units', 'units', 'units']);
  assert.equal(ops.blocked('deploy'), null, 'a refused run holds nothing');
});

test('run checks again after the units are listed, and calls fn in that same step', async () => {
  let busy = false;
  let release!: () => void;
  const ops = new Operations(() => new Promise<void>((r) => (release = r)));
  ops.source('update', () => busy);
  const restore = ops.run('restore', () => 'ran');
  await Promise.resolve();
  busy = true; // an update began while the units were listed
  release();
  await assert.rejects(restore, /a game update is running/);
  busy = false;
  let marked = false;
  const run = ops.run('restore', () => {
    marked = true;
  });
  await Promise.resolve();
  release();
  await run;
  assert.equal(marked, true);
});

test('ready rejects at once, before the units are listed, when something is busy', async () => {
  let listed = 0;
  const ops = new Operations(async () => void listed++);
  ops.source('settings', () => true);
  await assert.rejects(ops.ready('update'), /a game settings save is running/);
  assert.equal(listed, 0);
});
