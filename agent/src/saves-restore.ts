// A restore: a listed save copied as the newest, which the next start loads (`Saves.restore`, through `CopyCtx`).
// `restoreSave(name, request?)`: only a listed name, only while a fresh `systemctl show` says inactive or failed;
// copied (`copyIn`) from the source opened `O_NOFOLLOW`/`O_NONBLOCK` as `restored-<time>-<name>` (`name` without the
// `restored-<time>-` prefixes of earlier restores, so chained ones never outgrow a file name) through
// `.restored-<time>-<name>.partial`, synced and its time set 2 s past every other file's (or now if later), so
// `--start-server-load-latest` loads it next; then `systemctl show` again, refused ("the server started during the
// restore") unless still inactive or failed, since that start loaded the old world; then linked to its name (never
// over a file) and pruned and listed.
//
// The hub's restore (`request`, with its `dropMods`: none from an older hub) does more; a game update's rollback and
// the first-boot check (no `request`) restore as before. With the source open, its header (`checkSave`, the very
// file copied) is judged against what the server runs (`judge`, `save-info.ts`): refused when made with a newer
// Factorio (`newer`), or when the mods it holds that the server lacks are not exactly `dropMods` ("needs mods this
// server lacks: foo, bar"; `modsRefusal`). A header that can't be read skips both checks, a mod list that can't be
// read the mods check, each logged: a restore that worked before never starts failing on them. Then, before the copy,
// the pre-restore save: the newest listed save (what the next start would load without the restore; none when that
// is `name` itself, which stays) copied byte for byte as `orrery-pre-restore-<time>.zip` (the next second while
// taken), through `.<copy>.partial`, its time 2 s before its source's so it never loads unasked. Once the copy has its
// name, `restored` arms the restore's start gate for it (`RestoreGate.arm`) before the restore resolves.
import { lstat, readdir } from 'node:fs/promises';
import type { Plain } from './files.ts';
import { checkSave } from './save-check.ts';
import { judge } from './save-info.ts';
import { copyIn, freeName, type CopyCtx } from './saves-copy.ts';
import { within } from './saves-folder.ts';
import { NEWER_MS, RESTORED, isStopped, stamp } from './saves-rules.ts';
import { LIMITS, cut, printable } from './wire.ts';

/** The hub's restore: the save's mods the server lacks that it may drop. */
export type RestoreRequest = { dropMods: string[] };

/**
 * Copies the listed save `name` to `restored-<time>-<name>`, newer than every other file by 2 s, which the next start
 * loads. Refused unless the unit is stopped now (inactive or failed), for a name not listed, a file that is not a
 * regular one (a symlink swapped in), an existing copy's name (nothing is ever overwritten), and, for the hub's
 * `request`, by the header's checks. Just before the link the unit is read again: if it started meanwhile, that start
 * loaded the old world, whose next save would be newer than the copy, so the restore is refused.
 */
export async function restoreSave(ctx: CopyCtx, name: string, request?: RestoreRequest): Promise<void> {
  const unit = await ctx.o.unit();
  if (!isStopped(unit)) throw new Error(`the server is ${unit.active || 'in an unknown state'}: stop it first`);
  const listed = (await ctx.list()).saves;
  if (!listed.some((s) => s.name === name)) throw new Error(`${name} is not a listed save`);
  const copy = `restored-${stamp(ctx.o.now())}-${name.replace(RESTORED, '')}`;
  await within(ctx.o.dir, async (base) => {
    const newest = async () => {
      let newest = 0;
      for (const other of await readdir(base)) {
        if (other === `.${copy}.partial`) continue;
        const st = await lstat(`${base}/${other}`).catch(() => null);
        if (st) newest = Math.max(newest, st.mtimeMs);
      }
      return new Date(Math.max(ctx.o.now(), newest + NEWER_MS));
    };
    const before = request
      ? async (src: Plain) => {
          await checks(ctx, name, src, request.dropMods);
          const current = listed[0]!.name; // newest first: what the next start would load without the restore
          if (current !== name) await preRestore(ctx, base, current);
        }
      : undefined;
    const ready = async () => {
      const now = await ctx.o.unit();
      if (!isStopped(now)) throw new Error(`the server started during the restore (it is ${now.active || 'in an unknown state'}): nothing was restored`);
    };
    await copyIn(base, name, copy, newest, { before, ready });
  });
  console.log(`[saves] restored ${printable(name)} as ${printable(copy)}: the next start loads it`);
  if (request) await ctx.o.restored(copy);
  await ctx.prune();
  await ctx.refresh();
}

/** The hub's checks of the save being restored, from its open file. */
async function checks(ctx: CopyCtx, name: string, src: Plain, dropMods: string[]): Promise<void> {
  const h = await checkSave(src.fh, src.st.size);
  if (!h.ok) return console.log(`[saves] ${printable(name)}'s header can't be read (${h.reason}): restoring it without the version and mods checks`);
  const info = judge(h, await ctx.o.installed());
  if (info.refusal) throw new Error(info.refusal);
  if (h.mods === null) return console.log(`[saves] ${printable(name)}'s mod list can't be read: restoring it without the mods check`);
  const why = modsRefusal(info.missing, dropMods);
  if (why) throw new Error(why);
  if (info.missing.length > 0) console.log(`[saves] ${printable(name)}: dropping the mods this server lacks, as asked: ${info.missing.join(', ')}`);
}

/** Why the save's `missing` mods refuse a restore that drops `dropMods`; null when they are exactly those. */
export function modsRefusal(missing: string[], dropMods: string[]): string | null {
  const drop = new Set(dropMods);
  if (missing.length === drop.size && missing.every((m) => drop.has(m))) return null;
  const why = missing.some((m) => !drop.has(m))
    ? `needs mods this server lacks: ${missing.join(', ')}`
    : `the mods to drop (${[...drop].join(', ')}) are not the ones it lacks (${missing.join(', ') || 'none'})`;
  return cut(printable(why), LIMITS.detail);
}

/** The world the next start would load, `current`, kept as `orrery-pre-restore-<time>.zip`, 2 s older than it. */
async function preRestore(ctx: CopyCtx, base: string, current: string): Promise<void> {
  const kept = await freeName(ctx, base, (time) => `orrery-pre-restore-${time}.zip`);
  await copyIn(base, current, kept, (src) => new Date(src.mtimeMs - NEWER_MS));
  console.log(`[saves] kept ${printable(current)} as ${kept}: the world before the restore`);
}
