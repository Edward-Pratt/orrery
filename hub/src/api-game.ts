// A factorio server's game settings, game updates, the catalog, the mod browser and the Import mod list's check: part
// of the HTTP API's types, which `api.ts` re-exports for the dashboard (type-only). Pure types: it imports only pure
// type files, so `tsconfig.api.json` compiles it without Node's types.

import type { FactorioMod, GameSettingsReport, GameSettingsValues, PackStepState } from './types.ts';
import type { PackUpdateRow } from './api-packs.ts';

/**
 * Game settings (a factorio server only; others 404): its `server-settings.json` and admins, as its Agent reads and
 * writes them. The routes are registered before the online check, so they answer for a stopped server too.
 */
/**
 * `GET /api/servers/:id/settings`: the Agent's latest report (`GameSettingsReport`; `settings` null and nothing else
 * before its first, or while the file can't be read: `problem` says why), and why Save is refused now (`blocked`,
 * null: it can).
 */
export type GameSettingsState = GameSettingsReport & { blocked: string | null };
/**
 * `PUT /api/servers/:id/settings`: every value and the admins; `game_password` left out keeps it, null removes it.
 * 400 for bad input (the reason names the field, never a value), 409 while `blocked`, 502 when the Agent refuses it.
 */
export type GameSettingsRequest = Omit<GameSettingsValues, 'game_password_set'> & { game_password?: string | null; admins: string[] };
/** What applied at once, and what waits for the next restart, by their keys. */
export type GameSettingsAnswer = { applied: string[]; pending: string[] };

/**
 * Game updates (a factorio server only; others 404): moving it to another Factorio version or set of mods, with the
 * Pack update's steps (`PackStepState`, the `packUpdate*` notices) and history rows (`PackUpdateRow`: `from` and `to`
 * like "2.1.24 · 5 mods", the mod changes in `changes`). The routes are registered before the online check, so they
 * answer for a stopped server too. Actions are audited as the user.
 */
/**
 * `GET /api/servers/:id/game`: what the server runs (`installed`, as its Agent last reported it: the Factorio version
 * and every enabled mod, `base` and the game's own included; null until it has), the history (newest first), the
 * running update, and why an update can't start now (`blocked`, null: it can).
 */
export type GameState = {
  installed: { factorio: string; mods: FactorioMod[] } | null;
  history: PackUpdateRow[];
  running: RunningGameUpdate | null;
  blocked: string | null;
};
/** The game update running now: from and to (as in its history row), who started it, every step in order; `cancellable` before the swap. */
export type RunningGameUpdate = { id: number; from: string; to: string; by: string; started: number; steps: PackStepState[]; cancellable: boolean };
/** A mod picked for a game update by its portal name: a version, or null for the newest that fits the Factorio version. */
export type GameModPick = { name: string; version: string | null };
/**
 * `POST /api/servers/:id/game/catalog` and `POST …/game/update`: the Factorio version to run and the portal mods to
 * have (the game's own mods, like `base`, come with it). A mod left out is removed.
 */
export type GameUpdateRequest = { factorio: string; mods: GameModPick[] };
/** A Factorio release on offer: the latest headless one of each channel; one on both is listed once, as stable. */
export type FactorioRelease = { version: string; channel: 'stable' | 'experimental' };
/**
 * A mod as the catalog resolved it: its title, the version it picked, every release that fits the Factorio version
 * (newest first), and the mod whose required dependency added it (`requiredBy`, null: picked).
 */
export type CatalogMod = { name: string; title: string; version: string; releases: string[]; requiredBy: string | null };
/** A dependency the catalog can't meet: the mod that has it, the dependency as the portal writes it ("flib >= 0.16"), and why. */
export type UnresolvedDependency = { mod: string; dependency: string; reason: string };
/**
 * The answer to `POST /api/servers/:id/game/catalog`: the Factorio releases on offer (one on both channels listed
 * once, as stable), the picked mods with every
 * required dependency resolved transitively (honouring `base` limits and `!` incompatibilities; optional ones left
 * out), what it can't resolve (an update can't start while any remain) and what the update would change ("Added:
 * flib 0.16.2"). 404 for a picked mod the portal doesn't have, 502 if the portal can't be read.
 */
export type GameCatalog = { versions: FactorioRelease[]; mods: CatalogMod[]; unresolved: UnresolvedDependency[]; changes: string[] };
/**
 * `POST /api/servers/:id/game/update` (a `GameUpdateRequest`): starts a game update, answered 202 with its history
 * row's `id`; steps follow as `packUpdateStep` notices, the end as `packUpdateFinished`. 400 for bad input, 409 with
 * unresolved dependencies, nothing to change, its Agent not connected, or while an update, a restore, an Agent deploy
 * or a countdown runs on the server. `POST …/game/update/cancel`: only before the swap (else 409).
 */
export type GameUpdateAnswer = { id: number };
/** How the mod browser sorts: most downloaded first, newest release first, or by name (the title it shows, case aside). */
export type PortalSort = 'downloads' | 'updated' | 'name';
/** A portal category: its id (`mod-packs`) and title ("Mod packs"). */
export type PortalCategory = { id: string; title: string };
/**
 * A mod on the portal as the browser shows it: name, title, owner, summary (plain text, cut), downloads, its newest
 * release for the line (`version`, `updated` epoch ms or null), category id or null, whether it needs Space Age, and
 * its portal page (built by the hub). Every string is the portal's, checked and cut by the hub: show it as text.
 */
export type PortalListing = {
  name: string;
  title: string;
  owner: string;
  summary: string;
  downloads: number;
  version: string;
  updated: number | null;
  category: string | null;
  spaceAge: boolean;
  page: string;
};
/**
 * `GET /api/servers/:id/game/mods?factorio=&q=&category=&sort=&page=`: one page (24) of the portal's mods for the
 * Factorio version's line, deprecated ones left out, with how many match and the categories to filter by. 400 for a
 * bad parameter, 502 if the portal can't be read. `GET …/game/mods/:name/thumbnail`: the mod's thumbnail, a PNG
 * (404 when it has none).
 */
export type ModBrowse = { line: string; total: number; mods: PortalListing[]; categories: PortalCategory[] };
/**
 * `POST /api/servers/:id/game/check`: the Import mod list's question, before anything is picked: does the portal have
 * these mods (by name, at most 500, none the game's own or given twice) for the Factorio version's line?
 */
export type ModCheckRequest = { factorio: string; names: string[] };
/**
 * One name's answer: `fits` (the portal has a release for the line: `latest` is the newest, `title` its title),
 * `noRelease` (on the portal, none for the line), `missing` (the portal has no such mod) or `unchecked` (not in the
 * line's list, and past the hub's cap on reading mods one by one: add it by name to find out). Titles are the portal's,
 * checked and cut: show them as text.
 */
export type ModCheck = { name: string; found: 'fits' | 'noRelease' | 'missing' | 'unchecked'; title: string | null; latest: string | null };
/** The answer to `POST …/game/check`: the line asked about and each name's `ModCheck`, in the order asked. 400 for a bad body, 502 if the portal can't be read. */
export type ModCheckAnswer = { line: string; mods: ModCheck[] };
