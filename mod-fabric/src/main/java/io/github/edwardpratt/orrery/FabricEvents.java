package io.github.edwardpratt.orrery;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;

import net.minecraft.network.MessageType;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.command.ServerCommandSource;
import net.minecraft.server.network.ServerPlayerEntity;
import net.minecraft.text.LiteralText;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.minecraft.util.Util;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

/**
 * The game side of the bridge on Fabric, as the Forge Mod's {@code GameEvents}: the hub's {@code say}, {@code cmd}
 * and {@code linkResult} drained in the server tick, the heartbeat every 5 s from the tick (a frozen tick stops it,
 * which is how the hub spots a hang), and the mixins' chat, death and advancement hooks. Server thread only.
 */
public final class FabricEvents {

    private static final long HEARTBEAT_MS = 5000;

    private final HubClient client;
    private long lastHeartbeat;
    /** Commands still collecting replies (the replies may come from any thread). */
    private final List<CommandOutput> pending = new ArrayList<>();
    /** Commands whose result was sent, still collecting late replies. */
    private final List<CommandOutput> late = new ArrayList<>();

    FabricEvents(HubClient client) {
        this.client = client;
    }

    static JsonObject msg(String type, String... keyValues) {
        JsonObject o = new JsonObject();
        o.addProperty("type", type);
        for (int i = 0; i + 1 < keyValues.length; i += 2) o.addProperty(keyValues[i], keyValues[i + 1]);
        return o;
    }

    public void chat(String player, String message) {
        client.send(msg("chat", "player", player, "message", message));
    }

    public void death(String player, String message) {
        client.send(msg("death", "player", player, "message", message));
    }

    public void advancement(String player, String title) {
        client.send(msg("achievement", "player", player, "achievement", title));
    }

    void join(String player) {
        client.send(msg("join", "player", player));
    }

    void leave(String player) {
        client.send(msg("leave", "player", player));
    }

    void tick(MinecraftServer server) {
        try {
            JsonObject in;
            while ((in = client.poll()) != null) handle(server, in);
            long now = System.currentTimeMillis();
            for (Iterator<CommandOutput> it = pending.iterator(); it.hasNext();) {
                CommandOutput out = it.next();
                if (out.ready(now)) {
                    send("cmdResult", out);
                    it.remove();
                    late.add(out);
                }
            }
            for (Iterator<CommandOutput> it = late.iterator(); it.hasNext();) {
                CommandOutput out = it.next();
                boolean done = out.expired(now) || out.lateBatchesUsed();
                if (!out.lateBatchesUsed() && (out.lateReady(now) || (done && out.hasUnsent()))) send("cmdLate", out);
                if (done) {
                    out.close();
                    it.remove();
                }
            }
            if (now - lastHeartbeat >= HEARTBEAT_MS) {
                lastHeartbeat = now;
                client.send(heartbeat(server));
            }
        } catch (RuntimeException ex) {
            OrreryFabric.LOG.error("Discord bridge tick failed", ex);
        }
    }

    private void handle(MinecraftServer server, JsonObject in) {
        String type = HubClient.str(in, "type");
        if (type.equals("say")) {
            Text line = sayLine(HubClient.str(in, "author"), HubClient.str(in, "message"), HubClient.str(in, "source"));
            server.getPlayerManager().broadcast(line, MessageType.SYSTEM, Util.NIL_UUID);
        } else if (type.equals("cmd")) {
            CommandOutput output = new CommandOutput(HubClient.str(in, "id"), System.currentTimeMillis());
            // The console's source (level 4, the overworld), with its replies captured per line, later ones too.
            ServerCommandSource source = server.getCommandSource().withOutput(new Capture(output));
            server.getCommandManager().execute(source, HubClient.str(in, "command"));
            pending.add(output);
        } else if (type.equals("linkResult")) {
            ServerPlayerEntity player = server.getPlayerManager().getPlayer(HubClient.str(in, "player"));
            boolean ok = in.has("ok") && in.get("ok").getAsBoolean();
            if (player != null) FabricCommands.tell(player, ok, HubClient.str(in, "message"));
        }
    }

    /** A gold [Dashboard] for "dashboard"; a blue [Discord] for anything else, as the Forge Mod's SayLine. */
    static Text sayLine(String author, String message, String source) {
        boolean dashboard = "dashboard".equals(source);
        return new LiteralText("")
            .append(new LiteralText(dashboard ? "[Dashboard] " : "[Discord] ").formatted(dashboard ? Formatting.GOLD : Formatting.BLUE))
            .append(new LiteralText("<" + author + "> " + message));
    }

    /** Sends every pending command result and late line now: on shutdown ticks stop, so they'd never go. */
    void flushPending() {
        for (CommandOutput out : pending) send("cmdResult", out);
        for (CommandOutput out : late) {
            if (out.hasUnsent() && !out.lateBatchesUsed()) send("cmdLate", out);
            out.close();
        }
        pending.clear();
        late.clear();
    }

    private void send(String type, CommandOutput out) {
        JsonObject result = msg(type, "id", out.id);
        JsonArray lines = new JsonArray();
        for (String s : out.takeUnsent()) lines.add(new JsonPrimitive(s));
        result.add("output", lines);
        client.send(result);
    }

    private static JsonObject heartbeat(MinecraftServer server) {
        long sum = 0;
        for (long t : server.lastTickLengths) sum += t;
        double msPerTick = sum / (double) server.lastTickLengths.length * 1.0E-6D; // nanoseconds
        JsonObject o = msg("heartbeat");
        o.addProperty("tps", Math.min(20.0, 1000.0 / Math.max(msPerTick, 0.001)));
        JsonArray players = new JsonArray();
        for (String name : server.getPlayerManager().getPlayerNames()) players.add(new JsonPrimitive(name));
        o.add("players", players);
        return o;
    }

    /** A command source's output into a {@link CommandOutput}, from any thread. */
    private static final class Capture implements net.minecraft.server.command.CommandOutput {

        private final CommandOutput output;

        Capture(CommandOutput output) {
            this.output = output;
        }

        @Override
        public void sendSystemMessage(Text message, UUID sender) {
            output.add(message.getString(), System.currentTimeMillis());
        }

        @Override
        public boolean shouldReceiveFeedback() {
            return true;
        }

        @Override
        public boolean shouldTrackOutput() {
            return true;
        }

        @Override
        public boolean shouldBroadcastConsoleToOps() {
            return false;
        }
    }
}
