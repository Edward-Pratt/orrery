// The App's push, as `startHub` builds it with the web integration (`buildPush`): the phones (`Devices`, always, so
// the App can register while push is off) and, with `integrations.web.push` and `FCM_SERVICE_ACCOUNT`, the sender
// (`Fcm`) and its listener (`startPush`). The section without the key, or a key that isn't one, warns and sends
// nothing (`on` false): the hub still starts.

import type { WebIntegration } from './config.ts';
import type { Devices } from './push/devices.ts';
import { Fcm, serviceAccount, type FcmFetch } from './push/fcm.ts';
import { startPush } from './push/push.ts';
import type { ServerHub } from './servers/servers.ts';
import type { Db } from './stats/db.ts';

export type PushDeps = {
  /** `FCM_SERVICE_ACCOUNT`: the Firebase service account's key, its JSON in base64. */
  fcmAccount?: string;
  /** Google's requests for push (default: `fetch`), for tests. */
  fcmFetch?: FcmFetch;
};

export function buildPush(web: WebIntegration, deps: PushDeps, hub: ServerHub, db: Db): { devices: Devices; on: boolean; stop: () => void } {
  const { devices } = db;
  const off = { devices, on: false, stop: () => {} };
  if (!web.push) return off;
  if (!deps.fcmAccount) {
    console.warn('[hub] integrations.web.push is set but FCM_SERVICE_ACCOUNT is not: push is off');
    return off;
  }
  let fcm: Fcm;
  try {
    fcm = new Fcm(web.push.projectId, serviceAccount(deps.fcmAccount), { fetch: deps.fcmFetch });
  } catch (err) {
    console.warn(`[hub] ${(err as Error).message}: push is off`);
    return off;
  }
  return { devices, on: true, stop: startPush(hub, devices, fcm) };
}
