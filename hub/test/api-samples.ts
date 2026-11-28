// The API contract sample for the Android App (`docs/notes/android-app.md`, "The API types in Kotlin"): one object of
// each answer, card state, service, check, Host and event kind the App reads, and of the push data message, each checked with `satisfies` against
// the hub's real type, so a hub change that removes or renames a field the App reads fails the typecheck here first.
// `api-samples.test.ts` writes them to `test/fixtures/api-samples.json`, which the App's unit tests decode. Add a
// sample when the App starts reading a new type or kind; never loosen one to make it compile.

import type {
  AppDeviceAnswer,
  AppSession,
  CheckStatus,
  CommandOutput,
  FeedEvent,
  HostNow,
  Integrations,
  Me,
  ServerCard,
  ServiceActionAnswer,
  ServiceStatus,
} from '../src/api.ts';
import type { Push } from '../src/push/select.ts';

const AT = 1_800_000_000_000;
const FEATURES = { chat: true, tps: true, quests: true, console: true, update: false, settings: false, upload: false };

const card = (over: Partial<ServerCard>): ServerCard => ({
  id: 'gtnh',
  name: 'GT: New Horizons',
  game: 'minecraft',
  rate: { label: 'TPS', max: 20 },
  online: true,
  hung: false,
  paused: false,
  tps: 19.8,
  players: ['alex', 'sam'],
  uptimeDay: 0.98,
  restart: null,
  lagging: false,
  service: { id: 'gtnh', state: 'active' },
  features: FEATURES,
  packUpdate: { running: false, rolledBack: null },
  ...over,
});

export const SAMPLES = {
  me: [
    { id: 'u1', username: 'alex', owner: true, permissions: [{ permission: 'servers.control', servers: null }] },
    { id: 'u2', username: 'vic', owner: false, permissions: [{ permission: 'servers.control', servers: ['gtnh'] }] },
  ] satisfies Me[],
  appSession: { token: 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FycGx5' } satisfies AppSession,
  appDevice: [{ push: true }, { push: false }] satisfies AppDeviceAnswer[],
  integrations: { minecraft: true, discord: true, web: true, checks: true, host: true, systemd: true, github: true, agents: true, library: true, newServer: true } satisfies Integrations,
  servers: [
    card({}),
    card({ id: 'astral', name: 'Create: Astral', online: false, tps: null, players: [], uptimeDay: null, service: { id: 'astral', state: 'inactive' }, packUpdate: null }),
    card({ restart: { at: AT + 300_000, by: 'alex', stop: false }, lagging: true, tps: 12.4 }),
    card({ hung: true, players: ['alex'], service: { id: 'gtnh', state: 'activating' } }),
    card({ online: false, service: { id: 'gtnh', state: 'failed' }, packUpdate: { running: true, rolledBack: null } }),
    card({ packUpdate: { running: false, rolledBack: { to: '2.7.0', backup: 'backup-2026-11-28--06-00.zip' } } }),
    card({
      id: 'factorio',
      name: 'Factorio',
      game: 'factorio',
      rate: { label: 'UPS', max: 60 },
      paused: true,
      tps: 60,
      players: [],
      service: null,
      features: { ...FEATURES, quests: false, update: true, settings: true, upload: true },
      packUpdate: null,
    }),
  ] satisfies ServerCard[],
  services: [
    { id: 'gtnh', unit: 'gtnh.service', state: 'active', sub: 'running', checks: ['map'] },
    { id: 'caddy', unit: 'caddy.service', state: 'failed', sub: 'failed', checks: [] },
    { id: 'factorio', unit: 'factorio.service', state: null, sub: null, checks: [] },
  ] satisfies ServiceStatus[],
  checks: [
    { id: 'map', url: 'https://map.orrery.run', up: true, ms: 84, error: null, checkedAt: AT, service: 'gtnh' },
    { id: 'site', url: 'https://orrery.run', up: false, ms: 10_000, error: 'timed out', checkedAt: AT, service: null },
    { id: 'new', url: 'https://status.orrery.run', up: null, ms: null, error: null, checkedAt: null, service: null },
  ] satisfies CheckStatus[],
  hosts: [
    { id: 'hub', node: null, sample: { ts: AT, cpu: 0.12, load: [0.4, 0.3, 0.2], memory: { used: 6e9, total: 24e9 }, disks: [{ mount: '/', free: 80e9, total: 200e9 }] } },
    { id: 'friend', node: 'v24.22.2', sample: null },
  ] satisfies HostNow[],
  serviceAction: [{ at: null }, { at: AT + 60_000 }] satisfies ServiceActionAnswer[],
  backupNow: { output: ['Backup started'] } satisfies CommandOutput,
  events: [
    { at: AT, serverId: 'gtnh', type: 'started' },
    { at: AT, serverId: 'gtnh', type: 'stopped' },
    { at: AT, serverId: 'gtnh', type: 'crashed' },
    { at: AT, serverId: 'gtnh', type: 'hung' },
    { at: AT, serverId: 'gtnh', type: 'recovered' },
    { at: AT, serverId: 'gtnh', type: 'lost' },
    { at: AT, serverId: 'gtnh', type: 'join', player: 'alex' },
    { at: AT, serverId: 'gtnh', type: 'leave', player: 'alex' },
    { at: AT, serverId: 'gtnh', type: 'tps', tps: 19.5 },
    { at: AT, serverId: 'factorio', type: 'paused', paused: true },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'info', kind: 'restartScheduled', ms: 300_000, by: 'alex' },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'info', kind: 'restartCancelled', by: 'alex' },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'warning', kind: 'lag', tps: 12.4, label: 'TPS', worst: null },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'good', kind: 'lagRecovered', tps: 19.9, label: 'TPS' },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'info', kind: 'packUpdateStarted', from: '2.7.0', to: '2.8.0', by: 'alex' },
    { at: AT, serverId: 'gtnh', type: 'notice', severity: 'good', kind: 'packUpdateFinished', outcome: 'ok', from: '2.7.0', to: '2.8.0', ms: 600_000 },
    { at: AT, target: 'service', id: 'gtnh', type: 'state', state: 'active', sub: 'running' },
    { at: AT, target: 'check', id: 'map', type: 'checked', status: { id: 'map', url: 'https://map.orrery.run', up: true, ms: 84, error: null, checkedAt: AT, service: 'gtnh' } },
    { at: AT, target: 'host', id: 'hub', type: 'sample', sample: { ts: AT, cpu: 0.2, load: [0.5, 0.4, 0.3], memory: { used: 7e9, total: 24e9 }, disks: [{ mount: '/', free: 79e9, total: 200e9 }] } },
    { at: AT, target: 'check', id: 'site', type: 'notice', severity: 'problem', kind: 'checkDown', url: 'https://orrery.run', error: 'timed out' },
    { at: AT, target: 'check', id: 'site', type: 'notice', severity: 'good', kind: 'checkUp', url: 'https://orrery.run', ms: 90 },
    { at: AT, target: 'service', id: 'caddy', type: 'notice', severity: 'problem', kind: 'serviceFailed', unit: 'caddy.service' },
  ] satisfies FeedEvent[],
  // The FCM data message the hub sends (push/select.ts): the App reads it as string pairs.
  push: [
    { kind: 'problem', tag: 'server:gtnh:state', title: 'gtnh crashed', body: 'It stopped without a clean stop' },
    { kind: 'recovery', tag: 'check:site:checkDown', title: 'Check site is up', body: '90 ms' },
  ] satisfies Push[],
};
