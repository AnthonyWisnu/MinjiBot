import type { CorruptionPetSynergy } from "./petBonuses.catalog";
import {
  PET_GRIFFIN_KORUPSI_RATE_BONUS,
  PET_KYUBI_KORUPSI_MONEY_PCT,
  PET_CENTAUR_KORUPSI_MONEY_PCT,
  PET_NAGA_KORUPSI_MONEY_PCT,
  PET_KUCING_KORUPSI_CRATE_BONUS,
  PET_PHONIX_KORUPSI_XP_PCT,
  PET_GRIFFIN_OTT_FINE_DISCOUNT_PCT,
  PET_CENTAUR_JAIL_REDUCTION_MIN,
  PET_PHONIX_OTT_BONUS_XP,
  PET_GRIFFIN_BOSS_MIT_PCT,
  PET_PHONIX_BOSS_MIT_PCT,
  PET_PHONIX_BOSS_XP_PCT,
  PET_KYUBI_BOSS_MONEY_PCT,
  PET_KUCING_BOSS_DROP_BONUS,
  PET_PHONIX_ACTIVE_XP_PCT,
  PET_PHONIX_REBIRTH_FLARE_CHANCE,
  PET_GRIFFIN_UGD_SAVE_CHANCE,
} from "./petBonuses.catalog";
import { ENCHANT_PHOENIX_WARD_HEAL, ENCHANT_PHOENIX_WARD_SAVE_CHANCE } from "./legacyEnchant.catalog";
import {
  type MemberRpgState,
  PET_TYPES,
  clampPetStage,
  type PetType,
  type PetEvolutionStage,
  MAX_TOOL_LEVEL,
  getFeaturedPet,
  getPetHungerScale,
  resolveSetResonance,
} from "../rpgState";
/**
 * Menghitung sinergi seluruh pet yang dimiliki untuk .korupsi & .megakorupsi.
 * Setiap spesies yang dimiliki (level > 0) ikut bekerja aktif tanpa terkunci featured pet,
 * dan makin banyak pet / total stage evolusi akan menaikkan peluang sukses maupun peluang jackpot.
 */
export function resolveCorruptionPetSynergy(state: MemberRpgState): CorruptionPetSynergy {
  let ownedCount = 0;
  let totalStage = 0;
  for (const petKey of PET_TYPES) {
    const pet = state.pets[petKey];
    if (pet.level <= 0) continue;
    ownedCount += 1;
    totalStage += clampPetStage(pet.stage);
  }

  const kucingOwned = state.pets.kucing.level > 0;
  const kyubiOwned = state.pets.kyubi.level > 0;
  const centaurOwned = state.pets.centaur.level > 0;
  const griffinOwned = state.pets.griffin.level > 0;
  const nagaOwned = state.pets.naga.level > 0;
  const phonixOwned = state.pets.phonix.level > 0;

  const kucingStage = clampPetStage(state.pets.kucing.stage);
  const kyubiStage = clampPetStage(state.pets.kyubi.stage);
  const centaurStage = clampPetStage(state.pets.centaur.stage);
  const griffinStage = clampPetStage(state.pets.griffin.stage);
  const nagaStage = clampPetStage(state.pets.naga.stage);
  const phonixStage = clampPetStage(state.pets.phonix.stage);

  const griffinRateBonus = griffinOwned ? PET_GRIFFIN_KORUPSI_RATE_BONUS[griffinStage] : 0;
  const squadRateBonus =
    ownedCount > 0 ? Math.min(0.12, ownedCount * 0.015 + totalStage * 0.0015) : 0;
  const successRateBonus = Math.min(0.16, squadRateBonus + griffinRateBonus);

  const bonusTriggerChance =
    ownedCount > 0 ? Math.min(0.8, ownedCount * 0.09 + totalStage * 0.01) : 0;
  const tier2Chance =
    ownedCount > 0 ? Math.min(0.65, ownedCount * 0.075 + totalStage * 0.007) : 0;
  const tier3Chance =
    ownedCount >= 2 || totalStage >= 4
      ? Math.min(0.45, Math.max(0, ownedCount - 1) * 0.065 + totalStage * 0.005)
      : 0;

  const kyubiMoneyPct = kyubiOwned ? PET_KYUBI_KORUPSI_MONEY_PCT[kyubiStage] : 0;
  const centaurMoneyPct = centaurOwned ? PET_CENTAUR_KORUPSI_MONEY_PCT[centaurStage] : 0;
  const nagaMoneyPct = nagaOwned ? PET_NAGA_KORUPSI_MONEY_PCT[nagaStage] : 0;
  const guaranteedMoneyPct = kyubiMoneyPct + centaurMoneyPct + nagaMoneyPct;

  const kucingCrateBonus = kucingOwned ? PET_KUCING_KORUPSI_CRATE_BONUS[kucingStage] : 0;
  const squadCrateBonus =
    ownedCount > 1 || totalStage > 0
      ? Math.min(0.18, Math.max(0, ownedCount - 1) * 0.025 + totalStage * 0.0025)
      : 0;
  const totalCrateBonus = kucingCrateBonus + squadCrateBonus;

  const phonixXpPct = phonixOwned ? PET_PHONIX_KORUPSI_XP_PCT[phonixStage] : 0;
  const griffinFineDiscountPct = griffinOwned
    ? PET_GRIFFIN_OTT_FINE_DISCOUNT_PCT[griffinStage]
    : 0;
  const centaurJailReductionMin = centaurOwned
    ? PET_CENTAUR_JAIL_REDUCTION_MIN[centaurStage]
    : 0;
  const phonixOttBonusXp = phonixOwned ? PET_PHONIX_OTT_BONUS_XP[phonixStage] : 0;

  const nagaEmasChance = nagaOwned ? Math.min(0.6, 0.14 + nagaStage * 0.08) : 0;
  const nagaEmasMax = nagaOwned && nagaStage >= 4 ? 2 : 1;
  const nagaBerlianChance =
    nagaOwned && nagaStage >= 2 ? Math.min(0.28, 0.06 + (nagaStage - 1) * 0.05) : 0;

  return {
    ownedCount,
    totalStage,
    successRateBonus,
    bonusTriggerChance,
    tier2Chance,
    tier3Chance,
    guaranteedMoneyPct,
    kyubiMoneyPct,
    centaurMoneyPct,
    nagaMoneyPct,
    kucingCrateBonus,
    squadCrateBonus,
    totalCrateBonus,
    phonixXpPct,
    griffinRateBonus,
    griffinFineDiscountPct,
    centaurJailReductionMin,
    phonixOttBonusXp,
    nagaOwned,
    nagaEmasChance,
    nagaEmasMax,
    nagaBerlianChance,
  };
}

export interface DungeonPetSynergy {
  griffinMitPct: number;
  phonixMitPct: number;
  phonixXpPct: number;
  kyubiMoneyPct: number;
  kucingDropBonus: number;
  nagaMaterialBonusChance: number;
}

function getOwnedPetStage(state: MemberRpgState, petId: PetType): PetEvolutionStage | 0 {
  const pet = state.pets[petId];
  return pet.level > 0 ? clampPetStage(pet.stage) : 0;
}

/**
 * Sinergi seluruh pet yang dimiliki untuk .dungeon tanpa terkunci 1 featured pet saja:
 * Griffin & Phonix menahan damage, Kyubi menambah uang, Kucing & Naga mendongkrak drop peti/material.
 */
export function resolveDungeonPetSynergy(state: MemberRpgState): DungeonPetSynergy {
  const kucingStage = getOwnedPetStage(state, "kucing");
  const kyubiStage = getOwnedPetStage(state, "kyubi");
  const griffinStage = getOwnedPetStage(state, "griffin");
  const nagaStage = getOwnedPetStage(state, "naga");
  const phonixStage = getOwnedPetStage(state, "phonix");

  return {
    griffinMitPct: griffinStage > 0 ? PET_GRIFFIN_BOSS_MIT_PCT[griffinStage] : 0,
    phonixMitPct: phonixStage > 0 ? PET_PHONIX_BOSS_MIT_PCT[phonixStage] : 0,
    phonixXpPct: phonixStage > 0 ? PET_PHONIX_BOSS_XP_PCT[phonixStage] : 0,
    kyubiMoneyPct: kyubiStage > 0 ? PET_KYUBI_BOSS_MONEY_PCT[kyubiStage] : 0,
    kucingDropBonus: kucingStage > 0 ? PET_KUCING_BOSS_DROP_BONUS[kucingStage] : 0,
    nagaMaterialBonusChance: nagaStage > 0 ? Math.min(0.35, 0.05 + nagaStage * 0.06) : 0,
  };
}

/**
 * Pengali bonus hadiah uang Dungeon berbasis beban Power boss per anggota (effectiveBossPower)
 * dengan kurva diminishing return anti-inflasi hingga cap +280% pada Power >= 5.286.
 */
export function computeDungeonPowerBonusPct(effectiveBossPower: number): number {
  const safePower = Math.max(0, Math.floor(effectiveBossPower));
  const tier1 = Math.min(1_000, safePower) * 0.1;
  const tier2 = Math.max(0, Math.min(2_000, safePower - 1_000)) * 0.05;
  const tier3 = Math.max(0, safePower - 3_000) * 0.035;
  return Math.min(280, Math.round(tier1 + tier2 + tier3));
}

/**
 * Bonus uang Pickaxe / FishingRod seragam hingga Lv.50 (+250% cap anti-inflasi):
 * Lv.1-10 +15%/lv, Lv.11-20 +5%/lv, Lv.21-30 +3%/lv, Lv.31-50 +1%/lv.
 */
export function computeToolGatheringMoneyBonusPct(toolLevel: number): number {
  const safeLv = Math.max(0, Math.min(MAX_TOOL_LEVEL, Math.floor(toolLevel)));
  return (
    Math.min(10, safeLv) * 15 +
    Math.max(0, Math.min(10, safeLv - 10)) * 5 +
    Math.max(0, Math.min(10, safeLv - 20)) * 3 +
    Math.max(0, safeLv - 30) * 1
  );
}

/**
 * Durability Mastery: makin tinggi level alat, makin awet!
 * Lv.1-10: -baseWearUnder11 | Lv.11-20: -3 | Lv.21-30: -2 (atau 0 saat luckyZeroWear).
 * Centaur aktif memangkas keausan tambahan -1 poin (jika masih > 0).
 */
export function computeGearDurabilityWear(
  toolLevel: number,
  baseWearUnder11: number,
  featuredPet: { id: PetType; stage: number } | null,
  luckyZeroWear: boolean,
): number {
  let wearMag: number;
  if (toolLevel >= 21) {
    wearMag = luckyZeroWear ? 0 : 2;
  } else if (toolLevel >= 11) {
    wearMag = 3;
  } else {
    wearMag = Math.max(1, Math.floor(baseWearUnder11));
  }
  if (wearMag > 0 && featuredPet?.id === "centaur" && featuredPet.stage > 0) {
    wearMag = Math.max(1, wearMag - 1);
  }
  return -wearMag;
}

/**
 * Bonus XP aktif dari Phonix (Stage 1-5: +10% s/d +50%) pada aktivitas RPG.
 */
export function applyPhonixActiveXpBonus(baseXp: number, state: MemberRpgState): number {
  const featured = getFeaturedPet(state);
  const scale = getPetHungerScale(featured);
  const pct =
    featured?.id === "phonix" && featured.stage > 0
      ? Math.round(PET_PHONIX_ACTIVE_XP_PCT[featured.stage] * scale)
      : 0;
  return pct > 0 ? Math.round((baseXp * (100 + pct)) / 100) : baseXp;
}

/**
 * Resolusi penyelamatan HP fatal (mencegah UGD) dari:
 * 1) Set Resonance (Master Lv.20+ s/d Divine Lv.50) bila menang tipis
 * 2) Phoenix Ward armor enchant (<= 35% cap)
 * 3) Rebirth Flare Phonix (Stage 4-5, <= 35% cap, lemah 50% jika hunger < 20%)
 * 4) Perisai Griffin (Stage 1-5, <= 35% cap, lemah 50% jika hunger < 20%)
 */
export function resolveFatalHpSurvival(
  rawHpAfter: number,
  won: boolean,
  state: MemberRpgState,
  rollChance: (chance: number) => boolean,
): { hpAfter: number; survivalNote: string | null } {
  if (rawHpAfter > 0) {
    return { hpAfter: rawHpAfter, survivalNote: null };
  }
  const resonance = resolveSetResonance(state);
  if (won && resonance.ugdShieldHp > 0) {
    return {
      hpAfter: resonance.ugdShieldHp,
      survivalNote: `${resonance.label ?? "Set Resonance"} (+${String(resonance.ugdShieldHp)} HP anti-UGD)`,
    };
  }
  const armorEnchant =
    state.tools.armor.level > 0 && state.tools.armor.durability > 0
      ? state.tools.armor.enchant
      : null;
  if (armorEnchant?.id === "phoenix_ward") {
    const chance = Math.min(0.35, ENCHANT_PHOENIX_WARD_SAVE_CHANCE[armorEnchant.tier]);
    if (chance > 0 && rollChance(chance)) {
      const healHp = ENCHANT_PHOENIX_WARD_HEAL[armorEnchant.tier];
      return {
        hpAfter: healHp,
        survivalNote: `Phoenix Ward (+${String(healHp)} HP anti-UGD)`,
      };
    }
  }
  const featured = getFeaturedPet(state);
  const hungerScale = getPetHungerScale(featured);
  if (featured?.id === "phonix" && featured.stage >= 4) {
    const chance = Math.min(0.35, PET_PHONIX_REBIRTH_FLARE_CHANCE[featured.stage] * hungerScale);
    if (chance > 0 && rollChance(chance)) {
      return {
        hpAfter: 25,
        survivalNote: "Rebirth Flare Phonix (+25 HP selamat dari UGD)",
      };
    }
  }
  if (featured?.id === "griffin" && featured.stage > 0) {
    const chance = Math.min(0.35, PET_GRIFFIN_UGD_SAVE_CHANCE[featured.stage] * hungerScale);
    if (chance > 0 && rollChance(chance)) {
      return {
        hpAfter: 5,
        survivalNote: "Perisai Griffin (+5 HP blok UGD)",
      };
    }
  }
  return { hpAfter: 0, survivalNote: null };
}
