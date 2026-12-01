import { INFINITE_RPG_COOLDOWNS_MS } from "../cooldownCatalog";
import { BOSS_FIGHT_SPECS, SOLO_ENDGAME_BOSS_IDS, SOLO_ENDGAME_BOSS_SPECS } from "../rpgCatalog";
import { getRemainingCooldownMs, parseRpgState, PET_TYPES, TOOL_TYPES } from "../rpgState";
import { getBossCooldownKey } from "./infinite.constants";
import type { SoloBossOverviewEntry, SoloBossOverviewResult } from "./combatAndGear.types";
import { calculatePlayerCombatPower, getEffectiveActionCooldownMs } from "./combatRules";
import { PetCare } from "./petCare";

export abstract class SoloBossOverview extends PetCare {
  async getSoloBossOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<SoloBossOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const swordLv = state.tools.sword.level;
    const armorLv = state.tools.armor.level;
    const playerPower = calculatePlayerCombatPower(profile.level, state, undefined, nowMs);
    const hasAllPets40 = PET_TYPES.every((p) => state.pets[p].level >= 40);
    const hasDivine = TOOL_TYPES.some(
      (t) => state.tools[t].level >= 40 && state.tools[t].enchant?.tier === "divine",
    );

    const bosses: SoloBossOverviewEntry[] = [];
    for (const petId of PET_TYPES) {
      const spec = BOSS_FIGHT_SPECS[petId];
      const cooldownKey = getBossCooldownKey(petId);
      const baseCd = INFINITE_RPG_COOLDOWNS_MS[cooldownKey] ?? 3 * 60 * 60 * 1000;
      const cooldownMs = getEffectiveActionCooldownMs(state, baseCd);
      const hours = Math.round(cooldownMs / (60 * 60 * 1000));
      bosses.push({
        id: petId,
        command: `.fight${petId}`,
        bossName: spec.bossName,
        tierLabel: "Pet Boss",
        powerRange: `${String(spec.powerMin)} - ${String(spec.powerMax)}`,
        minGearLevel: null,
        cooldownLabel: `${String(hours)} jam`,
        remainingMs: getRemainingCooldownMs(state, cooldownKey, cooldownMs, nowMs),
        eligible: true,
      });
    }
    for (const endgameId of SOLO_ENDGAME_BOSS_IDS) {
      const spec = SOLO_ENDGAME_BOSS_SPECS[endgameId];
      const baseCd = INFINITE_RPG_COOLDOWNS_MS[spec.cooldownKey] ?? 9 * 60 * 60 * 1000;
      const cooldownMs = getEffectiveActionCooldownMs(state, baseCd);
      const hours = Math.round(cooldownMs / (60 * 60 * 1000));
      const eligible =
        swordLv >= spec.minGearLevel &&
        armorLv >= spec.minGearLevel &&
        (!spec.minPlayerLevel || profile.level >= spec.minPlayerLevel) &&
        (!spec.minAllPetsLevel || hasAllPets40) &&
        (!spec.requireDivineEnchant || hasDivine);
      bosses.push({
        id: endgameId,
        command: spec.command,
        bossName: spec.bossName,
        tierLabel: `Endgame Tier ${String(spec.tier)}`,
        powerRange: spec.logisticMean
          ? `Logistic Mean ${String(spec.logisticMean)}`
          : `${String(spec.powerMin)} - ${String(spec.powerMax)}`,
        minGearLevel: spec.minGearLevel,
        cooldownLabel: `${String(hours)} jam`,
        remainingMs: getRemainingCooldownMs(state, spec.cooldownKey, cooldownMs, nowMs),
        eligible,
      });
    }

    return {
      playerPower,
      swordLevel: swordLv,
      armorLevel: armorLv,
      bosses,
    };
  }
}
