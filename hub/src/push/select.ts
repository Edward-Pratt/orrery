// Which live events reach the App's phones, and what each says (`pushOf`): by the `severity` every notice carries,
// `problem` and `warning` as a Problem (Android priority high, the sounding channel), `good` as a Recovery (normal,
// the silent one), `info` never; server lifecycle `crashed`, `hung` and `lost` are Problems and `recovered` a Recovery
// (a clean `stopped` is not: an admin usually did it). Left out whatever their severity: `saveUpload` (the dashboard's
// own progress, watched as it runs) and `backupFinished` (every Backup; a failed one is still a Problem). Each carries
// a `tag`, shared by a problem and its recovery (per server or target and pair), so the App replaces one with the
// other. Title and body are fixed words with ids, names, versions and numbers only: never an error, a detail, a
// reason, a check's URL or a log line, since a push goes through Google; each is cut (`cut`: control characters
// out, at most 100 characters a title, 200 a body), well inside FCM's 4 KB. Pure.

import { formatBytes } from '../units.ts';
import type { HubEvent, LiveEvent, Notice, TargetEvent } from '../servers/servers.ts';

export type Push = { kind: 'problem' | 'recovery'; tag: string; title: string; body: string };

const NEVER = new Set<string>(['saveUpload', 'backupFinished']);
/** A recovery's problem, where their kinds differ: they share the problem's tag. */
const PAIR: Record<string, string> = {
  lagRecovered: 'lag',
  verificationOn: 'verificationOff',
  checkUp: 'checkDown',
  memoryOk: 'memoryHigh',
  diskOk: 'diskLow',
  agentBack: 'agentLost',
  eventsOn: 'eventsOff',
  offhostCopyOk: 'offhostCopyFailed',
  offhostCopyLate: 'offhostCopyFailed',
};
/** A string from an Agent (a mount), fit for one line. */
const plain = (s: string) => s.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 64);
/** What goes out: control characters out (a version an Agent reported can hold any), cut to `max`. */
const cut = (p: Push): Push => ({ ...p, title: p.title.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100), body: p.body.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 200) });

type Text = [title: string, body: string];

function serverText(id: string, n: Notice): Text {
  switch (n.kind) {
    case 'lag':
      return [`${id} is lagging`, `TPS ${n.tps.toFixed(1)}`];
    case 'lagRecovered':
      return [`${id} is back to speed`, `TPS ${n.tps.toFixed(1)}`];
    case 'restartFailed':
      return [`${id} failed to restart`, 'The restart did not go through'];
    case 'backupFailed':
      return [`${id}: a backup failed`, 'See the dashboard for why'];
    case 'backupOverdue':
      return [`${id}: backups are overdue`, `None for ${Math.round(n.hours)} h`];
    case 'backupsMissing':
      return [`${id}: no backups found`, 'Its backups folder holds none'];
    case 'lowDisk':
      return [`${id}: low disk`, `${formatBytes(n.free)} free (limit ${n.minFreeGB} GB)`];
    case 'verificationOff':
      return [`${id}: user verification is off`, 'Names are not checked against factorio.com'];
    case 'verificationOn':
      return [`${id}: user verification is on`, 'Names are checked again'];
    case 'settingsRolledBack':
      return [`${id}: game settings put back`, 'The last good settings are back after a failed start'];
    case 'restoreRolledBack':
      return [`${id}: restore rolled back`, 'The restored save did not start: the previous world is back'];
    case 'restoreFailed':
      return [`${id}: restored save failed`, 'It did not start, and it is still the save the next start loads'];
    case 'packUpdateFinished':
      return n.outcome === 'ok' ? [`${id} updated`, `${n.from} to ${n.to}`] : [`${id}: pack update ${n.outcome}`, `${n.from} to ${n.to}`];
    default:
      return [`${id}: ${n.kind}`, 'See the dashboard'];
  }
}

type TargetNoticeEvent = Extract<TargetEvent, { type: 'notice' }>;

function targetText(e: TargetNoticeEvent): Text {
  const { id } = e;
  switch (e.kind) {
    case 'checkDown':
      return [`Check ${id} is down`, 'It does not answer']; // never its URL: it can hold a credential
    case 'checkUp':
      return [`Check ${id} is up`, `${e.ms} ms`];
    case 'memoryHigh':
      return [`${id}: memory high`, `${e.percent}% for ${e.minutes} min`];
    case 'memoryOk':
      return [`${id}: memory ok`, `${e.percent}%`];
    case 'diskLow':
      return [`${id}: low disk`, `${plain(e.mount)}: ${formatBytes(e.free)} free (limit ${e.minFreeGB} GB)`];
    case 'diskOk':
      return [`${id}: disk ok`, `${plain(e.mount)}: ${formatBytes(e.free)} free`];
    case 'serviceFailed':
      return [`Service ${id} failed`, e.unit];
    case 'agentLost':
      return [`${id}: agent lost`, `${e.name} is not connected`];
    case 'agentBack':
      return [`${id}: agent back`, `${e.name} is connected`];
    case 'eventsOff':
      return [`${id}: game events off`, `${e.name} stopped sending them`];
    case 'eventsOn':
      return [`${id}: game events on`, `${e.name} sends them again`];
    case 'deployFinished':
      return e.outcome === 'ok' ? [`${e.to} deployed`, `${e.part} on ${id}`] : [`${e.to}: deploy ${e.outcome}`, `${e.part} on ${id}`];
    case 'offhostCopyFailed':
      return ['Off-host copy failed', 'See the dashboard for why'];
    case 'offhostCopyLate':
      return ['Off-host copy is late', e.hours === null ? 'None yet' : `None for ${Math.round(e.hours)} h`];
    case 'offhostCopyOk':
      return ['Off-host copy ok', 'A copy went through'];
    default:
      return [`${id}: ${e.kind}`, 'See the dashboard'];
  }
}

/** The lifecycle events pushed: their kind, the title's verb and the body. */
const LIFECYCLE: Partial<Record<string, [Push['kind'], string, string]>> = {
  crashed: ['problem', 'crashed', 'It stopped without a clean stop'],
  hung: ['problem', 'hung', 'It stopped answering'],
  lost: ['problem', 'lost', 'Its connection to the hub dropped'],
  recovered: ['recovery', 'recovered', 'It answers again'],
};

const kindOf = (severity: Notice['severity']): Push['kind'] | undefined =>
  severity === 'problem' || severity === 'warning' ? 'problem' : severity === 'good' ? 'recovery' : undefined;

/** The push an event makes, or undefined: most events make none. */
export function pushOf(e: LiveEvent): Push | undefined {
  const push = 'serverId' in e ? serverPush(e) : targetPush(e);
  return push && cut(push);
}

function targetPush(e: TargetEvent): Push | undefined {
  if (e.type !== 'notice' || NEVER.has(e.kind)) return undefined;
  const kind = kindOf(e.severity);
  if (!kind) return undefined;
  const [title, body] = targetText(e);
  const pair = PAIR[e.kind] ?? e.kind;
  return { kind, tag: `${e.target}:${e.id}:${pair}${e.kind === 'diskLow' || e.kind === 'diskOk' ? `:${plain(e.mount)}` : ''}`, title, body };
}

function serverPush(e: HubEvent): Push | undefined {
  const lifecycle = LIFECYCLE[e.type];
  if (lifecycle) return { kind: lifecycle[0], tag: `server:${e.serverId}:state`, title: `${e.serverId} ${lifecycle[1]}`, body: lifecycle[2] };
  if (e.type !== 'notice' || NEVER.has(e.kind)) return undefined;
  const kind = kindOf(e.severity);
  if (!kind) return undefined;
  const [title, body] = serverText(e.serverId, e);
  return { kind, tag: `server:${e.serverId}:${PAIR[e.kind] ?? e.kind}`, title, body };
}
