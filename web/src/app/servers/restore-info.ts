import { Component, computed, input, model } from '@angular/core';
import type { SaveInfo } from '@hub/api';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { GAME_MODS } from './mod-list';

/** `GET …/saves/:name/info`'s answer as the restore sheet holds it: still asking, the header, or why it can't say. */
export type InfoState = { state: 'loading' } | { state: 'ok'; info: SaveInfo } | { state: 'error'; text: string };

/** Whether the save may be restored as `info` stands: not while asking, never with a refusal, and missing mods only once `drop` is ticked. */
export function infoReady(s: InfoState, drop: boolean): boolean {
  if (s.state === 'loading') return false;
  if (s.state === 'error') return true; // an older Agent restores as before
  return !s.info.refusal && (!s.info.missing.length || drop);
}

/**
 * The restore sheet's lines about a factorio save's header: the Factorio version it was made with and its mod count
 * (the game's own left out), the Agent's refusal in red, the mods this server lacks with the tick that drops them,
 * a muted line when its mod list couldn't be read, and an info error muted (an older or absent Agent: the restore
 * still goes, with no mods checked).
 */
@Component({
  selector: 'app-restore-info',
  imports: [HlmSpinner],
  host: { class: 'contents' },
  template: `
    @let s = state();
    @switch (s.state) {
      @case ('loading') {
        <p class="flex items-center gap-2 text-muted-foreground" data-info-loading><hlm-spinner /> Reading the save…</p>
      }
      @case ('error') {
        <p class="text-muted-foreground" data-info-error>{{ s.text }} Its version and mods aren't checked here.</p>
      }
      @case ('ok') {
        <p data-info>Made with Factorio <span class="font-mono">{{ s.info.version }}</span>{{ mods() }}</p>
        @if (s.info.refusal; as why) {
          <p class="ar-callout ar-callout--danger" role="alert" data-info-refusal>{{ why }}</p>
        }
        @if (s.info.mods === null) {
          <p class="text-muted-foreground" data-info-no-mods>Its mod list couldn't be read: mods aren't checked.</p>
        }
        @if (s.info.missing.length && !s.info.refusal) {
          <div class="ar-callout ar-callout--warn flex-col gap-2" data-info-missing>
            <p>Missing on this server: {{ s.info.missing.join(', ') }}. Restoring drops their content for good.</p>
            <label class="ar-check flex items-start gap-2">
              <input type="checkbox" class="mt-0.5" [checked]="drop()" (change)="drop.set(!drop())" data-info-drop />
              <span>Restore anyway, dropping {{ s.info.missing.join(', ') }}</span>
            </label>
          </div>
        }
      }
    }
  `,
})
export class RestoreInfo {
  readonly state = input.required<InfoState>();
  /** Missing mods ticked to drop. */
  readonly drop = model(false);
  protected readonly mods = computed(() => {
    const s = this.state();
    if (s.state !== 'ok' || !s.info.mods) return '';
    const n = s.info.mods.filter((m) => !GAME_MODS.has(m.name)).length;
    return ` · ${n ? `${n} mod${n === 1 ? '' : 's'}` : 'no mods'}`;
  });
}
