// The mod list in a save's inflated `level.dat0` head (`save-check.ts`'s `checkSave` calls it), as checked on real
// 2.1.24 and 2.0.77 saves: after the version and the scenario fields comes a count, then per mod its name, its
// version and a CRC. Numbers are Factorio's "optimized" ones: a count or a name's length one byte, or 0xFF then a u32
// LE; each of a version's three parts one byte, or 0xFF then a u16 LE; the CRC a u32 LE.
//
// `modsIn(data, major, minor, patch)`: the list found by its first mod being `base` at the header's own version (the
// bytes `\x04base`, then the three parts equal to the header's: the scenario field `\x04base\x01\x00\x00` earlier on
// can't match), its count just before (one byte 1..254, or 0xFF and a u32 of at least 255), then read in order,
// bounded by `data`. Null when no such list is found, its count is over `LIMITS.mods`, or the read runs off the end or
// gives a name that isn't a mod portal name (`MOD_NAME`, 1 to 100 characters): never a guess. The names are
// untrusted: they drive refusals and display only, never a path.
import type { FactorioMod } from '../../hub/src/types.ts';
import { MOD_NAME } from './update-checks.ts';
import { LIMITS } from './wire.ts';

const BASE = Buffer.from('\x04base', 'latin1');
/** A mod portal name's most characters. */
const NAME_MAX = 100;

/** Reads `data` from a position on; every read past the end throws `End`. */
class Cursor {
  data: Buffer;
  pos: number;
  constructor(data: Buffer, pos: number) {
    this.data = data;
    this.pos = pos;
  }
  #need(n: number): void {
    if (this.pos + n > this.data.length) throw new End();
  }
  u8(): number {
    this.#need(1);
    return this.data[this.pos++]!;
  }
  u16(): number {
    this.#need(2);
    const v = this.data.readUInt16LE(this.pos);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.#need(4);
    const v = this.data.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }
  /** An optimized uint: one byte, or 0xFF then a u32. */
  count(): number {
    const b = this.u8();
    return b === 0xff ? this.u32() : b;
  }
  /** An optimized u16: one byte, or 0xFF then a u16. */
  part(): number {
    const b = this.u8();
    return b === 0xff ? this.u16() : b;
  }
  bytes(n: number): Buffer {
    this.#need(n);
    const b = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }
}

class End extends Error {}

/** The count before the mod list's first entry at `at`: one byte 1..254, or 0xFF and a u32 of at least 255; null if neither. */
function countBefore(data: Buffer, at: number): number | null {
  const b = data[at - 1];
  if (b === undefined) return null;
  if (b !== 0 && b !== 0xff) return b;
  if (b === 0 && at >= 5 && data[at - 5] === 0xff) {
    const n = data.readUInt32LE(at - 4);
    return n >= 0xff ? n : null;
  }
  return null;
}

/** The mods a save was made with, from its inflated `level.dat0` head; null when they can't be read for sure. */
export function modsIn(data: Buffer, major: number, minor: number, patch: number): FactorioMod[] | null {
  for (let at = data.indexOf(BASE, 8); at >= 0; at = data.indexOf(BASE, at + 1)) {
    const c = new Cursor(data, at + BASE.length);
    try {
      if (c.part() !== major || c.part() !== minor || c.part() !== patch) continue;
    } catch {
      return null; // `\x04base` at the very end: the list (if this is it) is cut short
    }
    const count = countBefore(data, at);
    if (count === null) continue;
    return count > LIMITS.mods ? null : readList(new Cursor(data, at), count);
  }
  return null;
}

function readList(c: Cursor, count: number): FactorioMod[] | null {
  const mods: FactorioMod[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const length = c.count();
      if (length < 1 || length > NAME_MAX) return null;
      const name = c.bytes(length).toString('utf8');
      if (!MOD_NAME.test(name) || name.length > NAME_MAX) return null;
      const version = `${c.part()}.${c.part()}.${c.part()}`;
      c.u32(); // the CRC
      mods.push({ name, version });
    }
  } catch (err) {
    if (err instanceof End) return null;
    throw err;
  }
  return mods;
}
