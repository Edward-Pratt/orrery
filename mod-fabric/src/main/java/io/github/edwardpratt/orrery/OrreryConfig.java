package io.github.edwardpratt.orrery;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * {@code config/orrery.cfg} in Forge's format, as the hub's New server writes it and the Forge Mod reads it:
 * {@code S:hubHost=…}, {@code I:hubPort=…}, {@code S:serverId=…}, {@code S:token=…} in the {@code general} category.
 * Only those four keys are read; anything else is ignored. No Minecraft classes, so it is unit-testable.
 */
final class OrreryConfig {

    final String hubHost;
    final int hubPort;
    final String serverId;
    final String token;

    private OrreryConfig(String hubHost, int hubPort, String serverId, String token) {
        this.hubHost = hubHost;
        this.hubPort = hubPort;
        this.serverId = serverId;
        this.token = token;
    }

    /** The file's settings, with the Forge Mod's defaults for what is missing; no token if the file isn't there. */
    static OrreryConfig read(Path file) throws IOException {
        if (!Files.exists(file)) return parse(List.of());
        return parse(Files.readAllLines(file, StandardCharsets.UTF_8));
    }

    static OrreryConfig parse(List<String> lines) {
        Map<String, String> values = new HashMap<>();
        for (String raw : lines) {
            String line = raw.trim();
            int colon = line.indexOf(':');
            int eq = line.indexOf('=');
            if (line.startsWith("#") || colon != 1 || eq < colon) continue;
            values.put(line.substring(colon + 1, eq).trim(), line.substring(eq + 1).trim());
        }
        int port = 25580;
        try {
            int p = Integer.parseInt(values.getOrDefault("hubPort", "25580"));
            if (p >= 1 && p <= 65535) port = p;
        } catch (NumberFormatException ignored) {
            // the default, as Forge's Configuration does for a bad number
        }
        return new OrreryConfig(
            values.getOrDefault("hubHost", "127.0.0.1"),
            port,
            values.getOrDefault("serverId", "gtnh"),
            values.getOrDefault("token", ""));
    }
}
