// `checkSave` and `save-mods.ts`: the version and build from level.dat0, stored or deflated in the zip; what is no
// Factorio save refused; the mod list found by its first mod being base at the header's version (the scenario's
// `\x04base\x01\x00\x00` not taken for it), read from more than the first KiB of the stream and from a stream cut
// short, a count over 254 in its five-byte form; `mods` null (never a refusal) when the list is missing, cut short,
// over `LIMITS.mods`, holds a name that is no mod name, or doesn't start with base; the answer as the hub's `saveInfo`
// check takes it; the real 2.1.24 save when it is on this machine; `compareVersions`.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseReplyData } from '../../hub/src/protocol.ts';
import { checkSave, compareVersions } from '../src/save-check.ts';
import { LIMITS } from '../src/wire.ts';
import { check, level, modList, save, zip, type ListedMod } from './save-zip.ts';

const MODS: ListedMod[] = [
  { name: 'base', version: '2.1.24' },
  { name: 'squeak-through-2', version: '0.2.1' },
  { name: 'Explosive Excavation', version: '1.1.8' },
  { name: 'orrery', version: '1.0.0' },
  { name: 'big', version: '300.1000.65535' },
];
const plain = (mods: ListedMod[]) => mods.map(({ name, version }) => ({ name, version }));
const modsOf = async (t: Parameters<typeof check>[0], bytes: Buffer) => {
  const r = await check(t, bytes);
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as { mods: unknown }).mods;
};

test('checkSave reads the Factorio version and build from level.dat0, stored or deflated in the zip', async (t) => {
  assert.deepEqual(await check(t, save()), { ok: true, version: '2.1.24', build: 1, mods: null });
  assert.deepEqual(await check(t, save('2.0.66', 'world', 8)), { ok: true, version: '2.0.66', build: 1, mods: null });
});

test('checkSave refuses what is no Factorio save: not a zip, an unsafe name, two folders, a root file, a link, no level.dat0', async (t) => {
  const reason = async (bytes: Buffer) => {
    const r = await check(t, bytes);
    assert.equal(r.ok, false);
    return (r as { reason: string }).reason;
  };
  assert.match(await reason(Buffer.alloc(100, 1)), /not a zip/);
  assert.match(await reason(Buffer.alloc(5)), /too small/);
  assert.match(await reason(zip([{ name: 'w/level.dat0', data: level('2.1.24') }, { name: 'w/../../etc/x' }])), /unsafe name/);
  assert.match(await reason(zip([{ name: '/abs/level.dat0', data: level('2.1.24') }])), /unsafe name/);
  assert.match(await reason(zip([{ name: 'w\\level.dat0', data: level('2.1.24') }])), /unsafe name/);
  assert.match(await reason(zip([{ name: 'w/level.dat0', data: level('2.1.24') }, { name: 'v/control.lua' }])), /more than one folder/);
  assert.match(await reason(zip([{ name: 'level.dat0', data: level('2.1.24') }])), /outside a folder/);
  assert.match(await reason(zip([{ name: 'w/level.dat0', data: level('2.1.24') }, { name: 'w/link', mode: 0o120777 }])), /symbolic link/);
  assert.match(await reason(zip([{ name: 'w/control.lua', data: Buffer.from('x') }])), /no level\.dat0/);
  assert.match(await reason(zip([{ name: 'w/level.dat0', data: Buffer.from('not zlib, not a version') }])), /no Factorio version|does not inflate/);
});

test('the mod list: found by base at the header version, stored or deflated, past the first KiB of the stream', async (t) => {
  assert.deepEqual(await modsOf(t, save('2.1.24', 'w', 0, { mods: MODS })), plain(MODS));
  assert.deepEqual(await modsOf(t, save('2.1.24', 'w', 8, { mods: MODS })), plain(MODS), 'deflated in the zip: two inflates');
  // 4 KiB of noise before the list: it is in the stream's compressed bytes past the first KiB.
  assert.deepEqual(await modsOf(t, save('2.1.24', 'w', 0, { mods: MODS, between: randomBytes(4096) })), plain(MODS));
  // Base at another version than the header's: not the list.
  assert.equal(await modsOf(t, save('2.1.25', 'w', 0, { mods: MODS })), null);
});

test('a stream cut short before 64 KiB of output (a big list, then the end of what was read) still answers', async (t) => {
  const list = Buffer.concat([modList(MODS), randomBytes(300_000)]); // incompressible: 64 KiB read in, less out
  for (const method of [0, 8] as const) {
    assert.deepEqual(await modsOf(t, save('2.1.24', 'w', method, { list, filler: 0 })), plain(MODS), `method ${method}`);
  }
});

test('a count over 254 takes its five-byte form; over LIMITS.mods the list is null', async (t) => {
  const many = (n: number): ListedMod[] => [MODS[0]!, ...Array.from({ length: n - 1 }, (_, i) => ({ name: `mod-${i}`, version: '1.0.0' }))];
  assert.equal(modList(many(300))[0], 0xff, 'the long form');
  assert.deepEqual(await modsOf(t, save('2.1.24', 'w', 0, { mods: many(300) })), plain(many(300)));
  assert.deepEqual(await modsOf(t, save('2.1.24', 'w', 0, { mods: many(LIMITS.mods) })), plain(many(LIMITS.mods)));
  assert.equal(await modsOf(t, save('2.1.24', 'w', 0, { mods: many(LIMITS.mods + 1) })), null);
});

test('mods null, never a refusal: a list cut short, a bad name, base not first', async (t) => {
  const list = modList(MODS);
  const cut = (n: number) => save('2.1.24', 'w', 0, { list: list.subarray(0, n), filler: 0 });
  assert.deepEqual(await modsOf(t, cut(list.length)), plain(MODS), 'whole, with nothing after it');
  for (const n of [list.length - 1, list.length - 4, 20, 9]) assert.equal(await modsOf(t, cut(n)), null, `cut at ${n}`);
  for (const name of ['bad/name', 'line\nbreak', 'x'.repeat(101), 'é']) {
    assert.equal(await modsOf(t, save('2.1.24', 'w', 0, { mods: [MODS[0]!, { name, version: '1.0.0' }] })), null, JSON.stringify(name));
  }
  const notFirst = [{ ...MODS[1]!, crc: 0x00345678 }, MODS[0]!, MODS[3]!];
  assert.equal(await modsOf(t, save('2.1.24', 'w', 0, { mods: notFirst })), null);
});

test("the answer passes the hub's saveInfo check", async (t) => {
  const r = await check(t, save('2.1.24', 'w', 8, { mods: MODS }));
  assert.ok(r.ok);
  const data = { version: r.version, mods: r.mods, missing: ['orrery'], refusal: null };
  assert.deepEqual(parseReplyData('saveInfo', data), data);
});

const REAL = join(homedir(), '.factorio', 'saves', '2026 Multiplayer Orrery.zip');
test('the real 2.1.24 save, when it is on this machine: base first, 18 mods, orrery among them', { skip: !existsSync(REAL) }, async () => {
  const fh = await open(REAL);
  try {
    const r = await checkSave(fh, (await stat(REAL)).size);
    assert.ok(r.ok && r.mods);
    assert.equal(r.version, '2.1.24');
    assert.equal(r.mods.length, 18);
    assert.deepEqual(r.mods[0], { name: 'base', version: '2.1.24' });
    assert.deepEqual(r.mods.at(-1), { name: 'SWB-Start-with-bot', version: '2.1.0' });
    assert.ok(r.mods.some((m) => m.name === 'orrery' && m.version === '1.0.0'));
  } finally {
    await fh.close();
  }
});

test('compareVersions orders X.Y.Z as numbers', () => {
  assert.equal(compareVersions('2.1.24', '2.1.24'), 0);
  assert.equal(compareVersions('2.1.9', '2.1.24'), -1);
  assert.equal(compareVersions('2.2.0', '2.1.24'), 1);
});
