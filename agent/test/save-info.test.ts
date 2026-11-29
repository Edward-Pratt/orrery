// `saveInfo` (`Saves.info`, `save-info.ts`): a listed save's version and mods, the ones the server doesn't run
// (`missing`) and the refusal for a newer Factorio; none of either when what the server runs is unknown; an unlisted
// name or an unreadable save rejected with the check's reason; a save whose list can't be read has `mods` null;
// `installedNow`: the latest `installed`, else `current`'s release and the names `mods/mod-list.json` enables.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseReplyData } from '../../hub/src/protocol.ts';
import { installedNow } from '../src/save-info.ts';
import type { Installed } from '../src/saves.ts';
import { save } from './save-zip.ts';
import { T0, file, world } from './saves-world.ts';

const MODS = [
  { name: 'base', version: '2.1.24' },
  { name: 'space-age', version: '2.1.24' },
  { name: 'foo', version: '1.0.0' },
  { name: 'bar', version: '0.3.0' },
];

async function folder(t: Parameters<typeof world>[0], installed: Installed) {
  const w = await world(t, { installed: async () => installed });
  await writeFile(join(w.saves, 'modded.zip'), save('2.1.24', 'w', 0, { mods: MODS }));
  await writeFile(join(w.saves, 'newer.zip'), save('2.2.0', 'w', 8, { mods: [{ name: 'base', version: '2.2.0' }] }));
  await writeFile(join(w.saves, 'nolist.zip'), save('2.1.24'));
  await file(w.saves, 'text.zip', T0, 'not a zip at all, only a few plain words');
  return w;
}

test('saveInfo: the version, the mods, the ones the server lacks, and a refusal for a newer Factorio', async (t) => {
  const w = await folder(t, { factorio: '2.1.24', mods: ['base', 'space-age', 'quality'] });
  const info = await w.s.info('modded.zip');
  assert.deepEqual(info, { version: '2.1.24', mods: MODS, missing: ['foo', 'bar'], refusal: null });
  assert.deepEqual(parseReplyData('saveInfo', info), info, "the hub's check takes it");
  assert.deepEqual(await w.s.info('newer.zip'), {
    version: '2.2.0',
    mods: [{ name: 'base', version: '2.2.0' }],
    missing: [],
    refusal: "made with Factorio 2.2.0, newer than this server's 2.1.24",
  });
  assert.deepEqual(await w.s.info('nolist.zip'), { version: '2.1.24', mods: null, missing: [], refusal: null });
});

test('saveInfo with what the server runs unknown: nothing missing, no refusal', async (t) => {
  const w = await folder(t, { factorio: null, mods: null });
  assert.deepEqual(await w.s.info('modded.zip'), { version: '2.1.24', mods: MODS, missing: [], refusal: null });
  assert.equal((await w.s.info('newer.zip')).refusal, null);
});

test('saveInfo refuses a name not listed and a file that is no save, with the check’s reason', async (t) => {
  const w = await folder(t, { factorio: '2.1.24', mods: ['base'] });
  for (const name of ['nope.zip', '../modded.zip', '']) await assert.rejects(w.s.info(name), /is not a listed save/, name);
  await assert.rejects(w.s.info('text.zip'), /^Error: it is not a zip$/);
});

test('installedNow: the latest installed first; else the release and mod-list.json’s enabled names; else unknown', async (t) => {
  const w = await world(t);
  const release = async () => '2.1.23';
  const latest = { factorio: '2.1.24', mods: [{ name: 'base', version: '2.1.24' }, { name: 'orrery', version: '1.0.0' }] };
  assert.deepEqual(await installedNow(latest, release, w.data), { factorio: '2.1.24', mods: ['base', 'orrery'] });
  assert.deepEqual(await installedNow(null, async () => null, w.data), { factorio: null, mods: null }, 'no list, no release');
  await mkdir(join(w.data, 'mods'));
  const list = { mods: [{ name: 'base', enabled: true }, { name: 'quality', enabled: false }, { name: 'foo', enabled: true }] };
  await writeFile(join(w.data, 'mods', 'mod-list.json'), JSON.stringify(list));
  assert.deepEqual(await installedNow(null, release, w.data), { factorio: '2.1.23', mods: ['base', 'foo'] });
  assert.deepEqual(await installedNow({ factorio: 'odd', mods: [] }, release, w.data), { factorio: '2.1.23', mods: ['base', 'foo'] });
  await writeFile(join(w.data, 'mods', 'mod-list.json'), 'not json');
  assert.deepEqual(await installedNow(null, release, w.data), { factorio: '2.1.23', mods: null }, 'a list that is not one: unknown');
});
