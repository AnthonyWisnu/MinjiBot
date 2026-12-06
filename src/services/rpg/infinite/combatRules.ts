import type { RandomProvider } from "../../member/randomProvider";
import {
  applyPetExpGain,
  type BOSS_FIGHT_SPECS,
  computeGearDurabilityWear,
  computeToolRepairQuote,
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_CHRONO_EDGE_POWER_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_SOUL_BREAKER_POWER_PCT,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  getPetDisplayName,
  isSoloEndgameBossId,
  PET_CENTAUR_VANGUARD_POWER,
  PET_GRIFFIN_BOSS_MIT_PCT,
  PET_NAGA_POWER_MULT,
  PET_PHONIX_BOSS_MIT_PCT,
  resolveFatalHpSurvival,
  type SOLO_ENDGAME_BOSS_SPECS,
  type BossFightId,
} from "../rpgCatalog";
import {
  clampPetStage,
  computeBossHpDamage,
  computeSkillAgiCritRate,
  computeSkillStrPowerPct,
  computeTeamPetSynergy,
  getActiveFoodBuff,
  getFeaturedPet,
  getPetHungerScale,
  getPetPowerMultiplier,
  MAX_PET_LEVEL,
  MAX_PLAYER_HP,
  PET_TYPES,
  resolveSetResonance,
  withPetState,
  type MemberRpgState,
  type PetType,
  type SoloEndgameBossId,
  type ToolType,
} from "../rpgState";
export { getEffectiveActionCooldownMs, validateSoloBossEntry } from "./soloBossValidation";

/**
 * Menghitung base power mentah sebelum multiplier persen bonus agar combat & enchant tetap aditif.
 */
function calculateCombatPowerComponents(
  level: number,
  state: MemberRpgState,
  matchingPet?: PetType,
  nowMs: number = Date.now(),
): { rawPower: number; totalBonusPct: number } {
  const safeLevel = Math.max(1, Math.floor(level));
  const base =
    Math.min(35, safeLevel) * 4 +
    Math.max(0, Math.min(115, safeLevel - 35)) * 2 +
    Math.max(0, safeLevel - 150) * 1;
  const swordLv =
    state.tools.sword.level > 0 && state.tools.sword.durability > 0 ? state.tools.sword.level : 0;
  const swordBonus =
    Math.min(10, swordLv) * 18 +
    Math.max(0, Math.min(10, swordLv - 10)) * 15 +
    Math.max(0, Math.min(10, swordLv - 20)) * 12 +
    Math.max(0, Math.min(10, swordLv - 30)) * 8 +
    Math.max(0, swordLv - 40) * 6;
  const armorLv =
    state.tools.armor.level > 0 && state.tools.armor.durability > 0 ? state.tools.armor.level : 0;
  const armorBonus =
    Math.min(10, armorLv) * 12 +
    Math.max(0, Math.min(10, armorLv - 10)) * 10 +
    Math.max(0, Math.min(10, armorLv - 20)) * 8 +
    Math.max(0, Math.min(10, armorLv - 30)) * 5 +
    Math.max(0, armorLv - 40) * 4;

  let bestPetPower = 0;
  for (const petKey of PET_TYPES) {
    const pet = state.pets[petKey];
    if (pet.level > 0) {
      const stage = clampPetStage(pet.stage);
      const weight = matchingPet === petKey ? 16 : 10;
      const scaledLv = Math.min(20, pet.level) + Math.max(0, pet.level - 20) * 0.6;
      const pwr = Math.round(scaledLv * weight * getPetPowerMultiplier(stage));
      if (pwr > bestPetPower) bestPetPower = pwr;
    }
  }

  const featured = getFeaturedPet(state);
  const hungerScale = getPetHungerScale(featured);
  const centaurVanguardBonus =
    featured?.id === "centaur" && featured.stage > 0
      ? Math.round(PET_CENTAUR_VANGUARD_POWER[featured.stage] * hungerScale)
      : 0;
  const nagaBonusPct =
    featured?.id === "naga" && featured.stage > 0
      ? Math.round((PET_NAGA_POWER_MULT[featured.stage] - 1) * 100 * hungerScale)
      : 0;

  const rawPower = base + swordBonus + armorBonus + bestPetPower + centaurVanguardBonus;
  const strBonusPct = computeSkillStrPowerPct(state.skills.str);
  const jamuBonusPct = state.buffs.jamukuat > nowMs ? 25 : 0;
  const foodBuff = getActiveFoodBuff(state, nowMs);
  const foodAtkPct = foodBuff?.atkPct ?? 0;
  const resonance = resolveSetResonance(state);
  const teamSynergy = computeTeamPetSynergy(state);
  const totalBonusPct =
    strBonusPct + resonance.powerBonusPct + teamSynergy.powerBonusPct + nagaBonusPct + jamuBonusPct + foodAtkPct;
  return { rawPower, totalBonusPct };
}

export function calculatePlayerCombatPower(
  level: number,
  state: MemberRpgState,
  matchingPet?: PetType,
  nowMs: number = Date.now(),
): number {
  const { rawPower, totalBonusPct } = calculateCombatPowerComponents(level, state, matchingPet, nowMs);
  return Math.round(rawPower * (1 + totalBonusPct / 100));
}

export function calculateToolRepairQuote(
  toolId: ToolType,
  level: number,
  durability: number,
  state?: MemberRpgState,
): { moneyCost: bigint; materials: Record<string, number> } {
  const quote = computeToolRepairQuote(toolId, level, durability, state);
  return { moneyCost: quote.moneyCost, materials: quote.materials };
}

export function applyActivePetCombatProgression(
  state: MemberRpgState,
  expGain: number,
  hungerCost: number,
): MemberRpgState {
  const featured = getFeaturedPet(state);
  if (!featured || expGain <= 0) return state;
  const cur = state.pets[featured.id];
  const nextHunger = Math.max(0, cur.hunger - Math.max(0, hungerCost));
  const leveled = applyPetExpGain(cur.level, cur.exp, expGain, MAX_PET_LEVEL);
  return withPetState(state, featured.id, {
    level: leveled.level,
    exp: leveled.exp,
    hunger: nextHunger,
    stage: cur.stage,
  });
}

export function autoWonOrCompare(autoWin: boolean, playerPower: number, bossPower: number): boolean {
  if (autoWin) return true;
  return playerPower >= bossPower;
}

export function resolveSoloBossRound(
  state: MemberRpgState,
  level: number,
  bossId: BossFightId,
  baseSpec: (typeof BOSS_FIGHT_SPECS)[PetType] | (typeof SOLO_ENDGAME_BOSS_SPECS)[SoloEndgameBossId],
  petSpec: (typeof BOSS_FIGHT_SPECS)[PetType] | null,
  bossTitle: string,
  nowMs: number,
  random: RandomProvider,
) {
  const matchingPet: PetType | undefined = isSoloEndgameBossId(bossId) ? undefined : bossId;
  const { rawPower: rawBasePower, totalBonusPct } = calculateCombatPowerComponents(
    level,
    state,
    matchingPet,
    nowMs,
  );
  const rawPlayerPower = Math.round(rawBasePower * (1 + totalBonusPct / 100));
  const swordActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
  const armorActive = state.tools.armor.level > 0 && state.tools.armor.durability > 0;
  const swordEnchant = swordActive ? state.tools.sword.enchant : null;
  const armorEnchant = armorActive ? state.tools.armor.enchant : null;
  const bossSlayerPct =
    swordEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_PCT[swordEnchant.tier] : 0;
  const chronoEdgePct =
    swordEnchant?.id === "chrono_edge" ? ENCHANT_CHRONO_EDGE_POWER_PCT[swordEnchant.tier] : 0;
  const soulBreakerPct =
    swordEnchant?.id === "soul_breaker" ? ENCHANT_SOUL_BREAKER_POWER_PCT[swordEnchant.tier] : 0;
  const thornsBossPct =
    armorEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armorEnchant.tier] : 0;
  const hasExecutioner = swordEnchant?.id === "executioner";
  const executionerChance = hasExecutioner ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
  const totalCritChance = Math.min(0.6, computeSkillAgiCritRate(state.skills.agi) + executionerChance);
  const isCrit = totalCritChance > 0 && random.chance(totalCritChance);
  const executionerCrit = isCrit && hasExecutioner;
  const critBonusPct = isCrit ? 20 : 0;

  const extraEnchantPct = bossSlayerPct + chronoEdgePct + soulBreakerPct + thornsBossPct + critBonusPct;
  const boostedPower = Math.round(rawBasePower * (1 + (totalBonusPct + extraEnchantPct) / 100));
  const playerPower = boostedPower + random.intBetween(5, 25);

  const endgameLogisticSpec =
    !petSpec && "logisticMean" in baseSpec && baseSpec.logisticMean !== undefined ? baseSpec : null;
  const autoWinCriteria = petSpec?.autoWin ?? null;
  const autoWin =
    autoWinCriteria !== null &&
    state.tools.sword.level >= autoWinCriteria.minSwordLv &&
    state.tools.sword.durability > 0 &&
    state.tools.armor.level >= autoWinCriteria.minArmorLv &&
    state.tools.armor.durability > 0 &&
    rawPlayerPower >= autoWinCriteria.minPower;

  let bossName = bossTitle;
  let evolved = false;
  let evolvedFrom: string | null = null;
  let bossPower = random.intBetween(baseSpec.powerMin, baseSpec.powerMax);
  let won: boolean;

  if (endgameLogisticSpec?.logisticMean !== undefined) {
    if (playerPower >= baseSpec.powerMax) {
      won = true;
      bossPower = random.intBetween(baseSpec.powerMin, baseSpec.powerMax);
    } else {
      const scale = endgameLogisticSpec.logisticScale ?? 500;
      const winProb = 1 / (1 + Math.exp(-(playerPower - endgameLogisticSpec.logisticMean) / scale));
      won = random.chance(winProb);
      const clampedPlayer = Math.max(baseSpec.powerMin, Math.min(baseSpec.powerMax, playerPower));
      if (won) {
        bossPower = random.intBetween(baseSpec.powerMin, clampedPlayer);
      } else {
        const losingFloor = Math.min(
          baseSpec.powerMax,
          Math.max(baseSpec.powerMin, playerPower + 1),
        );
        bossPower = random.intBetween(losingFloor, baseSpec.powerMax);
      }
    }
  } else {
    if (autoWin) {
      bossPower = Math.min(playerPower - 1, bossPower);
    } else if (
      petSpec?.evolvePhase &&
      playerPower >= petSpec.evolvePhase.minTriggerPower &&
      random.chance(petSpec.evolvePhase.chance)
    ) {
      evolved = true;
      evolvedFrom = petSpec.bossName;
      bossName = petSpec.evolvePhase.evolvedName;
      bossPower = random.intBetween(
        petSpec.evolvePhase.evolvedPowerMin,
        petSpec.evolvePhase.evolvedPowerMax,
      );
    }
    won = autoWonOrCompare(autoWin, playerPower, bossPower);
  }

  const featured = getFeaturedPet(state);
  const petHungerScale = getPetHungerScale(featured);
  const griffinMitPct =
    featured?.id === "griffin" && featured.stage > 0
      ? PET_GRIFFIN_BOSS_MIT_PCT[featured.stage] * petHungerScale
      : 0;
  const phonixMitPct =
    featured?.id === "phonix" && featured.stage > 0
      ? PET_PHONIX_BOSS_MIT_PCT[featured.stage] * petHungerScale
      : 0;
  const petDrPct = Math.min(25, griffinMitPct + phonixMitPct);
  const foodDefPct = getActiveFoodBuff(state, nowMs)?.defPct ?? 0;
  const extraHpFactor = Math.max(0.55, 1 - (petDrPct + foodDefPct) / 100);

  const rawDamage =
    (won ? baseSpec.hpDamageOnWin : baseSpec.hpDamageOnLose + (evolved ? 8 : 0)) +
    random.intBetween(0, 6);
  const hpLost = computeBossHpDamage(
    rawDamage,
    state,
    autoWin ? 8 : won ? 12 : 24,
    extraHpFactor,
  );
  const rawHpAfter = Math.max(0, state.hp - hpLost);
  const fatalGuard = resolveFatalHpSurvival(rawHpAfter, won, state, (c) => random.chance(c));
  const vampiricHealed =
    won && fatalGuard.hpAfter > 0 && swordEnchant?.id === "vampiric"
      ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier]
      : 0;
  const hpAfter =
    vampiricHealed > 0 ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHealed) : fatalGuard.hpAfter;

  const maxCombatLv = Math.max(
    swordActive ? state.tools.sword.level : 0,
    armorActive ? state.tools.armor.level : 0,
  );
  const wearDelta = computeGearDurabilityWear(maxCombatLv, 4, featured, random.chance(0.35));

  return {
    won,
    evolved,
    evolvedFrom,
    bossName,
    bossPower,
    playerPower,
    featured,
    hpLost,
    hpAfter,
    fatalGuard,
    wearDelta,
    executionerCrit,
    vampiricHealed,
    autoWin,
    bossSlayerPct: bossSlayerPct + chronoEdgePct + soulBreakerPct,
    thornsBossPct,
    petDisplayNamePrefix: featured ? getPetDisplayName(featured.id, featured.stage) : "",
  };
}
