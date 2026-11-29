// What waits for a save upload: while one is being sent to a server, a hub deploy, its Agent's deploy, a restore, a
// game update and a save of its game settings are all refused, saying so; once it ends, they aren't. And an upload
// waits for a hub deploy.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ServerDetail } from '../../src/api.ts';
import { eventually } from '../fake-agent.ts';
import { connected, deployHub, TAG } from '../updates/agent-deploys-hub.ts';
import { REPORT } from '../servers/game-settings-hub.ts';

const SAVE = 'orrery-20261101T000000Z.zip';

test('while a save upload runs on a server, deploys, a restore, a game update and a settings save are refused; after it, none are', async (t) => {
  const h = await deployHub(t);
  const a = await connected(h, { version: 'agent-v1.3.0' }); // its unit inactive; takes uploaded saves
  a.agent.send({ type: 'saves', saves: [{ name: SAVE, size: 10, mtime: 1, kind: 'named', current: false }], free: 1e9 });
  a.agent.send({ type: 'settings', ...REPORT });
  await eventually(async () => {
    const { backups } = await h.json<ServerDetail>(h.req('GET', '/api/servers/space'));
    return backups.configured && backups.backups.length === 1;
  });
  await eventually(async () => (await h.json<{ blocked: string | null }>(h.req('GET', '/api/servers/space/settings'))).blocked === null);

  // An empty upload is finished as soon as it is made; sending it waits on the Agent's answer to its start.
  const { upload } = await h.json<{ upload: string }>(h.req('POST', '/api/uploads', { fileName: 'World.zip', size: 0 }));
  assert.equal((await h.req('POST', '/api/servers/space/saves', { upload })).status, 202);
  const start = (await a.agent.next()) as { type: string; id: string };
  assert.equal(start.type, 'saveUploadStart');

  const restore = async () => {
    const res = await h.req('POST', '/api/servers/space/restore', { name: SAVE });
    return [res.status, await res.text()];
  };
  const settings = async () => (await h.json<{ blocked: string | null }>(h.req('GET', '/api/servers/space/settings'))).blocked;
  assert.deepEqual(await h.refused({ part: 'hub', tag: 'hub-v2.7.0' }), [409, 'A save upload is running on Space Age: deploy the hub once it is done.']);
  assert.deepEqual(await h.refused({ part: 'agent', tag: TAG, host: 'vm' }), [409, 'A save upload is running on Space Age: deploy the Agent once it is done.']);
  assert.deepEqual(await restore(), [409, 'A save upload is running on Space Age: restore once it is done.']);
  assert.equal((await h.game()).blocked, 'A save upload is running on Space Age.');
  assert.equal(await settings(), 'A save upload is running on Space Age.');
  assert.deepEqual(await h.rows(), [], 'no deploy row');

  // The Agent refuses the upload: it ends, and nothing waits any more.
  a.agent.send({ type: 'reply', id: start.id, ok: false, error: 'no room for it' });
  assert.equal((await a.answer()).type, 'saveUploadCancel');
  await eventually(async () => (await h.game()).blocked === null);
  assert.equal(await settings(), null);
});
