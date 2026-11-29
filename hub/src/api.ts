// The HTTP API's request/response types, one per endpoint, for the dashboard (`web/`) to import type-only, as
// `@hub/api`; routes check their payloads against them with `satisfies`. This file is the barrel: `Integrations`, the
// shared types re-exported from `types.ts`, and each domain's part: `api-host.ts` (hosts, releases, deploys and
// services), `api-servers.ts` (cards, detail, logs, players, the audit log, the stream, chat, commands, restarts),
// `api-packs.ts`, `api-library.ts` (the Pack library and New server), `api-game.ts` (game settings, game updates,
// the catalog and the mod browser), `api-game-extras.ts`, `api-public.ts` and `api-users.ts` (Users', `Me` among
// them). All of them import only pure type files, so they compile without `@types/node`: `pnpm run typecheck` checks
// that with `tsconfig.api.json`, whose one root is this file.

export type {
  AllowCommands,
  Backup,
  BackupsAnswer,
  CheckStatus,
  DeployOutcome,
  DeployPart,
  DeployRow,
  FactorioMod,
  FeedEvent,
  Game,
  GameSettingsFields,
  GameSettingsReport,
  GameSettingsValues,
  HistoryAnswer,
  HostSample,
  HubEvent,
  InstallStep,
  LibraryAdd,
  Lifecycle,
  LogFile,
  MilestoneKind,
  Notice,
  PackFinished,
  PackOutcome,
  PackStep,
  PackStepState,
  Paused,
  Period,
  PlaytimeAnswer,
  Rate,
  Release,
  RestoreOutcome,
  RestoreStep,
  SaveInfo,
  SaveKind,
  ServerState,
  ServiceStatus,
  ServiceVerb,
  Severity,
  StatusAnswer,
  Target,
  TargetEvent,
  TargetNotice,
  Tps,
  TpsAnswer,
  UptimeState,
} from './types.ts';

/**
 * `GET /api/integrations`: which integrations are switched on, whether the hub has the Pack `library` (systemd and
 * Minecraft), and whether New server is offered (`newServer`: the library and GitHub on).
 */
export type Integrations = {
  minecraft: boolean;
  discord: boolean;
  web: boolean;
  checks: boolean;
  host: boolean;
  systemd: boolean;
  github: boolean;
  agents: boolean;
  library: boolean;
  newServer: boolean;
};

export type * from './api-host.ts';
export type * from './api-servers.ts';
export type * from './api-packs.ts';
export type * from './api-library.ts';
export type * from './api-game.ts';
export type * from './api-game-extras.ts';
export type * from './api-public.ts';
export type * from './api-users.ts';
