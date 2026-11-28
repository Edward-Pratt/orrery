// The Fabric 1.18.2 build of the orrery Mod (docs/notes/fabric-astral.md). The Minecraft-free classes the Forge Mod
// has (HubClient, CommandOutput) are compiled from mod/src, so the connection code has one copy.
plugins {
    id("net.fabricmc.fabric-loom-remap") version "1.19.3"
    java
}

val minecraftVersion: String by project
val yarnMappings: String by project
val loaderVersion: String by project
val fabricApiVersion: String by project

// Version from the nearest mod-v* tag only, exactly as mod/build.gradle.kts computes it (docs/adr/0001): "1.6.0" on
// the tag, "1.6.0-2-g<hash>" after it, "-dirty" with uncommitted changes, "0.0.0-<hash>" with no mod tag yet. The
// hub's Mod deploy compares the hello's modVersion with the tag.
fun modVersion(): String {
    val p = ProcessBuilder("git", "describe", "--tags", "--match", "mod-v*", "--dirty", "--always")
        .directory(rootDir).redirectErrorStream(true).start()
    val out = p.inputStream.bufferedReader().readText().trim()
    p.waitFor()
    return if (out.startsWith("mod-v")) out.removePrefix("mod-v") else "0.0.0-$out"
}

version = modVersion()
group = "io.github.edwardpratt.orrery"
base.archivesName.set("orrery")

java {
    toolchain.languageVersion.set(JavaLanguageVersion.of(21))
}
tasks.withType<JavaCompile>().configureEach {
    options.release.set(17) // Minecraft 1.18.2 runs on Java 17
    options.encoding = "UTF-8"
}

// The Forge Mod's Minecraft-free classes, copied into the build so this one compiles them with its own sources.
val sharedSources = tasks.register<Sync>("sharedSources") {
    from("../mod/src/main/java") {
        include("io/github/edwardpratt/orrery/HubClient.java", "io/github/edwardpratt/orrery/CommandOutput.java")
    }
    into(layout.buildDirectory.dir("shared-src"))
}
sourceSets.main { java.srcDir(sharedSources) }

dependencies {
    minecraft("com.mojang:minecraft:$minecraftVersion")
    mappings("net.fabricmc:yarn:$yarnMappings:v2")
    modImplementation("net.fabricmc:fabric-loader:$loaderVersion")
    modImplementation("net.fabricmc.fabric-api:fabric-api:$fabricApiVersion")
    testImplementation(platform("org.junit:junit-bom:5.13.4"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test { useJUnitPlatform() }

tasks.processResources {
    inputs.property("version", project.version)
    filesMatching("fabric.mod.json") { expand("version" to project.version) }
}
