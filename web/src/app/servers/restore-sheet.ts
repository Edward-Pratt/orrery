import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { SaveInfoAnswer } from '@hub/api';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmSheetImports } from '@spartan-ng/helm/sheet';
import { catchError, map, of, startWith, Subject, switchMap } from 'rxjs';
import { Feedback } from '../feedback';
import { BackupProgress } from './backup-progress';
import { RestoreFlow } from './restore-flow';
import { infoReady, type InfoState, RestoreInfo } from './restore-info';
import { confirmText, copyName, isJob, RESTORE_STEPS, restoreBody } from './restore-rules';
import ServerPage from './server';
import { UpdateSteps } from './update-steps';

/**
 * A factorio save's Restore sheet (full screen on a phone), opened by the Saves tab: what a restore does, the save's
 * header from `GET …/saves/:name/info` (`RestoreInfo`; a slower answer for another save dropped), Stop the server
 * first (while its service isn't stopped) and Start it after (both only with `services.control` on the server, which
 * the hub needs for them; without it the restore needs the service stopped, as before), then Restore…, the typed-name confirm (the sheet closes
 * for it; cancelled: back to the sheet as it was). A job's steps (`BackupProgress.restores`) then show here with
 * `UpdateSteps`; the sheet closes without stopping it, and the tab's Show steps opens it on them again.
 */
@Component({
  selector: 'app-restore-sheet',
  host: { class: 'contents' },
  imports: [HlmButton, HlmSheetImports, RestoreInfo, UpdateSteps],
  template: `
    @if (shown()) {
      <hlm-sheet side="right" state="open" (closed)="shown.set(false)">
        <hlm-sheet-content *hlmSheetPortal="let ctx" class="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md" data-restore-sheet>
          <hlm-sheet-header>
            <h2 hlmSheetTitle>Restore <span class="font-mono">{{ save() }}</span></h2>
          </hlm-sheet-header>
          <div class="flex flex-col gap-3 px-4 pb-4 text-sm">
            @if (view() === 'job' && job(); as j) {
              @if (j.steps) {
                <app-update-steps [title]="'Restoring ' + j.save" [update]="{ by: j.by, started: j.started, steps: j.steps, cancellable: false }" [labels]="labels" />
              }
              @if (j.ended === 'ok') {
                <p class="text-status-ok" data-restore-done>{{ j.steps?.some(started) ? 'Done: ' + server() + ' started with ' + j.save : 'Done: ' + server() + ' loads ' + j.save + ' when it next starts' }}.</p>
              }
            } @else {
              <p class="text-muted-foreground" data-restore-about>
                This copies the save as the newest one ({{ copy() }}), which {{ server() }} loads when it next starts. Nothing is
                overwritten: first the current world is kept as a pre-restore save (orrery-pre-restore-&lt;time&gt;.zip, kept
                with the 10 newest of those). If the restored save fails to start, the Agent moves it aside and the previous
                world loads again.
              </p>
              <app-restore-info [state]="info()" [(drop)]="drop" />
              @if (control() && running()) {
                <label class="ar-check flex items-start gap-2">
                  <input type="checkbox" class="mt-0.5" [checked]="stop()" (change)="stop.set(!stop())" data-restore-stop />
                  <span>
                    Stop the server first
                    @if (players(); as n) {
                      <span class="block text-xs text-muted-foreground" data-restore-countdown>{{ n }} player{{ n === 1 ? ' is' : 's are' }} online: the 5-minute countdown in game applies.</span>
                    }
                  </span>
                </label>
              }
              @if (running() && (!control() || !stop())) {
                <p class="text-xs text-status-down" data-restore-needs-stop>Restoring needs {{ unit() }} stopped: {{ control() ? 'tick Stop, or stop it first' : 'stop it first' }}.</p>
              }
              @if (control()) {
                <label class="ar-check flex items-start gap-2">
                  <input type="checkbox" class="mt-0.5" [checked]="start()" (change)="start.set(!start())" data-restore-start />
                  <span>Start it after</span>
                </label>
              }
              <button hlmBtn variant="destructive" [disabled]="!ready()" (click)="go()" data-restore-go>Restore…</button>
            }
          </div>
        </hlm-sheet-content>
      </hlm-sheet>
    }
  `,
})
export class RestoreSheet {
  readonly #server = inject(ServerPage);
  readonly #http = inject(HttpClient);
  readonly #feedback = inject(Feedback);
  readonly #flow = inject(RestoreFlow);
  readonly #progress = inject(BackupProgress);
  protected readonly labels = RESTORE_STEPS;
  protected readonly started = (s: { step: string }) => s.step === 'start';
  readonly shown = signal(false);
  readonly save = signal('');
  readonly view = signal<'form' | 'job'>('form');
  protected readonly stop = signal(true);
  protected readonly start = signal(true);
  protected readonly drop = signal(false);
  readonly #ask = new Subject<string>();
  protected readonly info = signal<InfoState>({ state: 'loading' });
  protected readonly server = computed(() => this.#server.card()!.name);
  protected readonly copy = computed(() => copyName(this.save()));
  protected readonly players = computed(() => this.#server.card()!.players.length);
  protected readonly unit = computed(() => this.#server.service()?.unit ?? this.server());
  /** Whether the linked service isn't stopped (it follows live state): the restore then stops it first. */
  protected readonly running = computed(() => {
    const state = this.#server.service()?.state;
    return state !== undefined && state !== 'inactive' && state !== 'failed';
  });
  /** Stop and start go through the linked service: without `services.control` the restore is the one answered at once. */
  protected readonly control = computed(() => this.#server.may('services.control'));
  protected readonly job = computed(() => this.#progress.restores()[this.#server.id] ?? null);
  protected readonly ready = computed(() => infoReady(this.info(), this.drop()) && (!this.running() || (this.control() && this.stop())) && !this.#progress.running()[this.#server.id]);

  constructor() {
    this.#ask
      .pipe(
        switchMap((name) =>
          this.#http.get<SaveInfoAnswer>(`/api/servers/${encodeURIComponent(this.#server.id)}/saves/${encodeURIComponent(name)}/info`).pipe(
            map((info): InfoState => ({ state: 'ok', info })),
            catchError((err: HttpErrorResponse) => of<InfoState>({ state: 'error', text: typeof err.error === 'string' && err.error ? err.error : `The hub didn't read the save (HTTP ${err.status}).` })),
            startWith<InfoState>({ state: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.info.set(s));
  }

  /** Opens the sheet on a save, fresh: both boxes ticked, nothing dropped, its header asked again. */
  open(name: string): void {
    this.save.set(name);
    this.view.set('form');
    this.stop.set(true);
    this.start.set(true);
    this.drop.set(false);
    this.#ask.next(name);
    this.shown.set(true);
  }

  /** Opens the sheet on the restore job started here last. */
  showJob(): void {
    const job = this.job();
    if (!job) return;
    this.save.set(job.save);
    this.view.set('job');
    this.shown.set(true);
  }

  protected async go(): Promise<void> {
    const info = this.info();
    const body = restoreBody(this.save(), {
      stop: this.control() && this.running() && this.stop(),
      start: this.control() && this.start(),
      dropMods: info.state === 'ok' && this.drop() ? info.info.missing : [],
    });
    this.shown.set(false);
    const ok = await this.#feedback.confirm({
      title: `Restore ${body.name}?`,
      verb: `Restore ${body.name}`,
      description: confirmText(this.server(), body, this.players()),
      destructive: true,
      typeName: this.server(),
    });
    // Cancelled: back to the sheet as it was.
    if (!ok) return this.shown.set(true);
    if (isJob(body)) {
      this.view.set('job');
      this.shown.set(true);
    }
    const outcome = await this.#flow.run(body);
    if (outcome === 'failed' && isJob(body)) this.view.set('form');
    if (outcome === 'done') this.shown.set(false);
  }
}
