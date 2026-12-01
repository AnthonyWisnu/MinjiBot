import type { ProfileThemeId } from "../../member/profileThemes";
import type {
  PetType,
  PetEvolutionStage,
  PetExpeditionState,
  SkillKey,
  BuffKey,
  FarmState,
  FoodBuffState,
  MemberRpgState,
} from "./rpgState.types";
import { MAX_SKILL_STAT, MAX_FARM_PLOTS } from "./rpgState.gear";

export function getTotalSkillPointsForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return safeLevel * 2;
}

export function getSpentSkillPointsForStat(statVal: number): number {
  const safe = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(statVal)));
  return Math.min(75, safe) + Math.max(0, safe - 75) * 2;
}

export function getSkillUpgradeSpCost(currentStat: number, amount: number): number {
  const before = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(currentStat)));
  const after = Math.max(before, Math.min(MAX_SKILL_STAT, before + Math.max(0, Math.floor(amount))));
  return getSpentSkillPointsForStat(after) - getSpentSkillPointsForStat(before);
}

export function getSpentSkillPoints(state: MemberRpgState): number {
  return (
    getSpentSkillPointsForStat(state.skills.str) +
    getSpentSkillPointsForStat(state.skills.agi) +
    getSpentSkillPointsForStat(state.skills.luk) +
    getSpentSkillPointsForStat(state.skills.int) +
    getSpentSkillPointsForStat(state.skills.cha)
  );
}

export function computeSkillStrPowerPct(strStat: number): number {
  const s = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(strStat)));
  return Math.min(
    100,
    Math.min(50, s) * 1.0 + Math.max(0, Math.min(50, s - 50)) * 0.6 + Math.max(0, s - 100) * 0.4,
  );
}

export function computeSkillAgiCritRate(agiStat: number): number {
  const a = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(agiStat)));
  return Math.min(
    0.28,
    (Math.min(50, a) * 0.24 + Math.max(0, Math.min(50, a - 50)) * 0.18 + Math.max(0, a - 100) * 0.14) / 100,
  );
}

export function computeSkillAgiDodgeRate(agiStat: number): number {
  return computeSkillAgiCritRate(agiStat);
}

export function computeSkillLukBonusPct(lukStat: number): number {
  const l = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(lukStat)));
  return Math.min(
    65,
    Math.min(50, l) * 0.7 + Math.max(0, Math.min(50, l - 50)) * 0.35 + Math.max(0, l - 100) * 0.25,
  );
}

export function computeSkillIntXpMult(intStat: number): number {
  const i = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(intStat)));
  const bonus =
    (Math.min(50, i) * 0.25 + Math.max(0, Math.min(50, i - 50)) * 0.15 + Math.max(0, i - 100) * 0.1) / 100;
  return 1 + Math.min(0.25, bonus);
}

export function computeSkillChaBonusPct(chaStat: number): number {
  const c = Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(chaStat)));
  return Math.min(
    35,
    Math.round(Math.min(50, c) * 0.4 + Math.max(0, Math.min(50, c - 50)) * 0.18 + Math.max(0, c - 100) * 0.12),
  );
}

export function withActiveFoodBuff(
  state: MemberRpgState,
  foodBuff: FoodBuffState | null,
): MemberRpgState {
  return {
    ...state,
    activeFoodBuff: foodBuff ? { ...foodBuff } : null,
  };
}

export function getActiveFoodBuff(state: MemberRpgState, nowMs: number = Date.now()): FoodBuffState | null {
  if (!state.activeFoodBuff || state.activeFoodBuff.expiresAt <= nowMs) return null;
  return state.activeFoodBuff;
}

export function withSkills(
  state: MemberRpgState,
  nextSkills: Record<SkillKey, number>,
): MemberRpgState {
  return {
    ...state,
    skills: {
      str: Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(nextSkills.str))),
      agi: Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(nextSkills.agi))),
      luk: Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(nextSkills.luk))),
      int: Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(nextSkills.int))),
      cha: Math.max(0, Math.min(MAX_SKILL_STAT, Math.floor(nextSkills.cha))),
    },
  };
}

export function withFarm(state: MemberRpgState, nextFarm: FarmState): MemberRpgState {
  const cleanHarvest: Record<string, number> = {};
  for (const [k, v] of Object.entries(nextFarm.harvest)) {
    const qty = Math.floor(v);
    if (qty > 0) cleanHarvest[k.toLowerCase()] = qty;
  }
  return {
    ...state,
    farm: {
      plots: nextFarm.plots.slice(0, MAX_FARM_PLOTS).map((p) => ({ ...p })),
      harvest: cleanHarvest,
    },
  };
}

export function withBuffUntil(
  state: MemberRpgState,
  key: BuffKey,
  untilMs: number,
): MemberRpgState {
  return {
    ...state,
    buffs: {
      ...state.buffs,
      [key]: Math.max(0, Math.floor(untilMs)),
    },
  };
}

export function isBuffActive(
  state: MemberRpgState,
  key: BuffKey,
  nowMs: number = Date.now(),
): boolean {
  return state.buffs[key] > nowMs;
}

export function withBossRaidStatsDelta(
  state: MemberRpgState,
  delta: { damageDelta?: number; killsDelta?: number; mvpDelta?: number },
): MemberRpgState {
  return {
    ...state,
    bossDamageTotal: Math.max(0, state.bossDamageTotal + Math.floor(delta.damageDelta ?? 0)),
    bossKills: Math.max(0, state.bossKills + Math.floor(delta.killsDelta ?? 0)),
    bossMvpCount: Math.max(0, state.bossMvpCount + Math.floor(delta.mvpDelta ?? 0)),
  };
}

export function withPetExpedition(
  state: MemberRpgState,
  expedition: PetExpeditionState | null,
): MemberRpgState {
  return {
    ...state,
    petExpedition: expedition ? { ...expedition } : null,
  };
}

export function withProfileTheme(state: MemberRpgState, themeId: ProfileThemeId): MemberRpgState {
  const owned = Array.from(new Set<ProfileThemeId>(["midnight", ...state.ownedThemes, themeId]));
  return {
    ...state,
    profileTheme: themeId,
    ownedThemes: owned,
  };
}

export function withOwnedThemeAdded(
  state: MemberRpgState,
  themeId: ProfileThemeId,
): MemberRpgState {
  const owned = Array.from(new Set<ProfileThemeId>(["midnight", ...state.ownedThemes, themeId]));
  return {
    ...state,
    ownedThemes: owned,
  };
}

export const PET_RARITY_ORDER: Record<PetType, number> = {
  kucing: 1,
  kyubi: 2,
  centaur: 3,
  griffin: 4,
  naga: 5,
  phonix: 6,
};

export interface FeaturedPetSummary {
  id: PetType;
  level: number;
  exp: number;
  hunger: number;
  stage: PetEvolutionStage;
  power: number;
}
