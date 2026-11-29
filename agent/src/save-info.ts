// A listed save's header against what the server runs: the hub's `saveInfo` (asked before a restore stops anything),
// and the checks of a requested restore (`saves-restore.ts`). The header is untrusted (a container-written file): it
// drives refusals and display only, never a path.
//
// `headerOf(ctx, name)`: only a name in the agent's own listing, opened through the saves folder (`within`, then
// `openPlain`) and checked (`checkSave`). `judge(header, installed)`: `SaveInfo`, `missing` the save's mod names the
// server doesn't run (none when either list is unknown), `refusal` "made with Factorio X, newer than this server's Y"
// (`newer`; null when the installed version is unknown). `saveInfo`: both, an unreadable save rejected with the
// check's reason. `installedNow`: the latest `installed` (the running server's own `/orrery-status`); without one,
// `current`'s release (`Updates.release`) and the names `mods/mod-list.json` enables (`readModList`, read without
// following a link; an empty or unreadable list is unknown).
import type { SaveInfo } from '../../hub/src/types.ts';
import { openPlain } from './files.ts';
import { checkSave, compareVersions, type SaveCheck } from './save-check.ts';
import { within } from './saves-folder.ts';
import type { Installed, SavesMsg, SavesOptions } from './saves-rules.ts';
import { VERSION, type InstalledMsg } from './update-checks.ts';
import { readModList } from './update-prepare.ts';
import { LIMITS, cut } from './wire.ts';

/** A readable header: `checkSave`'s ok answer. */
export type Header = Extract<SaveCheck, { ok: true }>;
/** What `headerOf` and `saveInfo` read of `Saves`. */
export type InfoCtx = { o: Required<SavesOptions>; list(): Promise<SavesMsg> };

/** The refusal for a save made with a newer Factorio than the one installed. */
export const newer = (version: string, installed: string) => `made with Factorio ${version}, newer than this server's ${installed}`;

/** The listed save `name`'s header, read from the file opened through the saves folder. */
export async function headerOf(ctx: InfoCtx, name: string): Promise<SaveCheck> {
  if (!(await ctx.list()).saves.some((s) => s.name === name)) throw new Error(`${name} is not a listed save`);
  return within(ctx.o.dir, async (base) => {
    const file = await openPlain(`${base}/${name}`);
    if (!file) throw new Error(`${name} is not a regular file`);
    try {
      return await checkSave(file.fh, file.st.size);
    } finally {
      await file.fh.close();
    }
  });
}

/** The header against what the server runs. */
export function judge(h: Header, installed: Installed): SaveInfo {
  const have = installed.mods ? new Set(installed.mods) : null;
  const missing = h.mods && have ? [...new Set(h.mods.map((m) => m.name).filter((n) => !have.has(n)))] : [];
  const refusal = installed.factorio && compareVersions(h.version, installed.factorio) > 0 ? cut(newer(h.version, installed.factorio), LIMITS.detail) : null;
  return { version: h.version, mods: h.mods, missing, refusal };
}

/** The hub's `saveInfo`: a listed save's version and mods, what of them the server lacks, and a refusal. */
export async function saveInfo(ctx: InfoCtx, name: string): Promise<SaveInfo> {
  const h = await headerOf(ctx, name);
  if (!h.ok) throw new Error(h.reason);
  return judge(h, await ctx.o.installed());
}

/** What the server runs: the latest `installed`, else `current`'s release and `mods/mod-list.json`'s enabled names. */
export async function installedNow(latest: InstalledMsg | null, release: () => Promise<string | null>, data: string): Promise<Installed> {
  const known = latest && VERSION.test(latest.factorio) ? latest.factorio : null;
  const factorio = known ?? (await release().catch(() => null));
  let mods = latest && latest.mods.length > 0 ? latest.mods.map((m) => m.name) : null;
  if (!mods) {
    const list = await readModList(data).catch(() => null);
    const on = list ? [...list].filter(([, enabled]) => enabled).map(([name]) => name) : [];
    mods = on.length > 0 ? on : null;
  }
  return { factorio, mods };
}
