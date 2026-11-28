# mod-fabric (orrery, Fabric 1.18.2)

The orrery Mod for Fabric 1.18.2 servers (Create: Astral; `docs/notes/fabric-astral.md`): the same bridge as `mod/`'s
Forge 1.7.10 Mod, speaking the same protocol v1. Fabric Loom (`net.fabricmc.fabric-loom-remap`, for an obfuscated
Minecraft), Yarn mappings, Fabric API, Java 17 bytecode built with a JDK 21 toolchain. Package
`io.github.edwardpratt.orrery`, mod id `orrery`, config `config/orrery.cfg` in Forge's format (the hub's New server
writes it).

```bash
./gradlew build        # needs a JDK 21 for the toolchain (Gradle finds it); runs the JUnit tests
./gradlew runServer    # a dev server in run/ (git-ignored): put eula.txt and config/orrery.cfg there first
./gradlew genSourcesWithVineflower   # Minecraft's sources with Yarn names, to check a name instead of guessing
```

- The jar is `build/libs/orrery-<version>.jar`; a release attaches it as `orrery-1.18.2-<version>.jar`
  (`.github/mod-jars.sh`). The version is the nearest `mod-v*` tag, computed exactly as `mod/build.gradle.kts` does:
  one Mod version for both builds, and the hello's `modVersion` is what a Mod deploy waits for.
- `HubClient` and `CommandOutput` are `mod/`'s, copied in at build time (`sharedSources`): change them there, keep
  them Minecraft-free and Java 8, and both builds pick them up. Everything here is in the same package so it can use
  their package-private parts.
- Loom remaps the mixins in the jar (intermediary names, no refmap): check a new one with `strings` on the built
  class, or a dev server with Mixin's audit.

## Rules

- As `mod/`'s: `HubClient` never touches Minecraft; game state only on the server thread (inbound drained in
  `END_SERVER_TICK`, which also sends the heartbeat); never block the tick on I/O; a clean stop is announced from
  `SERVER_STOPPING` and a JVM shutdown hook.
- 1.18.2's Fabric API has no chat, death or advancement event: three mixins (`fabric/mixin/`) call
  `OrreryFabric.events()`; they must stay `defaultRequire: 1`, so a Minecraft change that moves a target fails loud.
- No business logic: Backups are FTB Backups 2's (in the pack); `FtbBackupWatcher` only reports its log lines.
- No per-dimension TPS (`dims` stays absent) and no quests: not in scope (the note).

## Tests

`OrreryConfigTest` and `FtbBackupWatcherTest` (JUnit, no Minecraft); `HubClient` and `CommandOutput` are tested in
`mod/`. The events, the mixins and `/cmd` on a real server are the manual smoke in `docs/notes/fabric-astral.md`;
a dev server against a fake hub covers the connection, `say`, `cmd`, the heartbeat and the mixins applying.
