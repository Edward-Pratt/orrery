// Packs: the installed pack, Extras, Config edits, pending changes, updates, the Java runtime, uploads, Compare and
// Adopt: part of the HTTP API's types, which `api.ts` re-exports for the dashboard (type-only). Pure types: it imports
// only pure type files, so `tsconfig.api.json` compiles it without Node's types.

import type { PackOutcome, PackStepState } from './types.ts';

/**
 * Packs (only for a server with a folder, a linked service and a Mod token; others 404). Every path is relative to the
 * server's folder. Actions are audited as the user; `PackRefused` answers 400 (bad input), 404 or 409 (not now; Extras and Config edits change
 * only while no update runs).
 */
/** The installed pack, as its library entry recorded it: `source` is its URL, or the uploaded file's name; `how` it arrived. */
export type InstalledPack = {
  name: string;
  version: string;
  source: string;
  sha256: string;
  by: string;
  at: number;
  how: 'adopted' | 'updated' | 'installed';
};
/** How a file differs from what the last apply put on the server. */
export type PackChange = 'added' | 'replaced' | 'removed';
/**
 * A file the hub keeps for the server and lays over the pack on every update: at a new path, or replacing the pack's
 * file there (`replaces`). `removed` ones stay, struck through, until an apply. `change`: against the last apply.
 */
export type Extra = {
  id: number;
  target: string;
  sha256: string;
  label: string;
  note: string;
  by: string;
  at: number;
  removed: boolean;
  replaces: boolean;
  change: PackChange | null;
};
/**
 * A find-and-replace in one file, applied after the pack, the Extras and the Mod: `find` is a JavaScript regex (`gm`
 * flags), `replace` may use `$1`. `failedOn`: the version an update failed on because it matched nothing.
 */
export type ConfigEdit = { id: number; path: string; find: string; replace: string; note: string; by: string; at: number; failedOn: string | null };
/** A file the next apply changes: an Extra, or a file whose Config edits changed. */
export type PendingChange = { path: string; kind: 'extra' | 'edit'; change: PackChange };
/**
 * A pack update in the history: `changes` lists what an apply onto the same version changed (null: a version
 * update); `step` the one it was at; `backup` the pre-update backup's name; `log` its last lines (or why it failed).
 */
export type PackUpdateRow = {
  id: number;
  from: string;
  to: string;
  changes: string[] | null;
  by: string;
  started: number;
  finished: number | null;
  outcome: PackOutcome;
  step: PackStepState['step'];
  backup: string | null;
  log: string;
};
/** The update running now: where to (`name`, `version`), who started it, and every step in order. `cancellable`: in Prepare or the Stop countdown. */
export type RunningPackUpdate = {
  id: number;
  name: string;
  version: string;
  by: string;
  started: number;
  steps: PackStepState[];
  cancellable: boolean;
};
/** After an update rolled back: the version it tried, and the pre-update backup to restore (null: none recorded). */
export type PackRollback = { to: string; backup: string | null };
/**
 * `GET /api/servers/:id/pack`: the installed pack (null until adopted), the Kept paths (`server`: its `keep` list;
 * `builtIn`), the Extras, Config edits and pending changes, the history (newest first), the running update, the Mod's
 * jar in `mods/` (null: none), why an update can't start now (`blocked`, null: it can), and the rollback offer.
 */
export type PackState = {
  installed: InstalledPack | null;
  kept: { server: string[]; builtIn: string[] };
  extras: Extra[];
  edits: ConfigEdit[];
  pending: PendingChange[];
  history: PackUpdateRow[];
  running: RunningPackUpdate | null;
  mod: string | null;
  blocked: string | null;
  rolledBack: PackRollback | null;
  /** The files the installed pack itself ships (Kept paths left out), sorted: an Extra at one of them replaces it. */
  packFiles: string[];
  runtime: PackRuntime;
};
/**
 * The Java the server runs on: `name`, the runtime its link (`<root>/java/<server>`) points at, null for the host's own
 * `java`; `pending` until the server's next start after a change. `unitLines`: the two lines its unit needs before the
 * link means anything (null when it names the link already), shown instead of the selector.
 */
export type PackRuntime = { name: string | null; pending: boolean; unitLines: string[] | null };
/** `PUT /api/servers/:id/pack/runtime` (answers `PackState`): a runtime's name, or null for the host's own `java`. 404 unknown runtime. */
export type PackRuntimeRequest = { runtime: string | null };
/**
 * `POST /api/uploads` (`UploadRequest`, `size` at most 4 GiB) starts a chunked upload. `PUT /api/uploads/:upload?offset=<n>`
 * appends a raw `application/octet-stream` body of at most 64 MiB (the one exception to the JSON rule; Origin still
 * checked), only at `offset` = the bytes received so far: otherwise 409 with `UploadProgress`. `GET /api/uploads/:upload`
 * answers `UploadProgress`. Once `received` is `size`, `upload` names it in a source or an Extra, once; uploads are dropped
 * an hour after their last chunk, and cleared when the hub restarts.
 */
export type UploadRequest = { fileName: string; size: number };
export type UploadAnswer = { upload: string };
export type UploadProgress = { received: number };
/** A pack version from the library (`LibraryPack.id`): Compare, Adopt and updates never download anything. 404: no such entry. */
export type PackSource = { library: number };
/** A file in the Adopt report, with its size on the server. */
export type ReportFile = { path: string; size: number };
/**
 * `POST /api/servers/:id/pack/compare` (a `PackSource`; 409 once adopted): how the server
 * folder compares with the pack. `matching` files are the same; `mod` is the Mod's jar; `notInPack` files under
 * `mods/` and `config/` the pack lacks; `different` pack files changed on the server. Kept paths are left out. Held
 * for an hour for `POST …/pack/adopt`.
 */
export type CompareReport = { name: string; version: string; matching: number; mod: string[]; notInPack: ReportFile[]; different: ReportFile[] };
/** `POST /api/servers/:id/pack/adopt`: the report's paths to keep as Extras. Answers `PackState`; changes nothing on disk. */
export type AdoptRequest = { keep: string[] };
/** `POST /api/servers/:id/pack/extras` (answers `PackState`): an upload put at `target`. `PUT …/extras/:id` takes any of upload, label and note. */
export type ExtraRequest = { upload: string; target: string; label?: string; note?: string };
export type ExtraUpdate = { upload?: string; label?: string; note?: string };
/** `POST /api/servers/:id/pack/edits` and `PUT …/edits/:id` (answers `PackState`). An invalid regex is 400. */
export type EditRequest = { path: string; find: string; replace: string; note?: string };
/** `POST /api/servers/:id/pack/edits/preview`: how many lines of the file on the server now `find` matches in (404: no such file). */
export type EditPreviewRequest = { path: string; find: string };
export type EditPreview = { matches: number };
/**
 * `POST /api/servers/:id/pack/update`: a new pack, or `{ pending: true }` to apply the changes pending onto the
 * installed one. Answers 202 with the history row's `id`; steps follow as `packUpdateStep` notices, the end as
 * `packUpdateFinished`. 409 while offline, without a pack, with nothing to change, or while an update, a restore,
 * a Mod deploy or a countdown runs on the server. `POST …/pack/update/cancel`: only in Prepare or the Stop countdown (else 409).
 */
export type PackUpdateRequest = PackSource | { pending: true };
export type PackUpdateAnswer = { id: number };
