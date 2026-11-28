// The hub host's Off-host copy in Discord: `/backup status` and the daily summary's field (`formatOffhost`), and the
// alerts channel's notices when copies fail, are late, and go through again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { APIEmbed } from 'discord.js';
import { formatBackupStatus, formatOffhost } from '../../src/discord/format-stats.ts';
import { formatSummary } from '../../src/discord/format.ts';
import { formatTargetEvent } from '../../src/discord/format-target.ts';
import type { TargetEvent } from '../../src/servers/servers.ts';
import type { OffhostCopyStatus } from '../../src/types.ts';
import { first } from './format-fixtures.ts';

const HOUR = 3_600_000;
const now = Date.UTC(2026, 10, 28, 12);
const ok: OffhostCopyStatus = { state: 'ok', outcome: 'ok', finished: now - 2 * HOUR, lastOk: now - 2 * HOUR, failures: 0, snapshot: 'a1b2c3d4', added: 120 * 1024 ** 2, error: null };
const tried = { outcome: 'failed', finished: now, snapshot: null, added: null, error: 'Fatal: **no** repo' } as const;

test('formatOffhost says when the last copy was, what it added and its snapshot, or what is wrong', () => {
  assert.equal(formatOffhost(ok, now), '2 h ago, 120.0 MB added (a1b2c3d4)');
  assert.equal(formatOffhost({ ...ok, outcome: 'partial', error: '/srv/x.zip: permission denied' }, now), '2 h ago, 120.0 MB added (a1b2c3d4); some files unreadable: /srv/x.zip: permission denied');
  assert.equal(formatOffhost({ ...ok, ...tried, failures: 1 }, now), 'the last good copy 2 h ago; the last try failed: Fatal: \\*\\*no\\*\\* repo');
  assert.equal(formatOffhost({ ...ok, ...tried, state: 'failed', failures: 3 }, now), '❌ failing, the last good copy 2 h ago; the last 3 tries failed: Fatal: \\*\\*no\\*\\* repo');
  assert.equal(formatOffhost({ ...ok, state: 'late', lastOk: now - 30 * HOUR }, now), '⚠️ late: the last good copy was 1 d 6 h ago');
  const none = { state: 'late', outcome: null, finished: null, lastOk: null, failures: 0, snapshot: null, added: null, error: null } as const;
  assert.equal(formatOffhost(none, now), '⚠️ none yet');
});

test('/backup status and the daily summary end with the off-host copy when the answer has one', () => {
  const backups = [{ name: '2026-11-28-10-00-00.zip', size: 4 * 1024 ** 3, mtimeMs: now - HOUR }];
  const status = first(formatBackupStatus(backups, now, null, ok));
  assert.deepEqual(status.fields!.at(-1), { name: 'Off-host copy', value: '2 h ago, 120.0 MB added (a1b2c3d4)', inline: false });
  assert.notEqual(first(formatBackupStatus(backups, now, null)).fields!.at(-1)!.name, 'Off-host copy');
  assert.equal(first(formatBackupStatus([], now, null, ok)).fields![0]!.name, 'Off-host copy'); // none on disk, still told

  const summary = { day: '2026-11-27', uptime: 1, peak: 2, unique: 2, totalMs: HOUR, top: [], starts: 0, crashes: 0, offhost: ok };
  assert.deepEqual(first(formatSummary('GTNH', summary, now)).fields!.at(-1), { name: 'Off-host copy', value: '2 h ago, 120.0 MB added (a1b2c3d4)', inline: false });
});

test('the alerts channel hears a failed, a late and a recovered off-host copy, naming the host', () => {
  const at = { target: 'host', id: 'oracle', type: 'notice' } as const;
  const titles = [
    { ...at, severity: 'problem', kind: 'offhostCopyFailed', error: 'Fatal: `x` [a](b)' },
    { ...at, severity: 'problem', kind: 'offhostCopyLate', hours: 27 },
    { ...at, severity: 'problem', kind: 'offhostCopyLate', hours: null },
    { ...at, severity: 'good', kind: 'offhostCopyOk', snapshot: 'a1b2c3d4', added: 1024 ** 2 },
  ].map((e) => (formatTargetEvent(e as TargetEvent) as { embeds: APIEmbed[] }).embeds[0]!.title);
  assert.deepEqual(titles, [
    '❌ Host oracle: the off-host copy failed: Fatal: \\`x\\` \\[a](b)',
    '⚠️ Host oracle: no off-host copy for 27 h',
    '⚠️ Host oracle: no off-host copy yet',
    '✅ Host oracle: off-host copies are going through again (1.0 MB added)',
  ]);
});
