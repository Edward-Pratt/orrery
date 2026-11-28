package io.github.edwardpratt.orrery.fabric.mixin;

import net.minecraft.advancement.Advancement;
import net.minecraft.advancement.AdvancementDisplay;
import net.minecraft.advancement.PlayerAdvancementTracker;
import net.minecraft.server.network.ServerPlayerEntity;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import io.github.edwardpratt.orrery.FabricEvents;
import io.github.edwardpratt.orrery.OrreryFabric;

/**
 * An advancement finished just now, one vanilla announces to chat (it has a display that says so), sent as the
 * protocol's {@code achievement}: whether it was done before is read at the start of {@code grantCriterion}.
 */
@Mixin(PlayerAdvancementTracker.class)
abstract class AdvancementMixin {

    @Shadow
    private ServerPlayerEntity owner;

    @Unique
    private boolean orrery$wasDone;

    @Shadow
    public abstract net.minecraft.advancement.AdvancementProgress getProgress(Advancement advancement);

    @Inject(method = "grantCriterion", at = @At("HEAD"))
    private void orrery$before(Advancement advancement, String criterion, CallbackInfoReturnable<Boolean> cir) {
        orrery$wasDone = getProgress(advancement).isDone();
    }

    @Inject(method = "grantCriterion", at = @At("RETURN"))
    private void orrery$after(Advancement advancement, String criterion, CallbackInfoReturnable<Boolean> cir) {
        FabricEvents events = OrreryFabric.events();
        AdvancementDisplay display = advancement.getDisplay();
        if (events == null || orrery$wasDone || display == null || !display.shouldAnnounceToChat()) return;
        if (!getProgress(advancement).isDone()) return;
        events.advancement(owner.getGameProfile().getName(), display.getTitle().getString());
    }
}
