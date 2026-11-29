// A restore around a stop and a start of a server's service, for `Restores.job` (`runJob`): its steps in order, each
// put on the stream as a `restoreStep` notice (`running`, then `done` or `failed`, with its detail). `stop`: the
// service's stop (`Services.act`: with players on, the usual countdown, which ends in `restartNow`; cancelled, or the
// server going down meanwhile, ends the job), then its unit read until inactive or failed (`stopMs`); `restore`: the
// source's restore (the script, or the Agent's copy); `start`: the service started (`Services.act`); `gate`: running
// until the Agent's `restoreResult` (`restore-results.ts` ends it), so the job's part ends at the start. A restore
// that fails after the job stopped the server starts it again when the job was to start it: nothing was restored. The
// job's hold (`restore`) is given back when its part ends, before the gate; audited `restore` as its user. A hub
// restart mid-job loses it (it lives here): the server stays as it was then, and the audit has its start row alone.
// Hub core.

import type { Hold } from '../operations.ts';
import type { HubEvent, ServerHub } from '../servers/servers.ts';
import type { Services } from '../services/services.ts';
import { untilStopped } from '../services/until-stopped.ts';
import type { RestoreStep } from '../types.ts';
import { formatDuration } from '../units.ts';

export type JobDeps = {
  hub: Pick<ServerHub, 'get' | 'audit' | 'publish' | 'on' | 'off'>;
  services: Pick<Services, 'ofServer' | 'act' | 'read'>;
  /** `stopMs`: the unit's wait for stopped; `countdownMs`: the countdown's wait for its end; `pollMs`: between reads. */
  o: { stopMs: number; countdownMs: number; pollMs: number };
};

export type Job = {
  serverId: string;
  serviceId: string;
  /** The backup or save restored. */
  name: string;
  by: string;
  byName: string;
  steps: RestoreStep[];
  run: () => Promise<string>;
  hold: Hold;
  restored: () => void;
};

/** A step's end that fails the job: its detail is the step's. */
class StepFailed extends Error {}

export async function runJob(d: JobDeps, job: Job): Promise<void> {
  const step = (s: RestoreStep, state: 'running' | 'done' | 'failed', detail: string) =>
    d.hub.publish(job.serverId, { kind: 'restoreStep', severity: 'info', save: job.name, step: s, state, detail });
  let stopped = false;
  let at: RestoreStep = job.steps[0]!;
  try {
    if (job.steps.includes('stop')) {
      at = 'stop';
      step('stop', 'running', 'Stopping');
      await stop(d, job, (detail) => step('stop', 'running', detail));
      stopped = true;
      step('stop', 'done', 'Stopped');
    }
    at = 'restore';
    step('restore', 'running', 'Restoring');
    const output = await job.run();
    job.restored();
    d.hub.audit(job.by, 'restore', job.serverId, `${job.name}: done`);
    step('restore', 'done', output.split('\n').filter(Boolean).at(-1) ?? 'Restored');
    if (job.steps.includes('start')) {
      at = 'start';
      step('start', 'running', 'Starting');
      await d.services.act(job.serviceId, 'start', job.by, job.byName);
      step('start', 'done', 'Started');
      if (job.steps.includes('gate')) step('gate', 'running', 'Waiting for the server to load it');
    }
  } catch (err) {
    const why = (err as Error).message;
    step(at, 'failed', why);
    if (!(err instanceof StepFailed)) d.hub.audit(job.by, 'restore', job.serverId, `${job.name}: failed at ${at}: ${why}`);
    // Nothing was restored: a server the job stopped, and was to start, starts again with its own world.
    if (stopped && at === 'restore' && job.steps.includes('start')) await d.services.act(job.serviceId, 'start', job.by, job.byName).catch(() => {});
  } finally {
    job.hold.release();
  }
}

/** The service stopped, after the countdown while players are on; rejects with why it didn't stop. */
async function stop(d: JobDeps, job: Job, detail: (text: string) => void): Promise<void> {
  const countdown = waitCountdown(d, job.serverId, d.o.countdownMs);
  let fires: number | null;
  try {
    fires = await d.services.act(job.serviceId, 'stop', job.by, job.byName);
  } catch (err) {
    countdown.stop();
    throw err;
  }
  if (fires === null) countdown.stop();
  else {
    const players = d.hub.get(job.serverId)?.players.length ?? 0;
    detail(`${players} player${players === 1 ? '' : 's'} online: stopping after the countdown`);
    const how = await countdown.done;
    if (how === 'cancelled') {
      d.hub.audit(job.by, 'restore', job.serverId, `${job.name}: cancelled with the countdown`);
      throw new StepFailed('The countdown was cancelled: nothing was restored.');
    }
    if (how === undefined) throw new Error(`The countdown didn't end within ${formatDuration(d.o.countdownMs)}.`);
  }
  await untilStopped(d.services, job.serviceId, { stopMs: d.o.stopMs, pollMs: d.o.pollMs }, () => false);
}

/** The server's countdown's end: `fired`, `cancelled` (by someone, or the server going down), or undefined after `ms`. */
function waitCountdown(d: JobDeps, serverId: string, ms: number): { done: Promise<'fired' | 'cancelled' | undefined>; stop: () => void } {
  let stop!: () => void;
  const done = new Promise<'fired' | 'cancelled' | undefined>((resolve) => {
    const listen = (e: HubEvent) => {
      if (e.serverId !== serverId || e.type !== 'notice') return;
      const how = e.kind === 'restartNow' ? 'fired' : e.kind === 'restartCancelled' || e.kind === 'restartCancelledDown' ? 'cancelled' : undefined;
      if (how) {
        resolve(how);
        stop();
      }
    };
    const timer = setTimeout(() => stop(), ms);
    stop = () => {
      clearTimeout(timer);
      d.hub.off('event', listen);
      resolve(undefined);
    };
    d.hub.on('event', listen);
  });
  return { done, stop };
}
