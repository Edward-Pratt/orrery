// What `GameSettings`' flows outside the class share with it (`SettingsCtx`: its options, its state, the start gate, and
// its `persist` and `refresh`), and the options it takes.
import type { GameSettingsReport } from '../../hub/src/types.ts';
import type { StartGate } from './gate.ts';
import type { UnitState } from './service.ts';
import type { State } from './settings-files.ts';

export type GameSettingsOptions = {
  /** The server's config folder (`<data>/config`), which the container writes. */
  config: string;
  /** The agent's state folder, for `settings.json`. */
  state: string;
  /** `factorio-current.log`, for a failed start's last error line. */
  log: string;
  /** The unit's state now (`ServiceWatch.read`): a write is refused while it starts or stops. */
  unit: { read(): Promise<UnitState> };
  /** Runs one RCON command (the agent's `RconSession`). */
  run: (command: string) => Promise<string>;
  /** Rejects with why a write can't run now (a game update, a deploy). */
  ready: () => Promise<void>;
  /** The `settings` push, at connect (`refresh`), after each of its own writes and when the unit becomes active. */
  push: (report: GameSettingsReport) => void;
  now?: () => number;
  goodWithinMs?: number;
  /** How long a write may spend on live commands (the hub waits 60 s for the reply: `SETTINGS_SET_MS`). */
  liveMs?: number;
  /** How long a `/promote` or `/demote` has to show in the adminlist, polled every `pollMs`. */
  adminWaitMs?: number;
  pollMs?: number;
};

/** What the flows (`settings-set.ts`, `settings-start.ts`) need of `GameSettings`. */
export type SettingsCtx = {
  o: Required<Omit<GameSettingsOptions, 'goodWithinMs'>>;
  state: State;
  gate: StartGate;
  /** `<state>/settings.json`, written whole after a change. */
  persist: () => void;
  /** Reads the files and pushes them. */
  refresh: () => Promise<void>;
};
