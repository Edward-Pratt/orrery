// A save copied within `saves/`: a game update's copy for its rollback (`keep`), and the copying a restore
// (`saves-restore.ts`) shares. `CopyCtx` is what both take from `Saves`, which they read live. `keepSave(name, from)`:
// a game update's copy of a listed save for its rollback, `orrery-pre-update-<from>-<time>.zip` (the next second while
// that name is taken: `freeName`), written through `.<copy>.partial` (`copyIn`), byte for byte, its time 2 s before
// `name`'s (so `--start-server-load-latest` loads `name` itself and never the copy), held until `release`. `copyIn`:
// a copy from the source opened `O_NOFOLLOW`/`O_NONBLOCK` (`openPlain`), after `before` (given the open source), into
// the partial file (`O_CREAT`/`O_EXCL`; no `.zip`, so neither the list nor a start meanwhile takes half a file for a
// save), synced, its time set, `ready` checked, then linked to its name (never over a file: `link` fails if it exists)
// and the partial file removed, as it is on any failure. All of it in the folder opened once (`within`).
import { constants, link, open, readdir, unlink, type FileHandle } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { openPlain, type Plain } from './files.ts';
import { within } from './saves-folder.ts';
import { NEWER_MS, stamp, type SavesMsg, type SavesOptions } from './saves-rules.ts';
import { printable } from './wire.ts';

/** What a restore and a `keep` take from `Saves`: its options, its holds, and its own methods. */
export type CopyCtx = {
  o: Required<SavesOptions>;
  held: ReadonlySet<string>;
  list(): Promise<SavesMsg>;
  prune(): Promise<void>;
  refresh(): Promise<void>;
  hold(name: string): void;
  release(name: string): void;
};

/**
 * A game update's copy of the listed save `name` (the newest, as the stop left it) for its rollback:
 * `orrery-pre-update-<from>-<time>.zip` (a later second if that name is taken), held from pruning until `release`,
 * byte for byte, its time 2 s before `name`'s. So `--start-server-load-latest` loads `name` itself, which the new
 * release may write as it stops, and never the copy: a rollback restores what the old release saved. Written as
 * `.<copy>.partial` and linked to its name like a restore's copy (never over a file); resolves with its name.
 */
export async function keepSave(ctx: CopyCtx, name: string, from: string): Promise<string> {
  if (!/^\d+\.\d+\.\d+$/.test(from)) throw new Error(`${JSON.stringify(from)} is not a version`);
  if (!(await ctx.list()).saves.some((s) => s.name === name)) throw new Error(`${name} is not a listed save`);
  const copy = await within(ctx.o.dir, async (base) => {
    const copy = await freeName(ctx, base, (time) => `orrery-pre-update-${from}-${time}.zip`);
    ctx.hold(copy);
    try {
      await copyIn(base, name, copy, (src) => new Date(src.mtimeMs - NEWER_MS));
    } catch (err) {
      ctx.release(copy);
      throw err;
    }
    return copy;
  });
  console.log(`[saves] kept ${printable(name)} as ${copy} for a rollback`);
  await ctx.refresh();
  return copy;
}

/** `make(<time>)` for now, or the next second free in `base` (no file, partial file or held name there). */
export async function freeName(ctx: CopyCtx, base: string, make: (time: string) => string): Promise<string> {
  const taken = new Set(await readdir(base));
  let at = ctx.o.now();
  let name = make(stamp(at));
  while (taken.has(name) || taken.has(`.${name}.partial`) || ctx.held.has(name)) name = make(stamp((at += 1000)));
  return name;
}

/** What `copyIn` runs around the copy: `before` with the source open, `ready` just before the link. */
export type CopyHooks = { before?: (src: Plain) => Promise<void>; ready?: () => Promise<void> };

/**
 * Copies `name` in the folder `base` to `copy` through `.<copy>.partial` (`before` first, given the open source; then
 * created `O_EXCL`, synced, its time `mtime`, then `ready` checked and linked to `copy`, which fails if that exists);
 * the partial file is always removed.
 */
export async function copyIn(base: string, name: string, copy: string, mtime: (src: Stats) => Date | Promise<Date>, hooks: CopyHooks = {}): Promise<void> {
  const partial = `.${copy}.partial`;
  const src = await openPlain(`${base}/${name}`);
  if (!src) throw new Error(`${name} is not a regular file`);
  let out: FileHandle | undefined;
  try {
    await hooks.before?.(src);
    out = await open(`${base}/${partial}`, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644).catch((err: NodeJS.ErrnoException) => {
      throw err.code === 'EEXIST' ? new Error(`${partial} exists already: another copy is writing it`) : err;
    });
    const buf = Buffer.allocUnsafe(1024 * 1024);
    for (let pos = 0; ; ) {
      const { bytesRead } = await src.fh.read(buf, 0, buf.length, pos);
      if (bytesRead === 0) break;
      for (let done = 0; done < bytesRead; ) done += (await out.write(buf, done, bytesRead - done, pos + done)).bytesWritten;
      pos += bytesRead;
    }
    await out.sync();
    const at = await mtime(src.st);
    await out.utimes(at, at); // kept through the link: the same file
    await hooks.ready?.();
    await link(`${base}/${partial}`, `${base}/${copy}`).catch((err: NodeJS.ErrnoException) => {
      throw err.code === 'EEXIST' ? new Error(`${copy} exists already: nothing was overwritten`) : err;
    });
  } finally {
    await out?.close();
    await src.fh.close();
    if (out) await unlink(`${base}/${partial}`).catch(() => {}); // only the partial file this call created
  }
}
