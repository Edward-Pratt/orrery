# push

The Android App's push, a frontend (`docs/notes/android-app.md`). `devices.ts` is the phones (`Devices`, one per
session, held by `Db` as `db.devices`; the table is made, and its orphans deleted, by `users/store.ts`), `select.ts`
which live events are pushed and what each says (`pushOf`, pure), `fcm.ts` the sender on FCM's HTTP v1 API (`Fcm`: the
service account's JWT, the access token, one message per device) and `push.ts` the listener on `ServerHub` that ties
them (`startPush`, with its own Agent alert hold). `start-push.ts` builds them from `integrations.web.push` and
`FCM_SERVICE_ACCOUNT`; the routes are `web/web-app.ts`. Each file's header is its contract, and the push bullet of
`hub/CLAUDE.md`'s trust boundaries applies. Tests: `test/push/`.
