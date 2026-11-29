// Factorio saves built by hand, for the tests that read them (`save-check.test.ts`, `save-upload.test.ts`,
// `save-info.test.ts`, `saves-restore.test.ts`): a zip of stored or deflated entries (`zip`), a `level.dat0` with the
// version's four u16s, a mod list in Factorio's encoding as checked on real 2.1.24 saves, and filler (`level`), a save
// of three entries (`save`), and `check`, `checkSave` on bytes written to a file.
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { deflateSync } from 'node:zlib';
import { checkSave } from '../src/save-check.ts';

export type Entry = { name: string; data?: Buffer; mode?: number; method?: 0 | 8 };
/** A mod as a save lists it; `crc` its u32 (0x12345678 unless given). */
export type ListedMod = { name: string; version: string; crc?: number };

/** A zip built by hand (stored or deflated entries), as Factorio's saves are: enough for `checkSave`. */
export function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const raw = e.data ?? Buffer.alloc(0);
    const method = e.method ?? 0;
    const data = method === 8 ? deflateSync(raw, { level: 1 }).subarray(2, -4) : raw; // raw deflate: no zlib header or Adler
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** Factorio's optimized uint: one byte, or 0xFF then a u32 LE. */
export function optUint(n: number): Buffer {
  if (n < 0xff) return Buffer.from([n]);
  const b = Buffer.alloc(5, 0xff);
  b.writeUInt32LE(n, 1);
  return b;
}

/** Factorio's optimized u16: one byte, or 0xFF then a u16 LE. */
function optU16(n: number): Buffer {
  if (n < 0xff) return Buffer.from([n]);
  const b = Buffer.alloc(3, 0xff);
  b.writeUInt16LE(n, 1);
  return b;
}

/** A mod list as `level.dat0` holds it: the count, then per mod its name, version and CRC. */
export function modList(mods: ListedMod[]): Buffer {
  const parts = [optUint(mods.length)];
  for (const m of mods) {
    const name = Buffer.from(m.name);
    const crc = Buffer.alloc(4);
    crc.writeUInt32LE(m.crc ?? 0x12345678);
    parts.push(optUint(name.length), name, ...m.version.split('.').map((n) => optU16(Number(n))), crc);
  }
  return Buffer.concat(parts);
}

/**
 * The inflated `level.dat0`: the version's four u16s, scenario fields like a real save's (with the `\x04base\x01\x00\x00`
 * one that must not pass for the list), `between` (bytes before the list), the list when given (`list`: raw bytes
 * instead, to cut or break one), then filler.
 */
export function header(version: string, o: { mods?: ListedMod[]; list?: Buffer; between?: Buffer; filler?: number } = {}): Buffer {
  const head = Buffer.alloc(8);
  version.split('.').forEach((n, i) => head.writeUInt16LE(Number(n), i * 2));
  head.writeUInt16LE(1, 6);
  const scenario = Buffer.concat([optUint(8), Buffer.from('freeplay'), Buffer.from('\x04base\x01\x00\x00', 'latin1'), Buffer.alloc(6)]);
  const list = o.list ?? (o.mods ? modList(o.mods) : Buffer.alloc(0));
  return Buffer.concat([head, scenario, o.between ?? Buffer.alloc(0), list, Buffer.alloc(o.filler ?? 200_000, 7)]);
}

/** `level.dat0` as Factorio writes it: a zlib stream of `header`. */
export const level = (version: string, o: Parameters<typeof header>[1] = {}): Buffer => deflateSync(header(version, o));

/** A save of three entries in one top folder, its `level.dat0` stored (0) or deflated (8) in the zip. */
export const save = (version = '2.1.24', top = 'w', method: 0 | 8 = 0, o: Parameters<typeof header>[1] = {}) =>
  zip([
    { name: `${top}/level-init.dat`, data: Buffer.from('init') },
    { name: `${top}/control.lua`, data: Buffer.from('-- freeplay') },
    { name: `${top}/level.dat0`, data: level(version, o), method },
  ]);

/** `checkSave` on `bytes`, written to a file of a folder removed after the test. */
export async function check(t: TestContext, bytes: Buffer) {
  const dir = await mkdtemp(join(tmpdir(), 'save-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'x.zip'), bytes);
  const fh = await open(join(dir, 'x.zip'));
  try {
    return await checkSave(fh, bytes.length);
  } finally {
    await fh.close();
  }
}
