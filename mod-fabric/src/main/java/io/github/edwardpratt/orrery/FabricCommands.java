package io.github.edwardpratt.orrery;

import java.util.function.Supplier;

import net.minecraft.server.command.CommandManager;
import net.minecraft.server.command.ServerCommandSource;
import net.minecraft.server.network.ServerPlayerEntity;
import net.minecraft.text.LiteralText;
import net.minecraft.util.Formatting;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.context.CommandContext;

/** {@code /discord link <code>} and {@code /discord unlink}, for players, as the Forge Mod's; the hub answers with linkResult. */
final class FabricCommands {

    private FabricCommands() {}

    static void register(CommandDispatcher<ServerCommandSource> dispatcher, Supplier<HubClient> client) {
        dispatcher.register(
            CommandManager.literal("discord")
                .then(CommandManager.literal("link")
                    .then(CommandManager.argument("code", StringArgumentType.word())
                        .executes(c -> link(c, client, StringArgumentType.getString(c, "code")))))
                .then(CommandManager.literal("unlink").executes(c -> link(c, client, null))));
    }

    /** Links with a code, or unlinks with none. */
    private static int link(CommandContext<ServerCommandSource> c, Supplier<HubClient> client, String code)
        throws CommandSyntaxException {
        ServerPlayerEntity player = c.getSource().getPlayer();
        HubClient hub = client.get();
        if (hub == null || !hub.isConnected()) {
            tell(player, false, "Discord bridge offline, try again later.");
            return 0;
        }
        String name = player.getGameProfile().getName();
        if (code != null) {
            hub.send(FabricEvents.msg("link", "player", name, "uuid", player.getUuid().toString(), "code", code));
            tell(player, true, "Linking…");
        } else {
            hub.send(FabricEvents.msg("unlink", "player", name));
        }
        return 1;
    }

    static void tell(ServerPlayerEntity player, boolean ok, String message) {
        player.sendMessage(new LiteralText("[Discord] " + message).formatted(ok ? Formatting.GREEN : Formatting.RED), false);
    }
}
