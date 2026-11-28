package io.github.edwardpratt.orrery;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;

import org.junit.jupiter.api.Test;

class OrreryConfigTest {

    @Test
    void readsTheFileTheHubWrites() {
        OrreryConfig c = OrreryConfig.parse(List.of(
            "# Configuration file", "", "general {", "    # Address of the orrery hub",
            "    S:hubHost=127.0.0.1", "    I:hubPort=25590", "    S:serverId=astral",
            "    S:token=" + "ab".repeat(32), "}"));
        assertEquals("127.0.0.1", c.hubHost);
        assertEquals(25590, c.hubPort);
        assertEquals("astral", c.serverId);
        assertEquals("ab".repeat(32), c.token);
    }

    @Test
    void defaultsLikeTheForgeMod() {
        OrreryConfig c = OrreryConfig.parse(List.of("general {", "    I:hubPort=99999", "    S:token=", "}"));
        assertEquals("127.0.0.1", c.hubHost);
        assertEquals(25580, c.hubPort);
        assertEquals("gtnh", c.serverId);
        assertEquals("", c.token);
        assertEquals(25580, OrreryConfig.parse(List.of("I:hubPort=x")).hubPort);
    }
}
