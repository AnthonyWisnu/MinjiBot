import type { ToolType, MemberRpgState } from "./rpgState.types";
import { clampPetStage, calculateFeaturedPetPower, TOOL_TYPES, PET_TYPES } from "./rpgState.gear";
import { getEnchantTierIndex, withToolState } from "./rpgState.inventory";
import { PET_RARITY_ORDER, type FeaturedPetSummary } from "./rpgState.skills";

export function getPetHungerScale(pet: { hunger: number } | null | undefined): number {
  if (!pet) return 1;
  return pet.hunger < 20 ? 0.5 : 1;
}

export function getFeaturedPet(state: MemberRpgState): FeaturedPetSummary | null {
  if (state.activePetId) {
    const manual = state.pets[state.activePetId];
    if (manual.level > 0) {
      const stage = clampPetStage(manual.stage);
      return {
        id: state.activePetId,
        level: manual.level,
        exp: manual.exp,
        hunger: manual.hunger,
        stage,
        power: calculateFeaturedPetPower(manual.level, stage),
      };
    }
  }
  let best: FeaturedPetSummary | null = null;
  for (const petKey of PET_TYPES) {
    const p = state.pets[petKey];
    if (p.level <= 0) continue;
    const stage = clampPetStage(p.stage);
    if (
      !best ||
      p.level > best.level ||
      (p.level === best.level && stage > best.stage) ||
      (p.level === best.level &&
        stage === best.stage &&
        PET_RARITY_ORDER[petKey] > PET_RARITY_ORDER[best.id]) ||
      (p.level === best.level &&
        stage === best.stage &&
        PET_RARITY_ORDER[petKey] === PET_RARITY_ORDER[best.id] &&
        p.exp > best.exp)
    ) {
      best = {
        id: petKey,
        level: p.level,
        exp: p.exp,
        hunger: p.hunger,
        stage,
        power: calculateFeaturedPetPower(p.level, stage),
      };
    }
  }
  return best;
}

export function withToolsDurabilityDelta(
  state: MemberRpgState,
  deltas: Partial<Record<ToolType, number>>,
): MemberRpgState {
  let next = state;
  const armorSturdyTier =
    state.tools.armor.level > 0 &&
    state.tools.armor.durability > 0 &&
    state.tools.armor.enchant?.id === "sturdy"
      ? state.tools.armor.enchant.tier
      : null;

  for (const toolKey of TOOL_TYPES) {
    const rawDelta = deltas[toolKey];
    if (rawDelta === undefined || rawDelta === 0) continue;
    const cur = next.tools[toolKey];
    if (cur.level <= 0) continue;

    let effectiveDelta = Math.trunc(rawDelta);
    if (effectiveDelta < 0) {
      const ownSturdyTier =
        cur.durability > 0 && cur.enchant?.id === "sturdy" ? cur.enchant.tier : null;
      const applicableTier =
        ownSturdyTier ?? (toolKey === "sword" || toolKey === "armor" ? armorSturdyTier : null);
      if (applicableTier) {
        const discountRate = ([0.35, 0.45, 0.55, 0.65] as const)[getEnchantTierIndex(applicableTier)];
        effectiveDelta = -Math.max(1, Math.round(Math.abs(effectiveDelta) * (1 - discountRate)));
      }
    }

    next = withToolState(next, toolKey, {
      level: cur.level,
      durability: Math.max(0, Math.min(100, cur.durability + effectiveDelta)),
    });
  }
  return next;
}

export interface SetResonanceBonus {
  tier: "none" | "master" | "mythic" | "ancient" | "divine";
  label: string | null;
  powerBonusPct: number;
  repairDiscountPct: number;
  worldBossCapBonusPct: number;
  ugdShieldHp: number;
}

export function resolveSetResonance(state: MemberRpgState): SetResonanceBonus {
  const sword = state.tools.sword;
  const armor = state.tools.armor;
  const bothActive =
    sword.level > 0 && sword.durability > 0 && armor.level > 0 && armor.durability > 0;
  if (!bothActive) {
    return {
      tier: "none",
      label: null,
      powerBonusPct: 0,
      repairDiscountPct: 0,
      worldBossCapBonusPct: 0,
      ugdShieldHp: 0,
    };
  }
  if (sword.level >= 50 && armor.level >= 50) {
    return {
      tier: "divine",
      label: "Divine Set Lv.50",
      powerBonusPct: 42,
      repairDiscountPct: 45,
      worldBossCapBonusPct: 45,
      ugdShieldHp: 12,
    };
  }
  if (sword.level >= 40 && armor.level >= 40) {
    return {
      tier: "ancient",
      label: "Ancient Set Lv.40",
      powerBonusPct: 30,
      repairDiscountPct: 35,
      worldBossCapBonusPct: 30,
      ugdShieldHp: 8,
    };
  }
  if (sword.level >= 30 && armor.level >= 30) {
    return {
      tier: "mythic",
      label: "Mythic Set Lv.30",
      powerBonusPct: 25,
      repairDiscountPct: 35,
      worldBossCapBonusPct: 25,
      ugdShieldHp: 5,
    };
  }
  if (sword.level >= 20 && armor.level >= 20) {
    return {
      tier: "master",
      label: "Master Set Lv.20+",
      powerBonusPct: 12,
      repairDiscountPct: 20,
      worldBossCapBonusPct: 0,
      ugdShieldHp: 1,
    };
  }
  return {
    tier: "none",
    label: null,
    powerBonusPct: 0,
    repairDiscountPct: 0,
    worldBossCapBonusPct: 0,
    ugdShieldHp: 0,
  };
}

export interface TeamPetSynergyBonus {
  stage3Count: number;
  stage5Count: number;
  powerBonusPct: number;
  repairDiscountPct: number;
}

export function computeTeamPetSynergy(state: MemberRpgState): TeamPetSynergyBonus {
  let stage3Count = 0;
  let stage5Count = 0;
  for (const petKey of PET_TYPES) {
    const pet = state.pets[petKey];
    if (pet.level <= 0) continue;
    const stage = clampPetStage(pet.stage);
    if (stage >= 5) {
      stage5Count += 1;
      stage3Count += 1;
    } else if (stage >= 3) {
      stage3Count += 1;
    }
  }
  const rawBonusPct = stage5Count * 2 + (stage3Count - stage5Count);
  const cappedBonusPct = Math.min(15, rawBonusPct);
  return {
    stage3Count,
    stage5Count,
    powerBonusPct: cappedBonusPct,
    repairDiscountPct: cappedBonusPct,
  };
}

export function getArmorFortressPvpMult(state: MemberRpgState): number {
  const armor = state.tools.armor;
  if (armor.level <= 0 || armor.durability <= 0) {
    return 1;
  }
  if (armor.enchant?.id === "fortress") {
    return 1 + ([0.08, 0.14, 0.22, 0.28] as const)[getEnchantTierIndex(armor.enchant.tier)];
  }
  if (armor.enchant?.id === "aegis_sultan") {
    return 1 + ([0.08, 0.12, 0.18, 0.25] as const)[getEnchantTierIndex(armor.enchant.tier)];
  }
  return 1;
}

export function computeArmorDamageReductionRate(state: MemberRpgState): number {
  const armor = state.tools.armor;
  if (armor.level <= 0 || armor.durability <= 0) {
    return 0;
  }
  const baseLv = Math.min(10, armor.level);
  const masterLv = Math.max(0, armor.level - 10);
  const baseMit = baseLv * 0.04 + masterLv * 0.0035; // Lv.10 = 40%, Lv.50 = 54%
  const enchantBonus =
    armor.enchant?.id === "fortress" || armor.enchant?.id === "phoenix_ward"
      ? ([0.04, 0.06, 0.08, 0.1] as const)[getEnchantTierIndex(armor.enchant.tier)]
      : 0;
  return Math.min(0.58, baseMit + enchantBonus);
}

export function computeBossHpDamage(
  rawDamage: number,
  state: MemberRpgState,
  minDamage = 12,
  extraFactor = 1,
): number {
  const armorMit = computeArmorDamageReductionRate(state);
  const extraDr = Math.max(0, Math.min(0.45, 1 - extraFactor));
  const combinedDr = Math.min(0.68, armorMit + extraDr);
  const mitigated = Math.round(rawDamage * (1 - combinedDr));
  return Math.max(minDamage, mitigated);
}
