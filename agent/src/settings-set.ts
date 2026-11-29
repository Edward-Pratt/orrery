// One `settingsSet` of `GameSettings` (`settings.ts` queues them, one at a time): `ready` (no game update, no deploy),
// then a fresh `systemctl show`, refused while activating, deactivating or reloading; the password and the rules across
// fields (`keptPassword`, `checkSet`). Then `renderSettings` written through the folder handle (`writeIn`); the start
// gate armed and `rolledBack` cleared. With the unit active: `applyLive`. With it stopped: no RCON; the adminlist
// written the same way, lowercased, when it differs. The reply is `{ applied, pending }`, then the push.
import type { SettingsCtx } from './settings-ctx.ts';
import { readAdminsFile, readSettingsFile, writeIn } from './settings-files.ts';
import { applyLive, diffAdmins, type SettingsAnswer } from './settings-live.ts';
import { ADMINS_FILE, SETTINGS_FILE, changedKeys, checkSet, copyModel, keptPassword, ordered, renderSettings, type Model } from './settings-rules.ts';
import type { Request } from './wire.ts';

export async function setSettings(c: SettingsCtx, req: Request<'settingsSet'>): Promise<SettingsAnswer> {
  await c.o.ready();
  const unit = await c.o.unit.read();
  if (unit.active === 'activating' || unit.active === 'deactivating' || unit.active === 'reloading') {
    throw new Error('The server is starting or stopping: try again in a minute.');
  }
  const before = await readSettingsFile(c.o.config);
  const after: Model = { fields: copyModel({ fields: req.settings, password: '' }).fields, password: keptPassword(req, before) };
  checkSet(req, before, after);

  const changed = changedKeys(before.model, before.password ?? '', after);
  const adminsBefore = (await readAdminsFile(c.o.config)) ?? [];
  await writeIn(c.o.config, SETTINGS_FILE, renderSettings(after));
  c.gate.arm();
  c.state.rolledBack = null;

  let answer: SettingsAnswer;
  if (unit.active === 'active') answer = await applyLive(c.o, c.state, after, changed, adminsBefore, req.admins);
  else {
    const adminsChanged = diffAdmins(adminsBefore, req.admins).length > 0;
    if (adminsChanged) await writeIn(c.o.config, ADMINS_FILE, JSON.stringify(req.admins.map((n) => n.toLowerCase())) + '\n');
    answer = { applied: [], pending: ordered([...changed, ...(adminsChanged ? ['admins'] : [])]) };
  }
  c.persist();
  console.log(
    `[settings] wrote ${SETTINGS_FILE} with the server ${unit.active}: changed ${changed.join(', ') || 'nothing'}; applied ${answer.applied.join(', ') || 'nothing'}; pending ${answer.pending.join(', ') || 'nothing'}`,
  );
  setImmediate(() => void c.refresh()); // after the reply
  return answer;
}
