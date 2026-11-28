package io.github.edwardpratt.orrery.fabric.mixin;

import net.minecraft.entity.damage.DamageSource;
import net.minecraft.server.network.ServerPlayerEntity;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import io.github.edwardpratt.orrery.FabricEvents;
import io.github.edwardpratt.orrery.OrreryFabric;

/** A player's death, with the death text vanilla broadcasts (the damage tracker still holds it at the start). */
@Mixin(ServerPlayerEntity.class)
abstract class DeathMixin {

    @Inject(method = "onDeath", at = @At("HEAD"))
    private void orrery$death(DamageSource source, CallbackInfo ci) {
        FabricEvents events = OrreryFabric.events();
        if (events == null) return;
        ServerPlayerEntity self = (ServerPlayerEntity) (Object) this;
        events.death(self.getGameProfile().getName(), self.getDamageTracker().getDeathMessage().getString());
    }
}
