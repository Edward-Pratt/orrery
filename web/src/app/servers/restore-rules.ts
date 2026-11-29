/**
 * The restore's shared rules, pure: a restore job and its steps (`restoreStep` notices applied), the request a
 * factorio restore sheet sends, the name the Agent gives a restored copy, and what the confirmation says. The job's
 * state lives in `BackupProgress`, the sheet in `restore-sheet.ts`, the requests in `restore-flow.ts`.
 */
import type { Game, Notice, PackStepState, RestoreRequest, RestoreStep } from '@hub/api';

/** What the step card calls a restore's steps. */
export const RESTORE_STEPS: Record<RestoreStep, string> = { stop: 'Stop', restore: 'Restore', start: 'Start', gate: 'Health gate' };

/** Where a restore's step is, with its live detail. */
export type RestoreStepState = { step: RestoreStep; state: PackStepState['state']; detail: string };

/**
 * A restore started from this browser: `steps` null for one answered at once (no stop, no start), else its steps in
 * order; `ended` once the last one is done (`ok`) or any one failed.
 */
export type RestoreJob = { save: string; by: string; started: number; steps: RestoreStepState[] | null; ended: 'ok' | 'failed' | null };

/** A restore job's notice. */
export type RestoreStepNotice = Extract<Notice, { kind: 'restoreStep' }>;

/** Whether a request is a job (answered 202, its steps on the stream) rather than a restore answered at once. */
export const isJob = (r: RestoreRequest) => Boolean(r.stop || r.start);

/** The steps a request runs, until the hub's answer lists them: the gate is a factorio server's, after its start. */
export function plannedSteps(r: RestoreRequest, game: Game): RestoreStep[] {
  return [...(r.stop ? (['stop'] as const) : []), 'restore', ...(r.start ? (['start'] as const) : []), ...(r.start && game === 'factorio' ? (['gate'] as const) : [])];
}

/** `steps` in the hub's order, each keeping what a notice already said about it. */
export function ordered(known: RestoreStepState[], steps: RestoreStep[]): RestoreStepState[] {
  return steps.map((step) => known.find((s) => s.step === step) ?? { step, state: 'waiting', detail: '' });
}

/** The job with a step's notice applied (a step the job didn't list is added at the end), ended when it says so. */
export function withRestoreStep(job: RestoreJob, e: RestoreStepNotice): RestoreJob {
  const known = job.steps ?? [];
  const next = { step: e.step, state: e.state, detail: e.detail };
  const steps = known.some((s) => s.step === e.step) ? known.map((s) => (s.step === e.step ? next : s)) : [...known, next];
  const ended = steps.some((s) => s.state === 'failed') ? 'failed' : steps.at(-1)?.state === 'done' ? 'ok' : null;
  return { ...job, steps, ended };
}

/** The job's failed step, for the tab's red line. */
export const failedStep = (job: RestoreJob) => job.steps?.find((s) => s.state === 'failed') ?? null;

/** The copy's name as the Agent makes it: `restored-<time>-<name>`, with the prefixes of earlier restores dropped. */
export const copyName = (name: string) => `restored-<time>-${name.replace(/^(?:restored-\d{8}T\d{6}Z-)+/, '')}`;

/**
 * What a factorio restore sheet sends: `stop` only while the service runs, `start` when ticked, `dropMods` only when
 * the save lacks mods the server has (exactly those). With neither stop nor start it is the restore as before.
 */
export function restoreBody(name: string, o: { stop: boolean; start: boolean; dropMods: string[] }): RestoreRequest {
  return { name, ...(o.stop ? { stop: true } : {}), ...(o.start ? { start: true } : {}), ...(o.dropMods.length ? { dropMods: o.dropMods } : {}) };
}

/** What a factorio restore does, for its confirmation. */
export function confirmText(server: string, r: RestoreRequest, players: number): string {
  const stop = r.stop ? `${server} stops${players ? ` (a 5-minute countdown in game: ${players} player${players === 1 ? '' : 's'} online)` : ''}, then ` : '';
  const then = r.start ? `, and ${server} starts with it.` : `, which ${server} loads when it next starts.`;
  const drop = r.dropMods?.length ? ` What ${r.dropMods.join(', ')} added to the world is dropped for good.` : '';
  return `${stop}the current world is kept as a pre-restore save and ${r.name} is copied as the newest (${copyName(r.name)})${then}${drop}`.replace(/^./, (c) => c.toUpperCase());
}
