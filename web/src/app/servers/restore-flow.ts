import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { CommandOutput, RestoreRequest, RestoreStarted } from '@hub/api';
import { firstValueFrom } from 'rxjs';
import { Feedback } from '../feedback';
import { Session } from '../session';
import { BackupProgress } from './backup-progress';
import { isJob, plannedSteps } from './restore-rules';
import ServerPage from './server';

/**
 * The Saves (Backups) tab's restore requests, provided by the tab: a Minecraft backup's typed-name confirm and its
 * restore answered at once, as before, and `run` for the factorio sheet's request, a restore answered at once or a
 * job (`stop` or `start`: 202 with its steps, which then follow on the stream through `BackupProgress`). Outcomes of
 * the request itself are toasts; a job's steps never are.
 */
@Injectable()
export class RestoreFlow {
  readonly #server = inject(ServerPage);
  readonly #http = inject(HttpClient);
  readonly #feedback = inject(Feedback);
  readonly #progress = inject(BackupProgress);
  readonly #session = inject(Session);

  /** A Minecraft backup: asks for the server's name, then restores it while the service is stopped. */
  async confirm(name: string): Promise<void> {
    const server = this.#server.card()!.name;
    const ok = await this.#feedback.confirm({
      title: `Restore ${name}?`,
      verb: `Restore ${name}`,
      description: `This puts the backup back as ${server}'s world. The current world isn't deleted: it's kept next to it as a pre-restore copy (World.pre-restore-<time>), to remove by hand later. Start the server again afterwards.`,
      destructive: true,
      typeName: server,
    });
    if (ok) await this.run({ name });
  }

  /**
   * Sends the restore. `job`: the hub answered 202 and the steps follow on the stream; `done`: restored at once (also a
   * hub that ignored stop and start); `failed`: refused, a toast says why.
   */
  async run(body: RestoreRequest): Promise<'job' | 'done' | 'failed'> {
    const id = this.#server.id;
    const card = this.#server.card()!;
    const job = isJob(body);
    const steps = job ? plannedSteps(body, card.game).map((step) => ({ step, state: 'waiting' as const, detail: '' })) : null;
    // Running from the click, so a step's notice that beats the answer still counts.
    this.#progress.begin(id, 'restore', { save: body.name, by: this.#session.user()?.username ?? '', started: Date.now(), steps, ended: null });
    try {
      const answer = await firstValueFrom(this.#http.post<CommandOutput | RestoreStarted>(`/api/servers/${encodeURIComponent(id)}/restore`, body));
      if ('steps' in answer) {
        this.#progress.answered(id, answer.steps);
        return 'job';
      }
      this.#progress.end(id);
      this.#progress.dismiss(id);
      this.#server.refresh(); // the copy, and a factorio server's pre-restore save, join the list
      this.#feedback.ok(`Restored ${body.name}. Start ${card.name} again.`);
      return 'done';
    } catch (err) {
      this.#progress.end(id);
      this.#progress.dismiss(id);
      this.#feedback.failed(`Restoring ${body.name}`, err as HttpErrorResponse);
      return 'failed';
    }
  }
}
