package io.github.edwardpratt.orrery;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

import com.google.gson.JsonObject;

class FtbBackupWatcherTest {

    @Test
    void aNewBackupIsOkWithItsTimeAndSize() {
        JsonObject m = FtbBackupWatcher.toMessage(
            "New backup created at /srv/astral/backups/2026-11-28_9-5-3.zip size: 310.2MB Took: 0m 42s Sha1: abc", null);
        assertEquals("backup", m.get("type").getAsString());
        assertEquals(true, m.get("ok").getAsBoolean());
        assertEquals("0m 42s, 310.2MB", m.get("detail").getAsString());
    }

    @Test
    void failuresAreNotOk() {
        JsonObject slow = FtbBackupWatcher.toMessage("Failed to create backup, World took to long to save.", null);
        assertEquals(false, slow.get("ok").getAsBoolean());
        assertEquals("Failed to create backup, World took to long to save.", slow.get("detail").getAsString());
        JsonObject thrown = FtbBackupWatcher.toMessage("An error occurred while running backup!", new RuntimeException("disk full"));
        assertEquals("disk full", thrown.get("detail").getAsString());
    }

    @Test
    void otherLinesAreNotBackups() {
        assertNull(FtbBackupWatcher.toMessage("Skipping backup, no players have been online since last backup.", null));
        assertNull(FtbBackupWatcher.toMessage(null, null));
    }
}
