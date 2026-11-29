import { Component, computed, inject, output } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { BackupProgress } from './backup-progress';
import { failedStep, RESTORE_STEPS } from './restore-rules';
import ServerPage from './server';

/**
 * The Saves tab's red lines after a restore: a factorio server that didn't start with the restored save (the Agent
 * put the previous world back, `restoreRolledBack`, or couldn't set the copy aside, `restoreFailed`), else a restore job started here whose step failed, with Show
 * steps. Each stays until Dismiss or the next restore (`BackupProgress`).
 */
@Component({
  selector: 'app-restore-callouts',
  imports: [HlmButton],
  host: { class: 'contents' },
  template: `
    @if (rolledBack(); as r) {
      <div class="ar-callout ar-callout--danger mb-4 flex flex-wrap items-center gap-3 text-sm" role="alert" data-restore-rolled-back>
        <div class="flex-1">
          @if (r.stuck) {
            <p>{{ r.name }} didn't start with <span class="font-mono">{{ r.save }}</span>, and the Agent couldn't set it aside: its next start loads it again.</p>
          } @else {
            <p>{{ r.name }} didn't start with <span class="font-mono">{{ r.save }}</span>: the Agent put the previous world back.</p>
          }
          @if (r.detail) {
            <p class="font-mono text-xs text-muted-foreground" data-detail>{{ r.detail }}</p>
          }
        </div>
        <button hlmBtn size="sm" variant="ghost" (click)="dismiss()" data-restore-dismiss>Dismiss</button>
      </div>
    } @else if (failed(); as f) {
      <div class="ar-callout ar-callout--danger mb-4 flex flex-wrap items-center gap-3 text-sm" role="alert" data-restore-failed>
        <p class="flex-1">Restoring <span class="font-mono">{{ f.save }}</span> failed at {{ f.step }}{{ f.detail ? ': ' + f.detail : '.' }}</p>
        <button hlmBtn size="sm" variant="outline" (click)="steps.emit()" data-restore-show-failed>Show steps</button>
        <button hlmBtn size="sm" variant="ghost" (click)="dismiss()" data-restore-dismiss>Dismiss</button>
      </div>
    }
  `,
})
export class RestoreCallouts {
  readonly #server = inject(ServerPage);
  readonly #progress = inject(BackupProgress);
  /** Show steps: the tab opens the sheet on the job. */
  readonly steps = output();
  protected readonly rolledBack = computed(() => this.#progress.rolledBack()[this.#server.id] ?? null);
  protected readonly failed = computed(() => {
    const job = this.#progress.restores()[this.#server.id];
    const step = job?.ended === 'failed' ? failedStep(job) : null;
    return job && step ? { save: job.save, step: RESTORE_STEPS[step.step], detail: step.detail } : null;
  });

  protected dismiss(): void {
    this.#progress.dismiss(this.#server.id);
  }
}
