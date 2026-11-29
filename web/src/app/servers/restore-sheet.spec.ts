import { TestBed } from '@angular/core/testing';
import type { BackupsAnswer, Me, SaveInfo, ServiceStatus } from '@hub/api';
import { Feedback } from '../feedback';
import { dialog, dialogButton, OWNER, until } from '../testing';
import { CARD, FACTORIO, setup } from './server.testing';

describe("restoring a factorio server's save", () => {
  const GB = 1024 ** 3;
  const NAME = 'orrery-2026-10-31T12-00-00Z.zip';
  const SAVES: BackupsAnswer = {
    configured: true,
    backups: [{ name: NAME, size: GB, mtimeMs: new Date(2026, 9, 31, 12, 0).getTime(), kind: 'named', current: false }],
    free: 40 * GB,
    growth: null,
    minFree: 10 * GB,
  };
  const RUNNING: ServiceStatus = { id: 'factorio', unit: 'factorio.service', state: 'active', sub: 'running', checks: [] };
  const STOPPED: ServiceStatus = { ...RUNNING, state: 'inactive', sub: 'dead' };
  const INFO: SaveInfo = { version: '2.0.72', mods: [{ name: 'base', version: '2.0.72' }, { name: 'space-age', version: '2.0.72' }, { name: 'foo', version: '1.0.0' }], missing: [], refusal: null };
  const INFO_URL = `/api/servers/space/saves/${NAME}/info`;
  const q = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
  const text = (s: string) => q(s)?.textContent?.replace(/\s+/g, ' ').trim();
  type Page = Awaited<ReturnType<typeof setup>>;

  afterEach(() => document.querySelectorAll('.cdk-overlay-container > *').forEach((n) => n.remove()));

  /** The Saves tab with the save's ⋯ Restore clicked: the sheet is open, its info request pending. */
  async function openSheet(service: ServiceStatus, me: Me = OWNER, card = FACTORIO): Promise<Page> {
    const page = await setup('/space/backups', { ...card, online: service.state === 'active' }, service, { backups: SAVES }, me);
    page.el.querySelector<HTMLButtonElement>('[data-backup-more]')!.click();
    await until(() => !!q('[data-restore]'), page.render);
    q<HTMLButtonElement>('[data-restore]')!.click();
    await until(() => !!q('[data-restore-sheet]'), page.render);
    return page;
  }
  const tick = async (page: Page, s: string) => (q<HTMLInputElement>(s)!.click(), await page.render());
  /** Restore…, then the typed name in the confirm; the request is then pending. */
  async function confirm(page: Page) {
    q<HTMLButtonElement>('[data-restore-go]')!.click();
    await until(() => !!q('[data-confirm-typed]'), page.render);
    const typed = q<HTMLInputElement>('[data-confirm-typed]')!;
    typed.value = 'Space Age';
    typed.dispatchEvent(new Event('input'));
    await page.render();
    dialogButton('ok').click();
    await page.render();
  }
  const steps = () => [...document.querySelectorAll('[data-restore-sheet] [data-step]')].map((s) => [s.getAttribute('data-step'), s.getAttribute('data-state')]);

  it("reads the save first, says what a restore keeps, and stops and starts the server around it, following the job's steps", async () => {
    const page = await openSheet(RUNNING);
    expect(q('[data-info-loading]')).not.toBeNull();
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(true);
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    expect(text('[data-info]')).toBe('Made with Factorio 2.0.72 · 1 mod');
    expect(text('[data-restore-about]')).toContain('kept as a pre-restore save (orrery-pre-restore-<time>.zip');
    expect(text('[data-restore-about]')).toContain('the Agent moves it aside and the previous world loads again');
    expect(q<HTMLInputElement>('[data-restore-stop]')!.checked).toBe(true);
    expect(text('[data-restore-countdown]')).toBe('1 player is online: the 5-minute countdown in game applies.');
    expect(q<HTMLInputElement>('[data-restore-start]')!.checked).toBe(true);
    await tick(page, '[data-restore-stop]');
    expect(text('[data-restore-needs-stop]')).toContain('Restoring needs factorio.service stopped');
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(true);
    await tick(page, '[data-restore-stop]');

    await confirm(page);
    const req = page.backend.expectOne('/api/servers/space/restore');
    expect(req.request.body).toEqual({ name: NAME, stop: true, start: true });
    await until(() => page.events.requests.length > 0);
    // A step's notice may beat the 202.
    page.events.push(1, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'stop', state: 'running', detail: 'Countdown: 5 minutes' });
    req.flush({ steps: ['stop', 'restore', 'start', 'gate'] });
    await until(() => steps()[0]?.[1] === 'running', page.render);
    expect(steps()).toEqual([['stop', 'running'], ['restore', 'waiting'], ['start', 'waiting'], ['gate', 'waiting']]);
    expect(page.text(page.el.querySelector('[data-progress]'))).toBe(`Restoring ${NAME}…`);

    page.events.push(2, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'stop', state: 'done', detail: '' });
    page.events.push(3, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'restore', state: 'done', detail: '' });
    page.events.push(4, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'start', state: 'done', detail: '' });
    // The gate's save is the restored copy: the job is matched by server.
    page.events.push(5, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: `restored-20261031T120000Z-${NAME}`, step: 'gate', state: 'running', detail: '' });
    await until(() => steps()[3][1] === 'running', page.render);
    expect(page.el.querySelector('[data-progress]')).not.toBeNull();
    page.events.push(6, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: `restored-20261031T120000Z-${NAME}`, step: 'gate', state: 'done', detail: 'Loaded' });
    await until(() => !page.el.querySelector('[data-progress]'), page.render);
    expect(text('[data-restore-done]')).toBe(`Done: Space Age started with ${NAME}.`);
  });

  it('needs the tick to drop missing mods, then sends exactly those; stopped with Start unticked it is the restore as before', async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush({ ...INFO, missing: ['foo', 'bar'] });
    await page.render();
    expect(text('[data-info-missing] p')).toBe('Missing on this server: foo, bar. Restoring drops their content for good.');
    expect(text('[data-info-missing] label')).toBe('Restore anyway, dropping foo, bar');
    expect(q('[data-restore-stop]')).toBeNull(); // stopped already
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(true);
    await tick(page, '[data-info-drop]');
    await tick(page, '[data-restore-start]');
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(false);
    await confirm(page);
    const req = page.backend.expectOne('/api/servers/space/restore');
    expect(req.request.body).toEqual({ name: NAME, dropMods: ['foo', 'bar'] });
    req.flush({ output: [] });
    await page.render();
    expect(page.el.querySelector('[data-progress]')).toBeNull();
    expect(q('[data-restore-sheet]')).toBeNull();
  });

  it("shows the Agent's refusal and won't restore; an unread mod list says mods aren't checked", async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush({ ...INFO, mods: null, refusal: "made with Factorio 2.2.0, newer than this server's 2.1.24" });
    await page.render();
    expect(text('[data-info-refusal]')).toBe("made with Factorio 2.2.0, newer than this server's 2.1.24");
    expect(text('[data-info-no-mods]')).toBe("Its mod list couldn't be read: mods aren't checked.");
    expect(text('[data-info]')).toBe('Made with Factorio 2.0.72');
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(true);
  });

  it("shows why the save couldn't be read, muted, and still restores without dropping anything", async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush("Space Age's Agent runs agent-v1.5.0: reading a save needs a newer one.", { status: 409, statusText: 'Conflict' });
    await page.render();
    expect(text('[data-info-error]')).toContain("Space Age's Agent runs agent-v1.5.0: reading a save needs a newer one.");
    expect(q('[data-info-error]')!.classList).toContain('text-muted-foreground');
    await tick(page, '[data-restore-start]');
    expect(q<HTMLButtonElement>('[data-restore-go]')!.disabled).toBe(false);
    await confirm(page);
    expect(page.backend.expectOne('/api/servers/space/restore').request.body).toEqual({ name: NAME });
  });

  it('a cancelled confirm goes back to the sheet as it was; a refused job goes back to its form with a toast', async () => {
    const page = await openSheet(STOPPED);
    const failed = vi.spyOn(TestBed.inject(Feedback), 'failed');
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    q<HTMLButtonElement>('[data-restore-go]')!.click();
    await until(() => !!dialog(), page.render);
    expect(dialog()?.textContent).toContain(`The current world is kept as a pre-restore save and ${NAME} is copied as the newest`);
    dialogButton('cancel').click();
    await until(() => !!q('[data-restore-sheet]'), page.render);
    expect(q<HTMLInputElement>('[data-restore-start]')!.checked).toBe(true);

    await confirm(page);
    page.backend.expectOne('/api/servers/space/restore').flush('Space Age is updating', { status: 409, statusText: 'Conflict' });
    await until(() => !!q('[data-restore-go]'), page.render);
    expect(failed).toHaveBeenCalledWith(`Restoring ${NAME}`, expect.objectContaining({ error: 'Space Age is updating' }));
    expect(page.el.querySelector('[data-progress]')).toBeNull();
  });

  it('says in red when the server didn\'t start with the save and the Agent put the previous world back', async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    await confirm(page);
    page.backend.expectOne('/api/servers/space/restore').flush({ steps: ['restore', 'start', 'gate'] });
    await until(() => page.events.requests.length > 0);
    const copy = `restored-20261031T120000Z-${NAME}`;
    page.events.push(1, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'restore', state: 'done', detail: '' });
    page.events.push(2, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'start', state: 'done', detail: '' });
    page.events.push(3, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: copy, step: 'gate', state: 'failed', detail: 'Error: mod foo failed' });
    page.events.push(4, { serverId: 'space', type: 'notice', severity: 'problem', kind: 'restoreRolledBack', name: 'Space Age', save: copy, detail: 'Error: mod foo failed' });
    await until(() => !!page.el.querySelector('[data-restore-rolled-back]'), page.render);
    expect(page.text(page.el.querySelector('[data-restore-rolled-back] p'))).toBe(`Space Age didn't start with ${copy}: the Agent put the previous world back.`);
    expect(page.text(page.el.querySelector('[data-restore-rolled-back] [data-detail]'))).toBe('Error: mod foo failed');
    expect(page.el.querySelector('[data-restore-failed]')).toBeNull();
    expect(page.el.querySelector('[data-progress]')).toBeNull();
    page.el.querySelector<HTMLButtonElement>('[data-restore-dismiss]')!.click();
    await page.render();
    expect(page.el.querySelector('[data-restore-rolled-back]')).toBeNull();
  });

  it("says in red when the Agent couldn't set a failed copy aside: the next start loads it again", async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    await confirm(page);
    page.backend.expectOne('/api/servers/space/restore').flush({ steps: ['restore', 'start', 'gate'] });
    await until(() => page.events.requests.length > 0);
    const copy = `restored-20261031T120000Z-${NAME}`;
    page.events.push(1, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: copy, step: 'gate', state: 'failed', detail: 'boom' });
    page.events.push(2, { serverId: 'space', type: 'notice', severity: 'problem', kind: 'restoreFailed', name: 'Space Age', save: copy, detail: 'boom' });
    await until(() => !!page.el.querySelector('[data-restore-rolled-back]'), page.render);
    expect(page.text(page.el.querySelector('[data-restore-rolled-back] p'))).toBe(
      `Space Age didn't start with ${copy}, and the Agent couldn't set it aside: its next start loads it again.`,
    );
  });

  it('says which step failed, and Show steps opens the sheet on them again', async () => {
    const page = await openSheet(STOPPED);
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    await confirm(page);
    page.backend.expectOne('/api/servers/space/restore').flush({ steps: ['restore', 'start', 'gate'] });
    await until(() => page.events.requests.length > 0);
    q<HTMLButtonElement>('[data-restore-sheet] [hlmSheetClose]')!.click();
    await until(() => !q('[data-restore-sheet]'), page.render);
    page.el.querySelector<HTMLButtonElement>('[data-restore-show]')!.click();
    await until(() => steps().length === 3, page.render);
    page.events.push(1, { serverId: 'space', type: 'notice', severity: 'info', kind: 'restoreStep', save: NAME, step: 'restore', state: 'failed', detail: 'no space left' });
    await until(() => !!page.el.querySelector('[data-restore-failed]'), page.render);
    expect(page.text(page.el.querySelector('[data-restore-failed] p'))).toBe(`Restoring ${NAME} failed at Restore: no space left`);
  });

  it('without services.control shows neither box, posts the restore as before, and needs the service stopped', async () => {
    const me: Me = { ...OWNER, owner: false, permissions: OWNER.permissions.filter((p) => p.permission !== 'services.control') };
    const page = await openSheet(STOPPED, me);
    page.backend.expectOne(INFO_URL).flush(INFO);
    await page.render();
    expect(q('[data-restore-stop]')).toBeNull();
    expect(q('[data-restore-start]')).toBeNull();
    await confirm(page);
    expect(page.backend.expectOne('/api/servers/space/restore').request.body).toEqual({ name: NAME });
    TestBed.resetTestingModule();
    document.querySelectorAll('.cdk-overlay-container > *').forEach((n) => n.remove());

    const running = await setup('/space/backups', FACTORIO, RUNNING, { backups: SAVES }, me);
    running.el.querySelector<HTMLButtonElement>('[data-backup-more]')!.click();
    await until(() => !!q('[data-restore]'), running.render);
    expect(q<HTMLButtonElement>('[data-restore]')!.disabled).toBe(true);
    expect(text('[data-restore-why]')).toBe('To restore a save, stop factorio.service first.');
  });

  it('leaves a Minecraft backup on the typed confirm: no sheet, no info call', async () => {
    const gtnh = { ...STOPPED, id: 'gtnh', unit: 'gtnh.service' };
    const page = await setup('/gtnh/backups', { ...CARD, online: false }, gtnh, { backups: { ...SAVES, backups: [{ name: '2026-09-27-06-00-00.zip', size: GB, mtimeMs: 0 }] } });
    page.el.querySelector<HTMLButtonElement>('[data-backup-more]')!.click();
    await until(() => !!q('[data-restore]'), page.render);
    q<HTMLButtonElement>('[data-restore]')!.click();
    await until(() => !!dialog(), page.render);
    expect(q('[data-restore-sheet]')).toBeNull();
    expect(page.backend.match((r) => r.url.includes('/saves/'))).toEqual([]);
    expect(dialog()?.textContent).toContain('pre-restore copy (World.pre-restore-<time>)');
  });
});
