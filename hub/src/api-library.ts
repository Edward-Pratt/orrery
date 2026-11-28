// The Pack library (pack versions and Java runtimes) and New server: part of the HTTP API's types, which `api.ts` re-
// exports for the dashboard (type-only). Pure types: it imports only pure type files, so `tsconfig.api.json` compiles
// it without Node's types.


/**
 * The Pack library (only with systemd and Minecraft): one per Environment. A pack version, by name and version, with
 * its Minecraft version and loader, its zip's size and sha256, where it came from (a URL, or the uploaded file's
 * name), who added it and when, and the servers using it (`usedBy`: ids, whose pack is it or whose running update installs it).
 */
export type LibraryPack = {
  id: number;
  name: string;
  version: string;
  mc: string;
  loader: string;
  sha256: string;
  size: number;
  source: string;
  by: string;
  at: number;
  usedBy: string[];
};
/** The add running now (one at a time): `add` matches its `libraryAdd` events, `detail` is its latest progress. */
export type RunningLibraryAdd = { add: number; kind: 'pack' | 'runtime'; name: string; version: string; by: string; started: number; detail: string };
/**
 * A Java runtime (a Temurin JDK, in `<root>/runtimes/<name>/`): `name` is `temurin-<build>` ("temurin-21.0.8+9"),
 * `label` "Temurin 21.0.8+9", `feature` its Java version, `size` its download's, and the servers whose Java link
 * points at it.
 */
export type LibraryRuntime = { name: string; label: string; feature: number; size: number; sha256: string; by: string; at: number; usedBy: string[] };
/** `GET /api/library`: the packs, newest first, and the running add. */
export type LibraryState = { packs: LibraryPack[]; runtimes: LibraryRuntime[]; running: RunningLibraryAdd | null };
/**
 * `POST /api/library/runtimes`: adds the latest GA Temurin JDK of a Java version (8, 17, 21 or 25) for this host from
 * Adoptium, in the background like a pack add (one add of either kind at a time; its `libraryAdd` events have `id`
 * `runtimes`, name `Temurin`, version the Java version). It's checked against Adoptium's sha256 and counted as
 * installed only once `bin/java -version` runs here; the same build again finishes ok as "already installed".
 * `DELETE /api/library/runtimes/:name`: 404 unknown, 409 while a server's Java link points at it (naming them).
 */
export type RuntimeAddRequest = { feature: 8 | 17 | 21 | 25 };
/**
 * `POST /api/library/packs`: adds a pack version from an `https:` URL or a finished upload, in the background. `mc`
 * and `loader` (`forge` or `fabric`) left blank are read from the zip's Forge jar, or its Fabric API in `mods/`
 * (`minecraft_server.<mc>.jar` gives only `mc`); the add fails if they can't be. Name, version and `mc`: at most 100 characters. Answers 202 with the add's
 * number; progress and the end follow as `libraryAdd` events (`target` `library`). 409 while an add runs, and for an
 * upload whose file, or name and version, is in the library already (a URL's only once downloaded: an add of the same
 * file under the same name and version finishes ok, saying so; the other duplicates fail). `POST /api/library/cancel`
 * stops the running add (409 when none, or once it is being stored); it leaves nothing behind. `DELETE
 * /api/library/packs/:id` deletes one (404 unknown, 409 while used, naming the servers). All audited.
 */
export type LibraryAddRequest = ({ url: string } | { upload: string }) & { name: string; version: string; mc?: string; loader?: string };
export type LibraryAddAnswer = { add: number };
/**
 * `GET /api/library/packs/:id/scripts`: a pack's start scripts (its content root's `*.sh`), each with whether it loops
 * (`while true`) and whether it sets the heap (`-Xmx`/`-Xms`: New server refuses one that doesn't).
 */
export type StartScript = { name: string; loops: boolean; memory: boolean };
export type StartScripts = { scripts: StartScript[] };

/**
 * `POST /api/servers` (only with `Integrations.newServer`): installs a library pack into `<root>/servers/<id>` as a
 * Pending server, in the background. `memory` is a heap size like `6G` (a Config edit on the start script's `-Xmx`/`-Xms`);
 * `runtime` a library runtime's name, null for system java; `removeLoop` adds the Config edit that takes the start
 * script's `while true` loop out. Refused before anything is written: 400 bad input (an id not `^[a-z][a-z0-9-]{0,31}$`,
 * a port outside 1–65535, no EULA, a bad memory or an unknown start script), 404 an unknown pack or runtime, 409 an id,
 * game port or unit already taken, a pack whose Minecraft version has no Mod build, or while an install or a library
 * add runs. Answers 202; its steps follow as `install` events (`target` `install`, `id` the server's). Audited.
 */
export type NewServerRequest = {
  id: string;
  name: string;
  gamePort: number;
  memory: string;
  library: number;
  startScript: string;
  runtime: string | null;
  eula: boolean;
  removeLoop: boolean;
};
export type NewServerAnswer = { id: string };
/**
 * A Pending server: installed, waiting for its owner to run `command` (`add-server.sh`) as root. `installScript`: the
 * line that installs the root copy of the script first, null when it is there already.
 */
export type PendingServer = {
  id: string;
  name: string;
  dir: string;
  gamePort: number;
  runtime: string | null;
  by: string;
  at: number;
  command: string;
  installScript: string | null;
};
/** The install running now: its server's id and name, who started it, and its latest step. */
export type RunningInstall = { id: string; name: string; by: string; started: number; step: string; detail: string };
/**
 * `GET /api/servers/pending`: the Pending servers, oldest first, and the running install. `DELETE
 * /api/servers/pending/:id` discards one, folder, Java link and all (404 unknown, 409 once it is in config). Audited.
 */
export type PendingServers = { pending: PendingServer[]; installing: RunningInstall | null };
