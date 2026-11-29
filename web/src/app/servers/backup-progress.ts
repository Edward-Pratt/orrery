import { Injectable, signal } from '@angular/core';
import type { RestoreStep } from '@hub/api';
import type { Live } from '../events';
import { ordered, type RestoreJob, withRestoreStep } from './restore-rules';

/**
 * A factorio server that didn't start with a restored save: its name, the copy, and why; `stuck` when the Agent couldn't
 * set the copy aside (`restoreFailed`: the next start loads it again), else it put the previous world back
 * (`restoreRolledBack`).
 */
export type RolledBack = { name: string; save: string; detail: string; stuck: boolean };

/**
 * Backups and restores under way, by server id. A backup runs until its finished or failed notice arrives on the live
 * feed; a restore answered at once until its request answers, and a restore job (with stop or start) until its last
 * step is done or one fails, from its `restoreStep` notices (its steps kept in `restores` after it ends, for the
 * sheet and the tab). The hub sends no start event, so only ones started from this browser show.
 * A notice counts only with a stream id above the newest one seen when the backup began: a new stream's replay of the
 * last backup's notice (opening the server page again) must not end one still running. Ids, not times: the hub's ids
 * only rise, and the browser's clock may be off from the hub's. A `restoreRolledBack` shows when it follows a job
 * started here, or when it arrived after this page loaded (its `at`), and only the first time its id is seen, so a
 * replay of an old one doesn't come back; Dismiss or the next restore clears it.
 */
@Injectable({ providedIn: 'root' })
export class BackupProgress {
  readonly running = signal<Record<string, 'backup' | 'restore'>>({});
  /** The restore started here last, by server id. */
  readonly restores = signal<Record<string, RestoreJob>>({});
  /** The last rollback after a restore, by server id. */
  readonly rolledBack = signal<Record<string, RolledBack>>({});
  /** The newest stream id `seen` has had, on any stream. */
  #lastId = 0;
  /** By server id: `#lastId` when its backup began. */
  readonly #since = new Map<string, number>();
  readonly #loaded = Date.now() - 1000;

  begin(serverId: string, kind: 'backup' | 'restore', job?: RestoreJob): void {
    this.#since.set(serverId, this.#lastId);
    this.running.update((r) => ({ ...r, [serverId]: kind }));
    if (!job) return;
    this.restores.update((r) => ({ ...r, [serverId]: job }));
    this.rolledBack.update(({ [serverId]: _, ...rest }) => rest);
  }

  end(serverId: string): void {
    this.running.update(({ [serverId]: _, ...rest }) => rest);
  }

  /** A restore job's 202: its steps as the hub runs them, keeping what notices already said. */
  answered(serverId: string, steps: RestoreStep[]): void {
    this.restores.update((r) => (r[serverId] ? { ...r, [serverId]: { ...r[serverId], steps: ordered(r[serverId].steps ?? [], steps) } } : r));
  }

  /** Forgets a restore that failed (its request refused) or ended, and the rollback shown after it. */
  dismiss(serverId: string): void {
    this.restores.update(({ [serverId]: _, ...rest }) => rest);
    this.rolledBack.update(({ [serverId]: _, ...rest }) => rest);
  }

  /** Ends a backup a finished or failed notice newer than its start reports, and follows a restore job's steps. */
  seen({ id, event }: Live): void {
    const since = 'serverId' in event ? this.#since.get(event.serverId) ?? 0 : 0;
    // Not one another stream (a server page opened again) already brought.
    const fresh = id > this.#lastId;
    this.#lastId = Math.max(this.#lastId, id);
    if (!('serverId' in event) || event.type !== 'notice') return;
    const sid = event.serverId;
    if ((event.kind === 'backupFinished' || event.kind === 'backupFailed') && this.running()[sid] === 'backup' && id > since) {
      this.end(sid);
    } else if (event.kind === 'restoreStep') {
      const job = this.restores()[sid];
      // A gate with no job here (a restore started elsewhere, or answered at once) changes nothing.
      if (!job?.steps || job.ended || this.running()[sid] !== 'restore' || id <= since) return;
      const next = withRestoreStep(job, event);
      this.restores.update((r) => ({ ...r, [sid]: next }));
      if (next.ended) this.end(sid);
    } else if (event.kind === 'restoreRolledBack' || event.kind === 'restoreFailed') {
      const ours = !!this.restores()[sid]?.steps && id > since;
      const r: RolledBack = { name: event.name, save: event.save, detail: event.detail, stuck: event.kind === 'restoreFailed' };
      if (fresh && (ours || event.at >= this.#loaded)) this.rolledBack.update((all) => ({ ...all, [sid]: r }));
    }
  }
}
