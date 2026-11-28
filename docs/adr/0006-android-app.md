# The App is a native Android frontend with bearer sessions and FCM push

The owner wants orrery in a pocket: the servers, services, checks and Hosts at a glance, the actions that need no
keyboard (a restart, a backup, a service's Start, Stop and Restart), and a notification when something breaks or
comes back. So the **App** is a third frontend, beside Discord and the dashboard (ADR 0002's frontend rule holds: it
talks only to the hub's HTTP API, never to mods, Agents, Discord or systemd). It is `android/`, a part with its own
`android-vX.Y.Z` tags (ADR 0001), released as an APK signed with a key kept in repo secrets. Design and build order:
`docs/notes/android-app.md`.

- **Native, Kotlin and Jetpack Compose.** Push needs a real app on the phone; the event stream, the Keystore and
  notification channels are first-class there.
- **The same Users** (ADR 0005): the App logs in with a username and password through the same check, limits and
  permissions as the dashboard (`POST /api/app/session`), and every action meets `permit.ts`'s rules as the
  dashboard's do. A User is no stronger in the App.
- **A bearer token, not a cookie.** The App answers its login with a session token and sends it as
  `Authorization: Bearer`; it is a row in `user_sessions` like a cookie session (same expiry, same Log out
  everywhere). A request with the header is logged in by it alone, never by a cookie beside it, which is why such a
  request may skip the Origin check (CSRF guards what a browser sends by itself: the cookie). The token is kept under
  an Android Keystore key; the password never.
- **The hub is built in** (`https://dash.orrery.run`), never typed at login, so a password can't be sent elsewhere.
- **Push through Firebase Cloud Messaging**, the one Google dependency (the owner's choice): a phone registers its
  FCM token under its session (`app_devices`), and a device lives only as long as that session. The hub picks what
  is pushed by each notice's severity (`hub/src/push/select.ts`), with fixed words only (no error, detail, URL or
  log text: a push goes through Google), and signs its own service-account JWT for FCM's HTTP v1 API (`fcm.ts`).
  The key is `FCM_SERVICE_ACCOUNT` in the root-only `/etc/orrery-fcm.env`, the hub unit's alone; the App's
  `google-services.json` is a repo secret because the repo is public and it names the project.

## Considered options

- **A PWA (the dashboard installed to the home screen)**: no new part, but web push on Android needs a service worker
  and VAPID keys, gives weaker background delivery, and still means push plumbing in the hub; the owner wanted a real
  app.
- **Kotlin Multiplatform or Flutter**: a second platform the owner doesn't need, and more toolchain for one phone.
- **`firebase-admin` in the hub**: a large dependency tree for two HTTP calls; the hand-rolled sender is about 100
  lines and tested with a fake `fetch`. The cost: Google's API changes are ours to follow.
- **ntfy or a self-hosted push**: no Google, but another service to run on the host and an app the owner doesn't use.
- **The cookie in the App's HTTP client**: works, but CSRF then applies to a client that has no Origin, and a cookie
  jar is a worse store than the Keystore.
- **Scoping pushes and the stream by grants**: every logged-in user gets every alert today, as every one reads the
  whole event stream (ADR 0005 kept reads open). Narrowing both together is a later change, decided by the owner.
