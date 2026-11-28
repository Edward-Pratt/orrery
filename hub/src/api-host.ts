// Hosts, releases and deploys, and services' logs and actions: part of the HTTP API's types, which `api.ts` re-exports
// for the dashboard (type-only). Pure types: it imports only pure type files, so `tsconfig.api.json` compiles it
// without Node's types.

import type { DeployPart, DeployRow, Release, HostSample } from './types.ts';

/**
 * `GET /api/hosts` (with the host or agents integration): every Host, the hub's own first, then each Agent's (`id`:
 * the Agent's), each with its id and latest sample, null until the first (for the hub's own, a minute after the hub
 * starts; for an Agent's, its first `hostSample`). Each new sample is also a `sample` event on the stream, with the
 * host's id. `node`: an Agent's Host's Node, as its Agent's latest `agentHello` named it (`v24.22.2`); null for the
 * hub's own and for an Agent that named none (older than `node`); left out by a hub older than it. `GET /api/host` is
 * the hub's own alone, only with the host integration (kept for one release).
 */
export type HostNow = { id: string; sample: HostSample | null; node: string | null };

/**
 * `GET /api/hosts/:id/samples[?hours=1–2160]` (404 unknown id): the host's samples over the last `hours` (default
 * 24), oldest first. Up to 25 hours they are the raw minutes; a longer period is at most `HISTORY_POINTS` (1500,
 * `host.ts`) equal time buckets, each the average of its samples (`ts` too; a mount over the samples that have it).
 * `GET /api/host/samples` is the hub's own (kept for one release).
 */
export type HostHistory = HostSample[];



/**
 * A part's releases: the one `running` (the hub: `dev` from a plain checkout; the dashboard: null if unknown; a Mod:
 * `mod-v` + the version its hello reported, as is when that isn't a release, null if it never connected; an Agent:
 * `agentVersion` from its latest `agentHello`, null if it never connected), the `latest` published one (null: none),
 * and every published one, newest first.
 */
export type PartReleases = { running: string | null; latest: string | null; releases: Release[] };

/**
 * `GET /api/deploys[?before=id]` (only with the GitHub integration): what each part runs against what GitHub has
 * published (drafts and prereleases left out), each minecraft server's Mod, each Agent (`agent.hosts`, by its id and
 * name, with the factorio `server` it runs, from `agents[].server`; none without the agents integration), when GitHub
 * was last asked (`checkedAt`, null: not yet) and why that failed (`error`), `newerAfterDays`, and a batch (50) of the
 * deploy history, newest first, with whether `older` ones remain (`before` is a row's `id`). Changes come as
 * `deployStarted`/`deployFinished` notices.
 */
export type DeploysAnswer = {
  hub: PartReleases;
  web: PartReleases;
  mod: { latest: string | null; releases: Release[]; servers: { id: string; name: string; running: string | null }[] };
  agent: { latest: string | null; releases: Release[]; hosts: { id: string; name: string; server: string; running: string | null }[] };
  checkedAt: number | null;
  error: string | null;
  newerAfterDays: number;
  history: DeployRow[];
  older: boolean;
  /**
   * The servers a pack update or a game update runs on: no Mod or Agent deploy onto them, and no hub deploy,
   * meanwhile.
   */
  packing: string[];
};

/**
 * `POST /api/deploys`: deploys a published release (`server`: the Mod's server; `host`: the Agent's id, for an
 * `agent` release). Answers 202 with the history row's `id`; the outcome follows as a `deployFinished` notice. 404
 * for a tag GitHub didn't list, an unknown server or Agent, 409 when refused (another deploy runs, the tag is the one
 * running, a restore runs, below the first release that can deploy, a server with no folder, no Mod or a countdown
 * running; an Agent not connected, or an update, a restore or a countdown on its server), 502 if systemctl or the
 * download fails. Audited. `POST /api/deploys/check` asks GitHub again and answers like `GET /api/deploys`.
 */
export type DeployRequest = { part: DeployPart; tag: string; server?: string; host?: string };
export type DeployAnswer = { id: number };

/**
 * `GET /api/services/:id/logs`: its last 200 journal lines, oldest first (a service an Agent runs: the last 200 lines
 * of its log file, from the Agent). 404 for an unlisted id, 502 if journalctl fails or the Agent can't answer.
 */
export type ServiceLogs = { lines: string[] };

/**
 * The answer to `POST /api/services/:id/start`, `/stop` and `/restart` (no body; audited as the user). The action
 * doesn't wait for systemd: the new state follows as `state` events. Stopping or restarting a service whose linked
 * server has players online first counts down in game (the server card's `restart`, cancelled like a restart): `at`
 * is when it will run, null if it ran at once. A service an Agent runs is acted on by that Agent (`serviceAct`). 404
 * for an unlisted id, 409 if a countdown is already running on the server, 502 if systemctl fails or the Agent can't
 * answer.
 */
export type ServiceActionAnswer = { at: number | null };
