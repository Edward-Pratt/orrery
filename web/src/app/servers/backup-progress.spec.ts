import { TestBed } from '@angular/core/testing';
import type { LiveEvent } from '@hub/api';
import { BackupProgress } from './backup-progress';

const finished = (serverId: string): LiveEvent => ({ at: 0, serverId, type: 'notice', severity: 'good', kind: 'backupFinished', detail: 'done' });

describe('BackupProgress', () => {
  it("ignores a replay of the last backup's notice, and ends on the next one", () => {
    const progress = TestBed.inject(BackupProgress);
    progress.seen({ id: 5, event: finished('gtnh') }); // the last backup, before this one began
    progress.begin('gtnh', 'backup');
    progress.seen({ id: 5, event: finished('gtnh') }); // a new stream (the server page opened again) replays it
    expect(progress.running()).toEqual({ gtnh: 'backup' });
    progress.seen({ id: 6, event: finished('other') });
    expect(progress.running()).toEqual({ gtnh: 'backup' });
    progress.seen({ id: 7, event: finished('gtnh') });
    expect(progress.running()).toEqual({});
  });

  const job = { save: 'a.zip', by: 'alex', started: 0, steps: [{ step: 'restore' as const, state: 'waiting' as const, detail: '' }], ended: null };
  const rolledBack = (at: number): LiveEvent => ({ at, serverId: 'space', type: 'notice', severity: 'problem', kind: 'restoreRolledBack', name: 'Space Age', save: 'restored-a.zip', detail: 'no' });

  it("doesn't bring back a dismissed rollback a new stream replays, nor one from before the page loaded", () => {
    const progress = TestBed.inject(BackupProgress);
    progress.seen({ id: 3, event: rolledBack(0) }); // the login stream's replay of an old one
    expect(progress.rolledBack()).toEqual({});
    progress.seen({ id: 4, event: rolledBack(Date.now()) });
    expect(progress.rolledBack()['space']?.save).toBe('restored-a.zip');
    progress.dismiss('space');
    progress.seen({ id: 4, event: rolledBack(Date.now()) }); // the server page opened again
    expect(progress.rolledBack()).toEqual({});
    progress.begin('space', 'restore', job);
    progress.seen({ id: 4, event: rolledBack(Date.now()) });
    expect(progress.rolledBack()).toEqual({});
  });

  it("follows a restore job's steps, and a step's notice with no job here doesn't end a backup", () => {
    const progress = TestBed.inject(BackupProgress);
    progress.begin('space', 'backup');
    progress.seen({ id: 1, event: { at: 0, serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: 'x', step: 'gate', state: 'done', detail: '' } });
    expect(progress.running()).toEqual({ space: 'backup' });
    progress.begin('space', 'restore', job);
    progress.seen({ id: 2, event: { at: 0, serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: 'a.zip', step: 'restore', state: 'done', detail: '' } });
    expect(progress.running()).toEqual({});
    expect(progress.restores()['space']?.ended).toBe('ok');
  });
});
