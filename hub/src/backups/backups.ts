// `listBackups`, `freeBytes`, `growthPerDay`, `backupStats`, `BackupWatcher` (missing-backup and low-disk watchdog
// over each server's Backup source; for a server an Agent runs, which saves only after play, a save is overdue only
// once someone has played since the newest (`played`, from `db.sessionsSince`), and none is before its first push;
// turns the game's backup events, a Mod's or an Agent's save written, into finished/failed notices). Hub core.

import { lstat, readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { ServerHub } from '../servers/servers.ts';
import type { Backup, BackupStats } from '../types.ts';
export type { Backup, BackupStats } from '../types.ts';

/**
 * Backup names, both moved into place when finished: ServerUtilities' "<YYYY-MM-DD-HH-MM-SS>.zip", and FTB Backups 2's
 * unpadded "<Y>-<M>-<D>_<h>-<m>-<s>.zip" (a Fabric pack's). As `deploy/restore-backup.sh`'s `NAME_RE`. Listed by time.
 */
const BACKUP_NAME = /^(?:\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}|\d{4}-\d{1,2}-\d{1,2}_\d{1,2}-\d{1,2}-\d{1,2}).*\.zip$/;
const WATCHDOG_MS = 10 * 60_000;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;

/** Finished backups in a folder, newest first. Skips staging files, folders and symlinks; never throws. */
export async function listBackups(dir: string): Promise<Backup[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const found: Backup[] = [];
  for (const name of names) {
    if (!BACKUP_NAME.test(name)) continue;
    try {
      const st = await lstat(join(dir, name));
      if (st.isFile()) found.push({ name, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // deleted between readdir and lstat (e.g. old backups being pruned)
    }
  }
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/** Bytes per day from the oldest backup to the newest (negative if shrinking); null if under a day apart. */
export function growthPerDay(backups: Backup[]): number | null {
  const newest = backups[0];
  const oldest = backups.at(-1);
  if (!newest || !oldest) return null;
  const days = (newest.mtimeMs - oldest.mtimeMs) / DAY;
  return days < 1 ? null : (newest.size - oldest.size) / days;
}

/** Bytes free (for non-root users) and in total on the filesystem holding `dir`; null if it can't be read. Never throws. */
export async function diskSpace(dir: string): Promise<{ free: number; total: number } | null> {
  try {
    const s = await statfs(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

/** Free bytes (for non-root users) on the filesystem holding `dir`; null if it can't be read. Never throws. */
export async function freeBytes(dir: string): Promise<number | null> {
  return (await diskSpace(dir))?.free ?? null;
}

/** Count, total size, free space and growth; null if `dir` isn't a folder (no backups line at all). Never throws. */
export async function backupStats(dir: string): Promise<BackupStats | null> {
  if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) return null;
  const backups = await listBackups(dir);
  return {
    count: backups.length,
    total: backups.reduce((sum, b) => sum + b.size, 0),
    free: await freeBytes(dir),
    growth: growthPerDay(backups),
  };
}

/**
 * Warns when backups stop appearing (in a backup folder, or among an Agent's saves), and when their disk runs low;
 * turns the game's backup events (ServerUtilities' own "done"/"failed" log lines, an Agent's save written or not)
 * into finished/failed notices. Hub core: notices go on the hub's event stream; `list` and `free` (each server's
 * Backup source) are injected so tests needn't touch disk.
 */
export class BackupWatcher {
  #hub: Pick<ServerHub, 'on' | 'publish'>;
  #list: (serverId: string) => Promise<Backup[]>;
  #free: (serverId: string) => Promise<number | null>;
  #watchdogs = new Map<string, NodeJS.Timeout>();
  #overdue = new Set<string>();
  #lowDisk = new Set<string>();

  constructor(
    hub: Pick<ServerHub, 'on' | 'publish'>,
    list: (serverId: string) => Promise<Backup[]>,
    free: (serverId: string) => Promise<number | null>,
  ) {
    this.#hub = hub;
    this.#list = list;
    this.#free = free;
    hub.on('event', (e) => {
      if (e.type !== 'backup') return;
      hub.publish(
        e.serverId,
        e.ok ? { severity: 'good', kind: 'backupFinished', detail: e.detail } : { severity: 'problem', kind: 'backupFailed', detail: e.detail },
      );
    });
  }

  /**
   * Every 10 minutes: warn once if the newest backup is older than `maxAgeHours` (when set), and once if free
   * space is under `minFreeGB`. Each re-arms when the problem clears. `played`: whether anyone played since a time
   * (the newest Backup's). Backups are made only after play (an Agent's saves, FTB Backups 2's, and a server stopped
   * for days while another runs one at a time makes none), so none is overdue while nobody has played since the
   * newest; with none at all, "missing" once anyone has played (`played(0)`). `waitsForFirst`, for a server an Agent
   * runs: none is due before its first push either (Factorio can't start without one, and an Agent that hasn't pushed
   * its saves since the hub started is away, which has its own notices).
   */
  watchdog(
    serverId: string,
    limits: { maxAgeHours?: number; minFreeGB: number; played?: (since: number) => boolean; waitsForFirst?: boolean },
  ): void {
    clearInterval(this.#watchdogs.get(serverId));
    const check = async () => {
      if (limits.maxAgeHours !== undefined) {
        const newest = (await this.#list(serverId))[0];
        const age = newest ? Date.now() - newest.mtimeMs : Infinity;
        // None is due while nobody has played since the newest (nor, from an Agent, before it pushed any).
        const due = !limits.played || (newest ? limits.played(newest.mtimeMs) : !limits.waitsForFirst && limits.played(0));
        if (!due || age <= limits.maxAgeHours * HOUR) {
          this.#overdue.delete(serverId);
        } else if (!this.#overdue.has(serverId)) {
          this.#overdue.add(serverId);
          this.#hub.publish(
            serverId,
            newest
              ? { severity: 'warning', kind: 'backupOverdue', hours: Math.floor(age / HOUR), newest: newest.name }
              : { severity: 'warning', kind: 'backupsMissing' },
          );
        }
      }
      const free = await this.#free(serverId);
      if (free === null) return;
      if (free >= limits.minFreeGB * GB) {
        this.#lowDisk.delete(serverId);
      } else if (!this.#lowDisk.has(serverId)) {
        this.#lowDisk.add(serverId);
        this.#hub.publish(serverId, { severity: 'warning', kind: 'lowDisk', free, minFreeGB: limits.minFreeGB });
      }
    };
    this.#watchdogs.set(serverId, setInterval(() => void check(), WATCHDOG_MS));
  }

  /** Clears every timer (hub shutdown). */
  stop(): void {
    for (const timer of this.#watchdogs.values()) clearInterval(timer);
    this.#watchdogs.clear();
  }
}
