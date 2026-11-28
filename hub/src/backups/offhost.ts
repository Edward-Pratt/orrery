// `OffhostCopy`: reads the off-host copy job's status file (`deploy/offhost-copy.sh`, docs/notes/offhost-copies.md)
// at start and every 10 minutes, and keeps the last Off-host copy's state (`last()`): ok (a `partial` copy too, and
// fewer than `FAILURES_TOLD` failed runs in a row after a good copy within `maxAgeHours`: the copy target may sleep or
// reboot), failed (from the `FAILURES_TOLD`th failed run in a row, `error` its last log line; or the file is
// unreadable or malformed: `error` says why) or late (no file yet, or the last good copy over `maxAgeHours` ago). On each change of state it publishes a target notice about the hub's
// Host (`offhostCopyFailed`, `offhostCopyLate`, `offhostCopyOk`): a problem at once, from the first read too; ok only
// after a problem. The file is the job's, written as the hub's user; still, nothing in it is a path or a command:
// it drives display and notices only, and its strings are cut. Hub core.

import { readFile } from 'node:fs/promises';
import type { OffhostCopyConfig } from '../config.ts';
import type { ServerHub } from '../servers/servers.ts';
import type { OffhostCopyStatus } from '../types.ts';
export type { OffhostCopyStatus } from '../types.ts';

const READ_MS = 10 * 60_000;
const HOUR = 60 * 60_000;
/** The status file the job writes is a few KB; anything bigger isn't its. */
const MAX_BYTES = 64 * 1024;
/** A log line in a notice or a field: the job keeps 20 lines of restic's stderr. */
const ERROR_CHARS = 300;
const OUTCOMES = ['ok', 'partial', 'failed'] as const;
/** Failed runs in a row (hourly) before the hub says copies fail: one or two are the copy target asleep or rebooting. */
export const FAILURES_TOLD = 3;
type Outcome = (typeof OUTCOMES)[number];

/** The job's file, checked field by field; a string saying what is wrong otherwise. */
type JobStatus = {
  outcome: Outcome;
  finished: number;
  lastOk: number | null;
  failures: number;
  snapshot: string | null;
  added: number | null;
  log: string[];
};

const cut = (s: string) => (s.length > ERROR_CHARS ? `${s.slice(0, ERROR_CHARS - 1)}…` : s);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Parses the job's status file: its outcome, end time, snapshot and log; a reason when it isn't one. */
export function parseJobStatus(text: string): JobStatus | string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return 'not JSON';
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'not an object';
  const o = v as Record<string, unknown>;
  if (!OUTCOMES.includes(o.outcome as Outcome)) return 'no outcome';
  if (typeof o.finished !== 'number' || !Number.isFinite(o.finished)) return 'no finish time';
  const snapshot = typeof o.snapshot === 'string' && /^[0-9a-f]{1,64}$/.test(o.snapshot) ? o.snapshot : null;
  const log = Array.isArray(o.log) ? o.log.filter((l): l is string => typeof l === 'string').slice(-20).map(cut) : [];
  const failures = count(o.failures) ?? (o.outcome === 'failed' ? FAILURES_TOLD : 0); // an older file: told at once
  const lastOk = count(o.lastOk) ?? (o.outcome === 'failed' ? null : o.finished);
  return { outcome: o.outcome as Outcome, finished: o.finished, lastOk, failures: Math.floor(failures), snapshot, added: count(o.added), log };
}

/** What the read status means at `now`: the state the hub shows and warns about. */
export function offhostState(job: JobStatus | string | null, maxAgeHours: number, now: number): OffhostCopyStatus {
  const none = { outcome: null, finished: null, lastOk: null, failures: 0, snapshot: null, added: null };
  if (job === null) return { ...none, state: 'late', error: null };
  if (typeof job === 'string') return { ...none, state: 'failed', error: `status file unreadable: ${job}` };
  const { outcome, finished, lastOk, failures, snapshot, added, log } = job;
  const base = { outcome, finished, lastOk, failures, snapshot, added };
  // restic's fatal line is its last (the job adds its hint after it); a partial copy's unreadable file is its first.
  const error = outcome === 'failed' ? (log.at(-1) ?? 'the copy failed') : outcome === 'partial' ? (log[0] ?? 'a file could not be read') : null;
  if (outcome === 'failed' && failures >= FAILURES_TOLD) return { ...base, state: 'failed', error };
  const late = lastOk === null || now - lastOk > maxAgeHours * HOUR;
  return { ...base, state: late ? 'late' : 'ok', error };
}

/** Reads the file; null when it doesn't exist yet, a reason when it can't be read or isn't the job's. */
async function readStatus(path: string): Promise<JobStatus | string | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : `can't read it (${(err as NodeJS.ErrnoException).code ?? 'error'})`;
  }
  return text.length > MAX_BYTES ? 'too big' : parseJobStatus(text);
}

export class OffhostCopy {
  #hub: Pick<ServerHub, 'publishTarget'>;
  #hostId: string;
  #cfg: OffhostCopyConfig;
  #now: () => number;
  #last: OffhostCopyStatus | null = null;
  #timer: NodeJS.Timeout | undefined;

  constructor(hub: Pick<ServerHub, 'publishTarget'>, hostId: string, cfg: OffhostCopyConfig, now = Date.now) {
    this.#hub = hub;
    this.#hostId = hostId;
    this.#cfg = cfg;
    this.#now = now;
  }

  start(): void {
    void this.read();
    this.#timer = setInterval(() => void this.read(), READ_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  /** The state at the last read; null before the first. */
  last(): OffhostCopyStatus | null {
    return this.#last && { ...this.#last };
  }

  /** Reads the file now and tells a change of state. Never throws. */
  async read(): Promise<void> {
    const next = offhostState(await readStatus(this.#cfg.status), this.#cfg.maxAgeHours, this.#now());
    const was = this.#last?.state ?? null;
    this.#last = next;
    if (next.state === was) return;
    const id = this.#hostId;
    if (next.state === 'failed') {
      this.#hub.publishTarget({ target: 'host', id, type: 'notice', severity: 'problem', kind: 'offhostCopyFailed', error: next.error! });
    } else if (next.state === 'late') {
      const hours = next.lastOk === null ? null : Math.floor((this.#now() - next.lastOk) / HOUR);
      this.#hub.publishTarget({ target: 'host', id, type: 'notice', severity: 'problem', kind: 'offhostCopyLate', hours });
    } else if (was !== null) {
      this.#hub.publishTarget({ target: 'host', id, type: 'notice', severity: 'good', kind: 'offhostCopyOk', snapshot: next.snapshot, added: next.added });
    }
  }
}
