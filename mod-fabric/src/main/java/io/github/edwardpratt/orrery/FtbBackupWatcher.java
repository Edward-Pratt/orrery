package io.github.edwardpratt.orrery;

import java.util.function.Consumer;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.Logger;
import org.apache.logging.log4j.core.appender.AbstractAppender;

import com.google.gson.JsonObject;

/**
 * Turns FTB Backups 2's own log lines into {@code backup} messages, as the Forge Mod's {@code BackupLogWatcher} does
 * ServerUtilities': "New backup created at … size: … Took: … Sha1: …" is a good one, "Failed to create backup…" and
 * "An error occurred while running backup…" failed ones. Its logger is named after its class
 * ({@code net.creeperhost.ftbbackups.*}), so the appender sits on the root logger and reads only those. Harmless
 * without FTB Backups 2. It only enqueues.
 */
final class FtbBackupWatcher extends AbstractAppender {

    static final String LOGGERS = "net.creeperhost.ftbbackups";
    private static final String DONE = "New backup created at ";
    private static final String[] FAILED = { "Failed to create backup", "An error occurred while running backup" };

    private final Consumer<JsonObject> send;

    private FtbBackupWatcher(Consumer<JsonObject> send) {
        super("Orrery-ftb-backups", null, null, true, null);
        this.send = send;
    }

    static void attach(Consumer<JsonObject> send) {
        FtbBackupWatcher appender = new FtbBackupWatcher(send);
        appender.start();
        ((Logger) LogManager.getRootLogger()).addAppender(appender);
    }

    @Override
    public void append(LogEvent event) {
        try {
            String logger = event.getLoggerName();
            if (logger == null || !logger.startsWith(LOGGERS)) return;
            JsonObject msg = toMessage(event.getMessage().getFormattedMessage(), event.getThrown());
            if (msg != null) send.accept(msg);
        } catch (RuntimeException | LinkageError ignored) {
            // never break logging
        }
    }

    /** The backup message for one of FTB Backups 2's lines, or null if it isn't one. */
    static JsonObject toMessage(String text, Throwable thrown) {
        if (text == null) return null;
        if (text.startsWith(DONE)) {
            int size = text.indexOf(" size: ");
            int took = text.indexOf(" Took: ");
            int sha = text.indexOf(" Sha1: ");
            if (size < 0 || took < size) return backup(true, "done");
            String sizeText = text.substring(size + 7, took).trim();
            String tookText = text.substring(took + 7, sha > took ? sha : text.length()).trim();
            return backup(true, tookText + ", " + sizeText);
        }
        for (String failed : FAILED) {
            if (text.startsWith(failed)) {
                String why = thrown != null && thrown.getMessage() != null ? thrown.getMessage() : text;
                return backup(false, why);
            }
        }
        return null;
    }

    private static JsonObject backup(boolean ok, String detail) {
        JsonObject o = FabricEvents.msg("backup", "detail", detail);
        o.addProperty("ok", ok);
        return o;
    }
}
