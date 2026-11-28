// The App. `versionName` and `versionCode` come from the release (`-PversionName=X.Y.Z -PversionCode=N`, from
// .github/android-version.sh); a local build is 0.0.0 (1). A release build is signed only when the four ANDROID_*
// variables name the key (CI decodes it from the repo secret); without them it comes out unsigned, which the release
// job refuses (.github/android-apk.sh). Debug builds use the usual debug key.
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Push needs the Firebase project's client config, app/google-services.json (git-ignored: CI writes it from the
// GOOGLE_SERVICES_JSON secret). Without it the App builds all the same, with push off (`push/PushSetup.kt`), so a
// local build and a Dependabot PR (no secrets) still pass.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")

val keystore: String? = System.getenv("ANDROID_KEYSTORE_FILE")
// The hub the App talks to: production's, built in (never typed at login, so a password can't be sent elsewhere).
// `-PhubUrl=https://…` builds against another; it must be https with no path.
val hubUrl: String = providers.gradleProperty("hubUrl").getOrElse("https://dash.orrery.run")
require(Regex("^https://[a-z0-9.-]+(:[0-9]+)?$").matches(hubUrl)) { "hubUrl must be an https origin, not $hubUrl" }

android {
    namespace = "run.orrery"
    // 37.2: Compose 1.13 needs a 37.1 platform or later. AGP installs the platform when it is missing.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "run.orrery"
        minSdk = 29
        targetSdk = 37
        versionName = providers.gradleProperty("versionName").getOrElse("0.0.0")
        versionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
        buildConfigField("String", "HUB_URL", "\"$hubUrl\"")
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // The App's unit tests decode the hub's API contract sample (hub/test/api-samples.ts), as a test resource.
    sourceSets.getByName("test").resources.directories.add("../../hub/test/fixtures")

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

kotlin {
    jvmToolchain(21)
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.material3)
    implementation(libs.compose.ui)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.serialization.json)
    implementation(libs.okhttp)
    implementation(libs.okhttp.sse)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    testImplementation(libs.junit)
    testImplementation(libs.mockwebserver)
    testImplementation(libs.coroutines.test)
}
