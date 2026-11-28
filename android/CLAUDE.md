# android

The Android App (`run.orrery`, `docs/notes/android-app.md`): a frontend that talks only to the hub's HTTP API, like the
dashboard. Kotlin, Jetpack Compose with Material 3, one Activity; Gradle with the Kotlin DSL and a version catalog
(`gradle/libs.versions.toml`), AGP's built-in Kotlin. `minSdk` 29, `targetSdk` 37, `compileSdk` 37.2 (Compose 1.13
needs a 37.1 platform or later; AGP installs a missing one). Empty so far (#102): the screens, the API models and push
come next (#103).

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
