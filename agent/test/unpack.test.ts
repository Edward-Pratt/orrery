// The Agent's tar reader (`unpack.ts`, `unpack-tar.ts`) on small crafted archives, fed in odd-sized chunks: a pax
// `size` overriding the header's (and a malformed one refused), a GNU long link (`K`) kept inside and refused leading
// out, a long name or pax header over 1 MiB refused, and the caps on bytes unpacked and on entries. The path and link
// refusals are `update-checks.test.ts`'s.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Refused, unpack } from '../src/unpack.ts';
import { tar, type Entry } from './fake-release.ts';

/** An archive's bytes in 700-byte chunks: headers split across chunks, as a pipe delivers them. */
const chunks = (b: Buffer) =>
  (async function* () {
    for (let i = 0; i < b.length; i += 700) yield b.subarray(i, i + 700);
  })();

async function folder(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'orrery-unpack-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let n = 0;
  /** Unpacks `factorio/` and `entries` into a fresh target; resolves with it. */
  const into = async (entries: Entry[], maxBytes?: number, maxEntries?: number) => {
    const target = join(dir, `t${n++}`);
    await mkdir(target);
    await unpack(chunks(tar([{ name: 'factorio/' }, ...entries])), target, 1, maxBytes, maxEntries);
    return target;
  };
  return { dir, into };
}

test("a pax size overrides the header's; a malformed one is refused", async (t) => {
  const { into } = await folder(t);
  const target = await into([{ name: 'factorio/short', data: 'abcde', pax: { size: '3' } }, { name: 'factorio/after', data: 'next' }]);
  assert.equal(await readFile(join(target, 'short'), 'utf8'), 'abc');
  assert.equal(await readFile(join(target, 'after'), 'utf8'), 'next', 'the entry after it read from the right place');
  for (const size of ['x', '-1', '1.5']) {
    await assert.rejects(into([{ name: 'factorio/bad', data: 'abc', pax: { size } }]), /factorio\/bad has a malformed size/, size);
  }
});

test('a GNU long link (K) is kept inside the release, and refused when it leads out', async (t) => {
  const { into } = await folder(t);
  const deep = `${'d'.repeat(60)}/${'e'.repeat(60)}`;
  const target = await into([{ name: `factorio/${deep}/`, type: '5' }, { name: `factorio/${deep}/f`, data: 'x' }, { name: 'factorio/link', type: '2', link: `${deep}/f` }]);
  assert.equal(await readlink(join(target, 'link')), `${deep}/f`);
  assert.equal(await readFile(join(target, 'link'), 'utf8'), 'x');
  const out = `${'../'.repeat(40)}etc/passwd`;
  await assert.rejects(into([{ name: 'factorio/out', type: '2', link: out }]), /leads out of the release/);
});

test('a GNU long name or a pax header over 1 MiB is refused before it is read', async (t) => {
  const { into } = await folder(t);
  await assert.rejects(into([{ name: `factorio/${'n'.repeat(1024 * 1024)}`, data: 'x' }]), /an archive header over 1 MiB/);
  await assert.rejects(into([{ name: 'factorio/p', data: 'x', pax: { comment: 'c'.repeat(1024 * 1024) } }]), /an archive header over 1 MiB/);
});

test('the bytes unpacked and the entries are capped: one over either refuses the release', async (t) => {
  const { into } = await folder(t);
  const files = (n: number) => Array.from({ length: n }, (_, i): Entry => ({ name: `factorio/f${i}`, data: '1234567890' }));
  await into(files(3), 30); // exactly at the byte cap
  await assert.rejects(into(files(3), 29), /it unpacks to over 29 bytes/);
  await into(files(3), undefined, 4); // factorio/ and three files
  await assert.rejects(into(files(4), undefined, 4), (err) => err instanceof Refused && /over 4 entries/.test(err.message));
});
