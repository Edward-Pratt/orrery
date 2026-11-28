# android

The Android App (`run.orrery`, `docs/notes/android-app.md`): a frontend that talks only to the hub's HTTP API, like the
dashboard. Kotlin, Jetpack Compose with Material 3, one Activity; Gradle with the Kotlin DSL and a version catalog
(`gradle/libs.versions.toml`), AGP's built-in Kotlin. `minSdk` 29, `targetSdk` 37, `compileSdk` 37.2 (Compose 1.13
needs a 37.1 platform or later; AGP installs a missing one). So far: Login and a home that says who is logged in
(#103's first part); the Overview, Server, Services and Settings screens and push come next.

- `api/`: the hub's types the App reads (`Models.kt`, `Servers.kt`, `Status.kt`, `Events.kt`), strict copies: a field the
  hub always sends has no default, unknown fields are ignored, an event kind the App doesn't read is `Unknown`. `HubApi.kt`
  is the client: bearer token, every write JSON (`{}` when empty: the hub's CSRF check), the hub's own error text, and a
  401 clearing the token and going back to Login in one place. Plain Kotlin, no Android classes.
- `session/TokenStore.kt`: the token (never the password) under an Android Keystore AES-GCM key.
- `login/`: the screen and its ViewModel. The password lives only in the screen's `remember`, never saved state.
- The hub is built in (`BuildConfig.HUB_URL`, `-PhubUrl=https://…` for another): never typed at login, so a password
  can't be sent to another host.
- Tests (`app/src/test/`, JVM): `ContractTest` decodes the hub's `hub/test/fixtures/api-samples.json` (a test resource)
  with the models; `HubApiTest` drives the client against MockWebServer; the ViewModels get fakes.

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
