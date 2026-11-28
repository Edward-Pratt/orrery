// The App's own routes (`appRoutes`, behind the session check; its login is `auth.ts`'s): `POST /api/app/devices`
// (`AppDeviceRequest`) registers this session's phone for push, by bearer sessions only (403 for a cookie: the
// dashboard has no phone), answering `AppDeviceAnswer` (`push` false: the hub sends none, its section or key missing);
// `DELETE /api/app/devices` takes this session's phone out (204). The FCM token must be 1 to 4096 characters of
// letters, digits, `:`, `_` and `-`; the name 1 to 64 characters, control characters cut. A phone's device ends with
// its session (`users/store.ts`).

import type { Hono } from 'hono';
import type { AppDeviceAnswer } from '../api.ts';
import type { Devices } from '../push/devices.ts';
import { jsonBody } from './request.ts';
import type { Env } from './web.ts';

const FCM_TOKEN = /^[A-Za-z0-9:_-]{1,4096}$/;

export function appRoutes(app: Hono<Env>, { devices, push }: { devices: Devices; push: boolean }): void {
  app.post('/app/devices', async (c) => {
    if (!c.get('bearer')) return c.text('Only the App registers a phone', 403);
    const { fcmToken, name } = await jsonBody(c.req);
    if (typeof fcmToken !== 'string' || !FCM_TOKEN.test(fcmToken)) return c.text('Give the FCM token', 400);
    const shown = typeof name === 'string' ? name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : '';
    if (!shown || shown.length > 64) return c.text('Give the phone a name of 1 to 64 characters', 400);
    devices.register(c.get('session'), fcmToken, shown);
    return c.json({ push } satisfies AppDeviceAnswer);
  });
  app.delete('/app/devices', (c) => {
    devices.remove(c.get('session'));
    return c.body(null, 204);
  });
}
