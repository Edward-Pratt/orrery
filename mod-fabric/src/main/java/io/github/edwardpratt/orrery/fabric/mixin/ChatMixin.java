package io.github.edwardpratt.orrery.fabric.mixin;

import net.minecraft.client.option.ChatVisibility;
import net.minecraft.server.filter.TextStream;
import net.minecraft.server.network.ServerPlayNetworkHandler;
import net.minecraft.server.network.ServerPlayerEntity;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import io.github.edwardpratt.orrery.FabricEvents;
import io.github.edwardpratt.orrery.OrreryFabric;

/** Plain chat (not a command, from a player whose chat isn't hidden), as vanilla broadcasts it: 1.18.2 has no chat event. */
@Mixin(ServerPlayNetworkHandler.class)
abstract class ChatMixin {

    @Shadow
    public ServerPlayerEntity player;

    @Inject(method = "handleMessage", at = @At("HEAD"))
    private void orrery$chat(TextStream.Message message, CallbackInfo ci) {
        FabricEvents events = OrreryFabric.events();
        String text = message.getRaw();
        if (events == null || text.startsWith("/") || player.getClientChatVisibility() == ChatVisibility.HIDDEN) return;
        events.chat(player.getGameProfile().getName(), text);
    }
}
