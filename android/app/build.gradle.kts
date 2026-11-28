// The App. `versionName` and `versionCode` come from the release (`-PversionName=X.Y.Z -PversionCode=N`, from
// .github/android-version.sh); a local build is 0.0.0 (1). A release build is signed only when the four ANDROID_*
// variables name the key (CI decodes it from the repo secret); without them it comes out unsigned, which the release
// job refuses (.github/android-apk.sh). Debug builds use the usual debug key.
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

val keystore: String? = System.getenv("ANDROID_KEYSTORE_FILE")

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
    }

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
    testImplementation(libs.junit)
}
