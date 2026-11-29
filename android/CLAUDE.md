# android

The Android App (`run.orrery`, `docs/notes/android-app.md`): a frontend that talks only to the hub's HTTP API, like the
dashboard. Kotlin, Jetpack Compose with Material 3, one Activity; Gradle with the Kotlin DSL and a version catalog
(`gradle/libs.versions.toml`), AGP's built-in Kotlin. `minSdk` 29, `targetSdk` 37, `compileSdk` 37.2 (Compose 1.13
needs a 37.1 platform or later; AGP installs a missing one). Login, then Overview, a server's page, Services and
Settings, with push (#103's parts 1 to 3).

- `OrreryApp.kt` (the manifest's Application) holds what the Activity and the push service share: the HTTP client,
  the token store, `HubApi`, the event stream, `PushSetup`, and `loggedOut` (a 401 anywhere), which the Activity
  observes. At start a kept token is tried with `/api/me`; a hub out of reach keeps it and offers Retry.

- `api/`: the hub's types the App reads (`Models.kt`, `Servers.kt`, `Status.kt`, `Events.kt`), strict copies: a field the
  hub always sends has no default, unknown fields are ignored, an event kind the App doesn't read is `Unknown`. `HubApi.kt`
  is the client: bearer token, every write JSON (`{}` when empty: the hub's CSRF check), the hub's own error text, and a
  401 clearing the token and going back to Login in one place. `EventStream.kt` is the live stream (okhttp-sse, while
  a screen collects it): `Last-Event-ID` on a reconnect (2 s doubling to 30 s), a 401 ending it with a logout.
  `Permissions.kt` is `Me.can`, the hub's rule. Plain Kotlin, no Android classes.
- `session/TokenStore.kt`: the token (never the password) under an Android Keystore AES-GCM key.
- `login/`: the screen and its ViewModel. The password lives only in the screen's `remember`, never saved state.
- `overview/`: `Overview.kt` (pure: what the screens hold, how an event changes it, the dashboard's attention rules),
  `OverviewViewModel.kt` (shared by the three screens: load by integration, follow the stream while started, the
  actions, Stop and Restart asking first) and the screens (`OverviewScreen`, `ServerScreen`, `ServicesScreen`), each
  action shown only with its permission. `AppShell.kt` holds them: tabs, a server's page with Back, the dialog and
  the snackbar. `ui/`: the status dot and word (Armil's status colours), the confirm dialog, the units, and
  `Controls.kt` (Panel: `surface` with a 1dp `line` border, no elevation; ActionButton and QuietButton on the small
  radius).
- `ui/theme/Armil.kt` is Armil's Compose theme, generated, never edited: from the Armil artifact's
  `project/tokens.json`, `node <armil>/project/dist/build-compose.mjs --out android/app/src/main/java/run/orrery/ui/theme/Armil.kt
  --package run.orrery.ui.theme --accent orrery` (same tokens, same bytes; rebuild when the tokens change). The App
  is in `ArmilTheme` (dark, whatever the phone's setting; light system-bar icons). Its four faces are TTFs in `res/font`
  (`ui/theme/ArmilFonts.kt`, `OrreryType`): Armil ships woff2 only, so each is its latin woff2 decompressed with
  `woff2_decompress` (latin-ext falls back to the phone's face); their OFL texts are in `assets/licences/`. Redo them
  when Armil's fonts change.
- `push/`: `PushSetup.kt` (Firebase in this build, the App's switch, Android's permission, FCM's token through
  `getToken`, deprecated in Firebase Messaging 26 but its `register()` needs an opt-in the hub's sends aren't proven
  with; the phone's name), `OrreryMessagingService.kt` (not exported: a
  token is kept and registered; a message shows only while this phone holds a session token) and `Notifications.kt`
  (`noteOf`, pure: the hub's data message; two channels, Problems with sound and Recoveries silent, under the push's
  tag so a recovery replaces its problem). `settings/`: the screen and its ViewModel (register at each start when
  Firebase, the switch and Android all allow; Off unregisters; the hub's `push: false` is "Push is off on the hub").
- Firebase applies only when `app/google-services.json` is there (git-ignored): CI writes it from the
  `GOOGLE_SERVICES_JSON` secret and checks the build has it; without it (locally, a Dependabot PR) the App builds
  with push off. A release requires it.
- The hub is built in (`BuildConfig.HUB_URL`, `-PhubUrl=https://…` for another): never typed at login, so a password
  can't be sent to another host.
- Tests (`app/src/test/`, JVM): `ContractTest` decodes the hub's `hub/test/fixtures/api-samples.json` (a test resource)
  with the models (`Samples` gives other tests its data); `HubApiTest`, `EventStreamTest` and `OverviewViewModelTest`
  drive the client against MockWebServer; `LoginViewModelTest` gets a fake login.

```bash
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk ANDROID_HOME=~/Android/Sdk
./gradlew testDebugUnitTest lintDebug assembleDebug   # what CI runs
```

- Versions: `versionName` and `versionCode` come from the release (`-PversionName`, `-PversionCode`, from
  `.github/android-version.sh`); a local build is 0.0.0 (1).
- Signing: a release build is signed only when `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`
  and `ANDROID_KEY_PASSWORD` are set (`release.yml` decodes the key from the repo secrets); without them it is
  unsigned, which `.github/android-apk.sh` refuses. Debug builds use the usual debug key. Never commit a keystore,
  `local.properties` or `app/google-services.json` (`.gitignore`).
- `applicationId` (`run.orrery`) and the release key are permanent: a change to either means the phone can't update
  over the installed App.
- Nothing is backed up (`res/xml/`): the session token is this phone's alone.
- The launcher icon is the orrery mark from `web/public/favicon.svg`, as a vector.
