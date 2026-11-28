// `Attention`: what needs a human now (#60's rules), built from the server cards (with minecraft or agents on),
// services, checks and (with GitHub on) `/api/deploys` it fetches on each login (each only with its integration on)
// and keeps current from the live stream until the logout, which clears them; items can't be dismissed, they leave when the condition clears. An offline
// server whose service runs says the mod is not connected (a factorio server: its Agent is not connected or RCON
// doesn't answer, which the card can't tell apart). `AttentionStrip`: one amber line per item with its fix
// (Start/Restart through `ServiceControl`, Cancel a restart, a card's `packUpdate.rolledBack` linking to the Pack
// tab's restore offer; cards are fetched again whenever a backup or restore started here starts or ends), and a line
// while a backup (a factorio server: "is saving") or restore started here runs (`BackupProgress`), and a release
// newer than the running one published more than `newerAfterDays` ago (linking to the Host page's Releases; only for
// a user with `deploys`). Each fix shows only with its permission (`Session.can`, on the server). `count(page)` feeds
// the sidebar badges.

import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import type { CheckStatus, DeploysAnswer, Game, Permission, ServerCard, ServiceStatus } from '@hub/api';
import { HlmButton } from '@spartan-ng/helm/button';
import { catchError, debounceTime, defer, distinctUntilChanged, EMPTY, map, merge, type Observable, of, skip, startWith, Subject, switchMap, take, tap } from 'rxjs';
import { Feedback } from './feedback';
import { overdue, releaseRows } from './host/release-rows';
import { LiveEvents, ofTarget } from './events';
import { Integrations } from './integrations';
import { Session } from './session';
import { BackupProgress } from './servers/backup-progress';
import { changesCard } from './servers/changes';
import { ServiceControl } from './services/actions';
import { restartLeft } from './units';

/**
 * Why a server whose service runs is offline: a Minecraft server's Mod isn't connected; a factorio server's Agent
 * isn't (it went silent or left), or RCON doesn't answer it (the card can't tell which).
 */
const NOT_CONNECTED: Record<Game, string> = {
  minecraft: 'the mod is not connected',
  factorio: "but its Agent is not connected or RCON doesn't answer",
};

/** One thing that needs a human now: what it is about (`page` is the sidebar entry it counts on), and the fix, if any. */
export type AttentionItem = {
  key: string;
  page: 'servers' | 'services' | 'host';
  target: string;
  message: string;
  /** For a pending restart: when it fires, shown as a countdown. */
  at?: number;
  action?: { label: string; run: () => void };
};

/**
 * What needs attention, built from the server cards, services and checks, kept current by the live stream (each
 * source only when its integration is on). Nothing is dismissed: an item goes when its condition clears.
 */
@Injectable({ providedIn: 'root' })
export class Attention {
  readonly #http = inject(HttpClient);
  readonly #feedback = inject(Feedback);
  readonly #control = inject(ServiceControl);
  readonly #progress = inject(BackupProgress);
  readonly #events = inject(LiveEvents);
  readonly #cards = signal<ServerCard[]>([]);
  readonly #services = signal<ServiceStatus[]>([]);
  readonly #checks = signal<CheckStatus[]>([]);
  readonly #deploys = signal<DeploysAnswer | null>(null);
  readonly #router = inject(Router);
  readonly #refetchCards = new Subject<void>();
  readonly #refetchServices = new Subject<void>();
  readonly #refetchDeploys = new Subject<void>();
  readonly #running$ = toObservable(this.#progress.running);
  readonly #session = inject(Session);
  /** A fix offered only to a user who may run it. */
  #fix(permission: Permission, serverId: string | undefined, fix: AttentionItem['action']): AttentionItem['action'] {
    return this.#session.can(permission, serverId) ? fix : undefined;
  }

  readonly items = computed<AttentionItem[]>(() => {
    const cards = this.#cards();
    const items: AttentionItem[] = [];
    for (const c of cards) {
      const state = c.service?.state;
      // Offline on purpose (its service inactive, or on its way) is not a problem; failed, or up without the mod (a
      // factorio server: without its game connection, which its Agent opens only while connected and RCON answers), is.
      if (!c.online && (!c.service || state === 'failed' || state === 'active')) {
        const restart = state === 'active';
        items.push({
          key: `offline:${c.id}`,
          page: 'servers',
          target: c.name,
          message: !c.service ? 'is offline' : restart ? `is offline: its service runs, ${NOT_CONNECTED[c.game]}` : 'is offline: its service failed',
          action: c.service ? this.#fix('services.control', c.id, { label: restart ? 'Restart' : 'Start', run: () => void this.#control.act(restart ? 'restart' : 'start', c.service!.id, c.name) }) : undefined,
        });
      }
      const doing = this.#progress.running()[c.id];
      if (doing) items.push({ key: `${doing}:${c.id}`, page: 'servers', target: c.name, message: doing === 'restore' ? 'is being restored' : c.game === 'factorio' ? 'is saving' : 'is backing up' });
      if (c.online && c.lagging) items.push({ key: `lagging:${c.id}`, page: 'servers', target: c.name, message: 'is lagging' });
      const rolledBack = c.packUpdate?.rolledBack;
      if (rolledBack) {
        items.push({
          key: `pack:${c.id}`,
          page: 'servers',
          target: c.name,
          message: `rolled back its pack update to ${rolledBack.to}: the world may have changed on load`,
          action: this.#fix('servers.pack', c.id, { label: 'Restore…', run: () => void this.#router.navigate(['/servers', c.id, 'pack']) }),
        });
      }
      if (c.restart) {
        items.push({
          key: `restart:${c.id}`,
          page: 'servers',
          target: c.name,
          message: c.restart.stop ? 'stops' : 'restarts',
          at: c.restart.at,
          action: this.#fix('servers.control', c.id, { label: 'Cancel', run: () => this.#cancelRestart(c) }),
        });
      }
    }
    for (const s of this.#services()) {
      // A server's own failed service is its server's item, while that is offline; an online one has none.
      if (s.state === 'failed' && !cards.some((c) => c.service?.id === s.id && !c.online)) {
        items.push({
          key: `service:${s.id}`,
          page: 'services',
          target: s.unit,
          message: 'failed',
          action: this.#fix('services.control', cards.find((c) => c.service?.id === s.id)?.id, { label: 'Start', run: () => void this.#control.act('start', s.id, s.unit) }),
        });
      }
    }
    for (const c of this.#checks()) {
      if (c.up === false) items.push({ key: `check:${c.id}`, page: 'services', target: c.id, message: `is down: ${c.error}` });
    }
    const deploys = this.#deploys();
    for (const r of deploys && this.#session.can('deploys') ? releaseRows(deploys) : []) {
      if (!overdue(r, deploys!)) continue;
      items.push({
        key: `release:${r.key}`,
        page: 'host',
        target: r.label,
        message: `can update to ${r.latest}`,
        action: { label: 'Releases', run: () => void this.#router.navigate(['/host'], { fragment: 'releases' }) },
      });
    }
    return items;
  });
  /** How many items each sidebar entry shows. */
  readonly count = (page: AttentionItem['page']) => this.items().filter((i) => i.page === page).length;

  constructor() {
    const on$ = inject(Integrations).on$;
    // On each login, for the integrations that are on; a logout (or a 401's `lost`) stops it all and clears what it kept,
    // so logging in again in the same tab starts the fetches and the stream afresh.
    toObservable(inject(Session).user)
      .pipe(
        map(Boolean),
        distinctUntilChanged(),
        switchMap((loggedIn) =>
          loggedIn
            ? on$.pipe(
                catchError(() => of(undefined)),
                take(1),
                switchMap((on) => (on ? this.#watch(on) : EMPTY)),
              )
            : defer(() => (this.#clear(), EMPTY)),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  #clear(): void {
    this.#cards.set([]);
    this.#services.set([]);
    this.#checks.set([]);
    this.#deploys.set(null);
  }

  /** Everything kept current while logged in, as one observable: unsubscribing stops it all. */
  #watch(on: { minecraft: boolean; agents: boolean; systemd: boolean; checks: boolean; github: boolean; host: boolean }): Observable<unknown> {
    // Debounced: the stream's replay can hold many changes at once.
    const fetching = <T>(refetch: Subject<void>, url: string, into: (v: T) => void) =>
      refetch.pipe(debounceTime(50), startWith(undefined), switchMap(() => this.#http.get<T>(url).pipe(catchError(() => EMPTY))), tap(into));
    const parts: Observable<unknown>[] = [];
    // Servers come and go with a game connection: a Mod's (minecraft) or an Agent's (agents).
    if (on.minecraft || on.agents) parts.push(fetching<ServerCard[]>(this.#refetchCards, '/api/servers', (v) => this.#cards.set(v)));
    // A restore sends no event, but ends a pack rollback's offer: the cards are fetched again when one starts or ends.
    parts.push(this.#running$.pipe(skip(1), tap(() => this.#refetchCards.next())));
    if (on.systemd) parts.push(fetching<ServiceStatus[]>(this.#refetchServices, '/api/services', (v) => this.#services.set(v)));
    // Releases live on the Host page: without it an item would link nowhere.
    if (on.github && on.host) parts.push(fetching<DeploysAnswer>(this.#refetchDeploys, '/api/deploys', (v) => this.#deploys.set(v)));
    if (on.checks) parts.push(this.#http.get<CheckStatus[]>('/api/checks').pipe(catchError(() => EMPTY), tap((v) => this.#checks.set(v))));
    parts.push(
      this.#events.all$.pipe(
        tap((live) => {
          const { event } = live;
          this.#progress.seen(live);
          if (ofTarget('service')(live) && event.type === 'state') {
            this.#refetchServices.next();
            this.#refetchCards.next(); // a card carries its service's state
          } else if (ofTarget('check')(live) && event.type === 'checked') {
            this.#checks.update((checks) => checks.map((c) => (c.id === event.id ? event.status : c)));
          } else if (ofTarget('deploy')(live)) this.#refetchDeploys.next();
          else if (changesCard(event)) this.#refetchCards.next();
        }),
      ),
    );
    return merge(...parts);
  }

  #cancelRestart({ id, name }: ServerCard): void {
    this.#http.post(`/api/servers/${encodeURIComponent(id)}/restart/cancel`, {}).subscribe({
      next: () => this.#feedback.ok(`${name}'s restart is cancelled.`),
      error: (err: HttpErrorResponse) => {
        this.#feedback.failed(`Cancelling ${name}'s restart`, err);
        this.#refetchCards.next(); // it may have fired or been cancelled elsewhere
      },
    });
  }
}

/** The amber strip above every page: one line per item with its fix beside it; hidden when there are none. */
@Component({
  selector: 'app-attention-strip',
  imports: [DatePipe, HlmButton],
  template: `
    @if (attention.items().length) {
      <ul class="border-b bg-[var(--warn-wash)] px-4 py-2 text-sm md:px-5" data-attention>
        @for (i of attention.items(); track i.key) {
          <li class="flex items-center gap-3 py-0.5" [attr.data-item]="i.key">
            <span class="min-w-0 flex-1 truncate">
              <b>{{ i.target }}</b> {{ i.message }}
              @if (i.at) {
                at {{ i.at | date: 'HH:mm:ss' }}, {{ left(i.at) }}
              }
            </span>
            @if (i.action; as a) {
              <button hlmBtn variant="outline" size="sm" data-fix (click)="a.run()">{{ a.label }}</button>
            }
          </li>
        }
      </ul>
    }
  `,
})
export class AttentionStrip {
  protected readonly attention = inject(Attention);
  readonly #now = signal(Date.now());

  constructor() {
    // ponytail: ticks every second even with nothing pending; cheap.
    const tick = setInterval(() => this.#now.set(Date.now()), 1_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  protected left(at: number): string {
    return restartLeft(at, this.#now());
  }
}
