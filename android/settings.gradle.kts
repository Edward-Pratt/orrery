// The Android App (docs/notes/android-app.md): one module, `app`. Plugins and libraries come from Google's Maven and
// Maven Central only; their versions are in gradle/libs.versions.toml.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "orrery-android"
include(":app")
