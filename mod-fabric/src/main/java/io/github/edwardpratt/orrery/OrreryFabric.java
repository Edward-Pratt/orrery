package io.github.edwardpratt.orrery;

import java.io.IOException;

import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.fabric.api.command.v1.CommandRegistrationCallback;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

/**
 * The Fabric 1.18.2 Mod (docs/notes/fabric-astral.md): the same bridge as the Forge Mod's {@code Orrery}, on Fabric
 * API's events and three mixins (chat, death, advancement, which 1.18.2's Fabric API has no events for). Reads
 * {@code config/orrery.cfg}; without a token the bridge stays off. The mixins reach the events through {@link #events()}.
 */
public final class OrreryFabric implements DedicatedServerModInitializer {

    public static final Logger LOG = LogManager.getLogger("orrery");
    private static volatile HubClient client; // read from command, log appender and shutdown threads
    private static volatile FabricEvents events;

    /** The running bridge's events, or null (no token, not started, or stopped). */
    public static FabricEvents events() {
        return events;
    }

    @Override
    public void onInitializeServer() {
        OrreryConfig config;
        try {
            config = OrreryConfig.read(FabricLoader.getInstance().getConfigDir().resolve("orrery.cfg"));
        } catch (IOException e) {
            LOG.error("Can't read config/orrery.cfg - Discord bridge disabled", e);
            return;
        }
        if (config.token.isEmpty()) {
            LOG.warn("No token set in config/orrery.cfg - Discord bridge disabled");
            return;
        }
        String version = FabricLoader.getInstance().getModContainer("orrery").orElseThrow().getMetadata().getVersion().getFriendlyString();
        CommandRegistrationCallback.EVENT.register((dispatcher, dedicated) -> FabricCommands.register(dispatcher, () -> client));
        FtbBackupWatcher.attach(msg -> {
            HubClient c = client;
            if (c != null) c.send(msg);
        });
        ServerLifecycleEvents.SERVER_STARTING.register(server -> {
            HubClient c = new HubClient(config.hubHost, config.hubPort, config.serverId, config.token, version);
            client = c;
            events = new FabricEvents(c);
            c.start();
            // SIGTERM (systemctl stop): vanilla's shutdown hook stops the server directly; announce the stop here too.
            Runtime.getRuntime().addShutdownHook(new Thread(() -> announceStop(c), "Orrery-shutdown"));
        });
        ServerLifecycleEvents.SERVER_STARTED.register(server -> {
            HubClient c = client;
            if (c != null) c.send(FabricEvents.msg("started"));
        });
        ServerLifecycleEvents.SERVER_STOPPING.register(server -> {
            HubClient c = client;
            if (c == null) return;
            events.flushPending(); // `/cmd stop` gets its output before the connection closes
            announceStop(c);
        });
        ServerLifecycleEvents.SERVER_STOPPED.register(server -> {
            HubClient c = client;
            if (c != null) c.stop(0);
            client = null;
            events = null;
        });
        ServerTickEvents.END_SERVER_TICK.register(server -> {
            FabricEvents e = events;
            if (e != null) e.tick(server);
        });
        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> {
            FabricEvents e = events;
            if (e != null) e.join(handler.player.getGameProfile().getName());
        });
        ServerPlayConnectionEvents.DISCONNECT.register((handler, server) -> {
            FabricEvents e = events;
            if (e != null) e.leave(handler.player.getGameProfile().getName());
        });
    }

    /** Queues `stopping` and flushes it before the JVM can exit, so a clean stop never looks like a crash. */
    private static void announceStop(HubClient c) {
        c.send(FabricEvents.msg("stopping"));
        c.stop(2000);
    }
}
