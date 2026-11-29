// `Operations`: the matrix of which operation waits for which, written out by hand from the checks the hub made
// before the lock (every pair, on one server and across two), the refusals' words, `mine`, counted holds, release
// and the display reads. Each part's own tests check that it takes its hold and refuses with these words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Operations, type Op } from '../src/operations.ts';

const OPS: Op[] = ['hubDeploy', 'modDeploy', 'agentDeploy', 'packUpdate', 'gameUpdate', 'restore', 'settingsSave', 'saveUpload', 'libraryAdd', 'install'];
const refused = (why: string) => new Error(why);

/** On one server, `op` waits for these: each line from a check the hub made before the lock (see the note). */
const WAITS: Record<Op, Op[]> = {
  // Deploys.deploy: a restore, `updating()`, a library add, an install, a save upload.
  hubDeploy: ['restore', 'packUpdate', 'gameUpdate', 'saveUpload', 'libraryAdd', 'install'],
  // Deploys.deploy: `updating(server)`.
  modDeploy: ['packUpdate', 'gameUpdate'],
  // deployAgent: `updating`, `restoring`, `settingsSaving`, `uploading`.
  agentDeploy: ['packUpdate', 'gameUpdate', 'restore', 'settingsSave', 'saveUpload'],
  // pack-ctx blockedReason: its job, a restore, a Mod or hub deploy.
  packUpdate: ['packUpdate', 'restore', 'modDeploy', 'hubDeploy'],
  // game-ctx blockedReason: its job, a restore, a settings save, an upload, a hub or Agent deploy.
  gameUpdate: ['gameUpdate', 'restore', 'settingsSave', 'saveUpload', 'hubDeploy', 'agentDeploy'],
  // Restores #check: `updating` (with a settings save), an upload, its own, a hub or Agent deploy.
  restore: ['packUpdate', 'gameUpdate', 'settingsSave', 'saveUpload', 'restore', 'hubDeploy', 'agentDeploy'],
  // GameSettings #blocked: its own, `updating`, a restore, an upload, a hub or Agent deploy.
  settingsSave: ['settingsSave', 'packUpdate', 'gameUpdate', 'restore', 'saveUpload', 'hubDeploy', 'agentDeploy'],
  // SaveUploads.add and its busy: its own, `updating`, a settings save, a restore, a hub or Agent deploy.
  saveUpload: ['saveUpload', 'packUpdate', 'gameUpdate', 'settingsSave', 'restore', 'hubDeploy', 'agentDeploy'],
  // library-entries and library-runtimes: an install (its own add is the library's own words).
  libraryAdd: ['install'],
  // pack-install: its own, a library add.
  install: ['install', 'libraryAdd'],
};
const GLOBAL: Op[] = ['hubDeploy', 'libraryAdd', 'install'];

test('every operation waits for exactly the holds the hub checked before the lock, on one server', () => {
  for (const op of OPS) {
    for (const other of OPS) {
      const ops = new Operations([{ id: 'a', name: 'A' }]);
      ops.take(other, 'a', refused);
      assert.equal(ops.blocked(op, 'a') !== null, WAITS[op].includes(other), `${op} while ${other} holds`);
    }
  }
});

test('across two servers, only a pair with a global operation in it waits', () => {
  for (const op of OPS) {
    for (const other of OPS) {
      const ops = new Operations([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
      ops.take(other, 'b', refused);
      const waits = WAITS[op].includes(other) && (GLOBAL.includes(op) || GLOBAL.includes(other));
      assert.equal(ops.blocked(op, 'a') !== null, waits, `${op} on A while ${other} holds on B`);
    }
  }
});

test('a refusal names the hold in its way, on its server, and what to do for those a person waits on', () => {
  const ops = new Operations([{ id: 'gtnh', name: 'GTNH' }, { id: 'fac', name: 'Factorio' }]);
  const restore = ops.take('restore', 'gtnh', refused);
  assert.equal(ops.blocked('hubDeploy'), 'A restore is running on GTNH: deploy the hub once it is done.');
  assert.equal(ops.blocked('packUpdate', 'gtnh'), 'A restore is running on GTNH.');
  assert.equal(ops.blocked('packUpdate', 'fac'), null);
  restore.release();
  ops.take('agentDeploy', 'fac', refused);
  assert.equal(ops.blocked('gameUpdate', 'fac'), "Factorio's Agent is being deployed.");
  assert.equal(ops.blocked('restore', 'fac'), "Factorio's Agent is being deployed: restore once it is done.");
  assert.equal(ops.blocked('saveUpload', 'fac'), "Factorio's Agent is being deployed: upload once it is done.");
  ops.take('settingsSave', 'gtnh', refused);
  assert.equal(ops.blocked('agentDeploy', 'gtnh'), "A save of GTNH's game settings is under way: deploy the Agent once it is done.");
  const hub = new Operations();
  hub.take('hubDeploy', undefined, refused);
  assert.equal(hub.blocked('settingsSave', 'x'), 'A hub deploy is running.');
  assert.equal(hub.blocked('restore', 'x'), 'A hub deploy is running: restore once it is done.');
  const lib = new Operations();
  lib.take('libraryAdd', undefined, refused);
  assert.equal(lib.blocked('install'), 'A library add is running: install once it is done.');
});

test('take holds only when nothing is in the way, throwing the caller’s own error; release is once', () => {
  const ops = new Operations([{ id: 'a', name: 'A' }]);
  const first = ops.take('restore', 'a', refused);
  assert.throws(() => ops.take('restore', 'a', (why) => new RangeError(why)), (err: Error) => err instanceof RangeError && err.message === 'A restore is running on A: restore once it is done.');
  first.release();
  first.release();
  const second = ops.take('restore', 'a', refused);
  assert.equal(ops.blocked('restore', 'a', second), null, 'its own hold is not in its way');
  second.release();
  assert.equal(ops.held('restore'), false);
});

test('holds are counted: a kind its row doesn’t name stands twice, and stays held until both go', () => {
  const ops = new Operations();
  const one = ops.take('libraryAdd', undefined, refused);
  const two = ops.take('libraryAdd', undefined, refused);
  one.release();
  assert.equal(ops.held('libraryAdd'), true);
  two.release();
  assert.equal(ops.held('libraryAdd'), false);
});

test('held and holder read the holds on a server, global ones included, or anywhere', () => {
  const ops = new Operations([{ id: 'a', name: 'A' }]);
  ops.take('gameUpdate', 'a', refused);
  assert.equal(ops.held('gameUpdate', 'a'), true);
  assert.equal(ops.held('gameUpdate', 'b'), false);
  assert.equal(ops.held('gameUpdate'), true);
  assert.equal(ops.holder('a', ['packUpdate', 'gameUpdate'])?.op, 'gameUpdate');
  assert.equal(ops.holder('b', ['packUpdate', 'gameUpdate']), undefined);
  ops.take('libraryAdd', undefined, refused);
  assert.equal(ops.holder('b', ['libraryAdd'])?.server, null);
});
