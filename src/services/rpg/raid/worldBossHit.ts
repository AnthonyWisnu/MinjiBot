import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import type { RandomProvider } from "../../member/randomProvider";
import {
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_BOSS_SLAYER_WB_CAP_PCT,
  ENCHANT_CHRONO_EDGE_POWER_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_SOUL_BREAKER_POWER_PCT,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  PET_CENTAUR_WB_FLAT_DMG,
  resolveFatalHpSurvival,
} from "../rpgCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import {
  computeBossHpDamage,
  computeSkillAgiCritRate,
  computeSkillLukBonusPct,
  computeSkillStrPowerPct,
  getActiveFoodBuff,
  getFeaturedPet,
  getPetHungerScale,
  isBuffActive,
  MAX_PLAYER_HP,
  resolveSetResonance,
  type MemberRpgState,
} from "../rpgState";
import {
  WORLD_BOSS_MIN_DAMAGE_PER_HIT,
  WORLD_BOSS_MAX_DAMAGE_PER_HIT,
  WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT,
} from "./raid.constants";
import type { ActiveWorldBoss } from "./raid.types";

export function resolveWorldBossHit(
  state: MemberRpgState,
  level: number,
  activeBoss: ActiveWorldBoss,
  groupJid: string,
  nowMs: number,
  random: RandomProvider,
) {
  const power = calculatePlayerCombatPower(level, state, undefined, nowMs);
  const featured = getFeaturedPet(state);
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
  const bossSlayerWbCapPct =
    swordEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_WB_CAP_PCT[swordEnchant.tier] : 0;
  const thornsBossPct =
    armorEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armorEnchant.tier] : 0;
  const executionerCritBonus =
    swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
  const variancePct = random.intBetween(150, 210);
  const critChance = Math.min(0.6, 0.1 + computeSkillAgiCritRate(state.skills.agi) + executionerCritBonus);
  const isCrit = random.chance(critChance);
  const critMult = isCrit ? 1.45 + computeSkillLukBonusPct(state.skills.luk) * 0.008 : 1;

  const extraEnchantPct = bossSlayerPct + chronoEdgePct + soulBreakerPct + thornsBossPct;
  const hungerScale = getPetHungerScale(featured);
  const centaurFlatDmg =
    featured?.id === "centaur" && featured.stage > 0
      ? Math.round(PET_CENTAUR_WB_FLAT_DMG[featured.stage] * hungerScale)
      : 0;
  const bossFrenzyActive = isFlashWeatherActive(groupJid, "boss_frenzy", nowMs);
  const frenzyDmgMult = bossFrenzyActive ? 1.3 : 1;
  const strFlatDmg = Math.round(computeSkillStrPowerPct(state.skills.str) * 4);
  const rawUncapped = Math.round(
    ((power * variancePct) / 100 + strFlatDmg + centaurFlatDmg) *
      critMult *
      (1 + extraEnchantPct / 100) *
      frenzyDmgMult,
  );
  const resonance = resolveSetResonance(state);
  const highGearBonusCapPct =
    state.tools.sword.level >= 20 && swordActive
      ? Math.min(35, (state.tools.sword.level - 15) * 2) + resonance.worldBossCapBonusPct
      : 0;
  const basePerHitCap = isCrit ? WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT : WORLD_BOSS_MAX_DAMAGE_PER_HIT;
  const effectivePerHitCap = Math.round(
    basePerHitCap *
      (1 + bossSlayerWbCapPct / 100) *
      (1 + highGearBonusCapPct / 100) *
      frenzyDmgMult,
  );
  const cappedHit = Math.max(
    WORLD_BOSS_MIN_DAMAGE_PER_HIT,
    Math.min(effectivePerHitCap, rawUncapped),
  );
  const damageDealt = Math.min(activeBoss.currentHp, cappedHit);

  const rawCounter = random.intBetween(24, 40) + (state.tools.sword.level >= 20 ? 6 : 0);
  const shieldDrPct = isBuffActive(state, "perisaibaja", nowMs) ? 30 : 0;
  const foodDefPct = getActiveFoodBuff(state, nowMs)?.defPct ?? 0;
  const shieldFactor = Math.max(0.55, 1 - (shieldDrPct + foodDefPct) / 100);
  const hpLost = computeBossHpDamage(
    rawCounter,
    state,
    shieldDrPct > 0 ? 10 : 14,
    shieldFactor,
  );
  const rawHpAfter = Math.max(0, state.hp - hpLost);
  const fatalGuard = resolveFatalHpSurvival(rawHpAfter, true, state, (c) => random.chance(c));
  const safeHpBase = level >= 15 ? fatalGuard.hpAfter : Math.max(1, fatalGuard.hpAfter);
  const vampiricHealed =
    safeHpBase > 0 && swordEnchant?.id === "vampiric"
      ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier]
      : 0;
  const hpAfter =
    vampiricHealed > 0 ? Math.min(MAX_PLAYER_HP, safeHpBase + vampiricHealed) : safeHpBase;

  return {
    featured,
    swordEnchant,
    swordActive,
    armorActive,
    isCrit,
    bossFrenzyActive,
    damageDealt,
    hpLost,
    hpAfter,
  };
}
