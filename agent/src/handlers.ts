// The hub's requests, for `HubClient` (`handlers`), and what each welcome does (`welcomed`). `serviceAct`
// (`ServiceWatch.act`), `logs`, `log` and `journal` (`Logs`), `restore` (`Saves`, the hub's: its `dropMods`, none from
// an older hub), `saveInfo` (`Saves.info`: a read, no operation), `update`, `updateResume` and
// `updateCancel` (`Updates`; the last two act on the one update running, whatever their request ids), `deploy`
// (`Deploys`), `settingsSet` (`GameSettings`), `saveUploadStart`, `saveChunk` (its base64 decoded), `saveUploadEnd`
// (with the installed Factorio) and `saveUploadCancel` (`Saves`), `playerLists` and `moderate` (`Moderation`);
// `restore`, `deploy` and `saveUploadStart` run through `Operations.run`. Each welcome: `Updates.connected`,
// `Deploys.connected`, `RestoreGate.connected` (a `restoreResult` not yet delivered), `GameSettings.refresh` (the
// `settings` push) and `Saves.dropUploads`.
import type { Handlers } from './hub.ts';
import type { Parts } from './parts.ts';

/** The requests this agent carries out; `factorio`: the installed Factorio's version, if known. */
export function handlers(p: Parts, factorio: () => string | undefined): Handlers {
  const { service, logs, saves, updates, deploys, settings, moderation, ops } = p;
  return {
    serviceAct: ({ action }) => service.act(action),
    logs: () => logs.list(),
    log: ({ name }) => logs.log(name),
    journal: ({ unit }) => logs.journal(unit),
    restore: ({ name, dropMods }) => ops.run('restore', () => saves.restore(name, { dropMods: dropMods ?? [] })),
    saveInfo: ({ name }) => saves.info(name),
    update: (req) => updates.update(req),
    // Their request ids are their own (docs/protocol.md): each acts on the one update running.
    updateResume: () => updates.resume(),
    updateCancel: () => updates.cancel(),
    deploy: ({ tag }) => ops.run('deploy', () => deploys.deploy(tag)),
    settingsSet: (req) => settings.set(req),
    // An upload from the dashboard: stored next to the world as a save of its own (loading it is a restore).
    saveUploadStart: ({ upload, name, size, sha256 }) => ops.run('upload', () => saves.uploadStart(upload, name, size, sha256)),
    saveChunk: ({ upload, offset, data }) => saves.uploadChunk(upload, offset, Buffer.from(data, 'base64')),
    saveUploadEnd: async ({ upload }) => ({ name: await saves.uploadEnd(upload, factorio()) }),
    saveUploadCancel: ({ upload }) => saves.uploadCancel(upload),
    playerLists: () => moderation.lists(),
    moderate: (req) => moderation.act(req),
  };
}

/** After each welcome: what the hub must hear again. */
export function welcomed({ updates, deploys, restoreGate, settings, saves }: Parts): void {
  updates.connected();
  deploys.connected();
  restoreGate.connected();
  void settings.refresh();
  void saves.dropUploads(); // an upload the last connection cut off never ends: its hub has none on this one
}
