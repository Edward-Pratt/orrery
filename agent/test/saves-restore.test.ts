// The hub's restore (`saves-restore.ts`, `Saves.restore(name, { dropMods })`): refused for a save made with a newer
// Factorio, for mods the server lacks unless `dropMods` lists exactly those (a different set refused either way),
// nothing copied then; a list that can't be read, a header that can't be read, or what the server runs unknown never
// refuse; a restore without a request (a game update's rollback, the first-boot check) checks nothing and keeps no
// pre-restore save. The pre-restore save: the newest listed save copied byte for byte as
// `orrery-pre-restore-<time>.zip`, 2 s older than it, kind `named`, not when the restored save is the newest; `restored`
// told the copy's name. Pruning keeps the newest 10 pre-restore saves apart from the 20 named and 3 world files; a
// pre-restore partial file is swept at start.
import assert from 'node:assert/strict';
import { readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { KEEP_NAMED, KEEP_PRE_RESTORE, KEEP_WORLD, kindOf, stamp, type Installed } from '../src/saves.ts';
import { modsRefusal } from '../src/saves-restore.ts';
import { eventually } from './fake-hub.ts';
import { save } from './save-zip.ts';
import { HOUR, T0, file, world } from './saves-world.ts';

const SERVER: Installed = { factorio: '2.1.24', mods: ['base', 'quality'] };
const MODS = [
  { name: 'base', version: '2.1.24' },
  { name: 'foo', version: '1.0.0' },
  { name: 'bar', version: '0.3.0' },
];

/** A folder with `old.zip` (the newest: what a start loads now) and `modded.zip`, restores told to `armed`. */
async function folder(t: Parameters<typeof world>[0], installed: Installed = SERVER) {
  const armed: string[] = [];
  const w = await world(t, { now: () => T0, installed: async () => installed, restored: async (copy) => void armed.push(copy) });
  const modded = save('2.1.24', 'w', 0, { mods: MODS });
  await writeFile(join(w.saves, 'modded.zip'), modded);
  await writeFile(join(w.saves, 'old.zip'), 'the old world');
  const at = (T0 - HOUR) / 1000;
  await utimes(join(w.saves, 'modded.zip'), at - 60, at - 60);
  await utimes(join(w.saves, 'old.zip'), at, at);
  return { ...w, armed, modded, copy: `restored-${stamp(T0)}-modded.zip`, pre: `orrery-pre-restore-${stamp(T0)}.zip` };
}

test('a save made with a newer Factorio is refused, and nothing is copied', async (t) => {
  const w = await folder(t);
  await writeFile(join(w.saves, 'newer.zip'), save('2.2.0', 'w', 8));
  await assert.rejects(w.s.restore('newer.zip', { dropMods: [] }), /^Error: made with Factorio 2\.2\.0, newer than this server's 2\.1\.24$/);
  assert.deepEqual((await readdir(w.saves)).sort(), ['modded.zip', 'newer.zip', 'old.zip']);
  assert.deepEqual(w.armed, []);
});

test('mods the server lacks refuse a restore unless dropMods lists exactly those', async (t) => {
  const w = await folder(t);
  for (const dropMods of [[], ['foo'], ['foo', 'bar', 'baz']]) {
    await assert.rejects(w.s.restore('modded.zip', { dropMods }), /needs mods this server lacks: foo, bar|the mods to drop/, JSON.stringify(dropMods));
  }
  await assert.rejects(w.s.restore('modded.zip', { dropMods: [] }), /^Error: needs mods this server lacks: foo, bar$/);
  assert.deepEqual((await readdir(w.saves)).sort(), ['modded.zip', 'old.zip'], 'nothing copied, no pre-restore save');
  await w.s.restore('modded.zip', { dropMods: ['bar', 'foo'] });
  assert.deepEqual(await readFile(join(w.saves, w.copy)), w.modded);
  assert.deepEqual(w.armed, [w.copy], 'the gate armed for the copy');
});

test('modsRefusal: exactly the missing ones pass; extra ones to drop are refused too', () => {
  assert.equal(modsRefusal([], []), null);
  assert.equal(modsRefusal(['foo', 'bar'], ['bar', 'foo', 'foo']), null);
  assert.equal(modsRefusal(['foo'], []), 'needs mods this server lacks: foo');
  assert.equal(modsRefusal([], ['foo']), 'the mods to drop (foo) are not the ones it lacks (none)');
  assert.equal(modsRefusal(['foo'], ['foo', 'bar\n']), 'the mods to drop (foo, bar?) are not the ones it lacks (foo)');
});

test('an unreadable list or header, or a server whose mods are unknown, never refuses; nor does a restore with no request', async (t) => {
  const w = await folder(t, { factorio: null, mods: null });
  await w.s.restore('modded.zip', { dropMods: [] });
  const k = await folder(t);
  await writeFile(join(k.saves, 'nolist.zip'), save('2.1.24'));
  await k.s.restore('nolist.zip', { dropMods: [] });
  await file(k.saves, 'text.zip', T0 - 3 * HOUR, 'not a zip');
  await k.s.restore('text.zip', { dropMods: [] });
  assert.equal(k.armed.length, 2);
  const r = await folder(t);
  await r.s.restore('modded.zip'); // a rollback's: no checks, no pre-restore save, no gate
  assert.deepEqual((await readdir(r.saves)).sort(), ['modded.zip', 'old.zip', r.copy]);
  assert.deepEqual(r.armed, []);
});

test('the pre-restore save: the newest save byte for byte, 2 s older than it, named; none when the newest is restored', async (t) => {
  const w = await folder(t);
  await w.s.restore('modded.zip', { dropMods: ['foo', 'bar'] });
  assert.equal(await readFile(join(w.saves, w.pre), 'utf8'), 'the old world');
  assert.equal((await stat(join(w.saves, w.pre))).mtimeMs, T0 - HOUR - 2000);
  assert.equal(kindOf(w.pre), 'named');
  const listed = (await w.s.list()).saves;
  assert.deepEqual(listed.map((s) => s.name), [w.copy, 'old.zip', w.pre, 'modded.zip'], 'the copy loads next, never the pre-restore save');

  const n = await folder(t);
  const now = (T0 + HOUR) / 1000;
  await utimes(join(n.saves, 'modded.zip'), now, now);
  await n.s.restore('modded.zip', { dropMods: ['foo', 'bar'] });
  assert.deepEqual((await readdir(n.saves)).sort(), ['modded.zip', 'old.zip', `restored-${stamp(T0)}-modded.zip`], 'the newest stays itself');
});

test('pruning keeps the newest 10 pre-restore saves, 20 other named ones and 3 world files', async (t) => {
  const w = await world(t);
  const pre = Array.from({ length: KEEP_PRE_RESTORE + 2 }, (_, i) => `orrery-pre-restore-${stamp(T0 - i * HOUR)}.zip`);
  const named = Array.from({ length: KEEP_NAMED + 2 }, (_, i) => `orrery-${stamp(T0 - (i * HOUR + 1000))}.zip`);
  const worlds = Array.from({ length: KEEP_WORLD + 2 }, (_, i) => `world-${i}.zip`);
  for (const [i, name] of pre.entries()) await file(w.saves, name, T0 - i * HOUR);
  for (const [i, name] of named.entries()) await file(w.saves, name, T0 - i * HOUR - 1000);
  for (const [i, name] of worlds.entries()) await file(w.saves, name, T0 - i * HOUR - 2000);
  await w.s.prune();
  const left = new Set(await readdir(w.saves));
  assert.deepEqual(pre.filter((n) => left.has(n)), pre.slice(0, KEEP_PRE_RESTORE));
  assert.deepEqual(named.filter((n) => left.has(n)), named.slice(0, KEEP_NAMED), 'pre-restore saves not counted among them');
  assert.deepEqual(worlds.filter((n) => left.has(n)), worlds.slice(0, KEEP_WORLD));
});

test("a pre-restore copy's partial file is swept at start", async (t) => {
  const w = await world(t);
  const partial = `.orrery-pre-restore-${stamp(T0)}.zip.partial`;
  await writeFile(join(w.saves, partial), 'half');
  w.s.start();
  t.after(() => w.s.stop());
  await eventually(() => w.pushed.length > 0);
  assert.deepEqual(await readdir(w.saves), []);
});
