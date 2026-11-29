// A deploy row's hold (`deploy-rows.ts`): a hub row holds `hubDeploy`, a Mod's `modDeploy` on its server, from `begin`
// to `finish`, and a dashboard's or an Agent's none there; `begin` refuses (409, no row) when the hold is in another's
// way, and gives it back when the row can't be written. On a stub database and hub: the routes are `deploys.test.ts`'s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Operations } from '../../src/operations.ts';
import { begin, finish, type DeployCtx } from '../../src/updates/deploy-rows.ts';
import { DeployRefused } from '../../src/updates/deploys.ts';

function ctx() {
  const ops = new Operations([{ id: 'gtnh', name: 'GTNH' }]);
  const rows: number[] = [];
  const db = {
    full: false,
    startDeploy: () => {
      if (db.full) throw new Error('disk full');
      rows.push(rows.length + 1);
      return rows.length;
    },
    finishDeploy: () => {},
  };
  const hub = { audit: () => {}, publishTarget: () => {} };
  const c = { d: { ops, db, hub }, holds: new Map() } as unknown as DeployCtx;
  return { c, ops, db, rows };
}

test("a hub or Mod row holds its kind from begin to finish; a dashboard's holds none", () => {
  const { c, ops } = ctx();
  const mod = begin(c, 'mod', 'gtnh', null, 'mod-v1.0.0', 'x');
  assert.equal(ops.blocked('packUpdate', 'gtnh'), 'A Mod deploy onto GTNH is running.');
  finish(c, mod, 'ok', '');
  assert.equal(ops.held('modDeploy'), false);
  const hub = begin(c, 'hub', 'production', null, 'hub-v2.7.0', 'x');
  assert.equal(ops.blocked('restore', 'gtnh'), 'A hub deploy is running: restore once it is done.');
  finish(c, hub, 'failed', '');
  assert.equal(ops.held('hubDeploy'), false);
  begin(c, 'web', 'production', null, 'web-v0.5.0', 'x');
  assert.equal(ops.holder(undefined, ['hubDeploy', 'modDeploy']), undefined);
});

test('begin refuses before any row while the hold is in the way, and gives it back when the row fails', () => {
  const { c, ops, db, rows } = ctx();
  const update = ops.take('packUpdate', 'gtnh', (why) => new Error(why));
  assert.throws(
    () => begin(c, 'mod', 'gtnh', null, 'mod-v1.0.0', 'x'),
    (err: Error) => err instanceof DeployRefused && err.status === 409 && err.message === 'A pack update is running on GTNH: deploy the Mod once it is done.',
  );
  assert.deepEqual(rows, []);
  update.release();
  db.full = true;
  assert.throws(() => begin(c, 'hub', 'production', null, 'hub-v2.7.0', 'x'), /disk full/);
  assert.equal(ops.held('hubDeploy'), false);
});
