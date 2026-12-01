import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, scaleMoneyByLevel } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { toWibDateKey } from "../../../utils/wibDate";
import { INFINITE_RPG_COOLDOWNS_MS } from "../cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  PET_GRIFFIN_BOSS_MIT_PCT,
  PET_KUCING_CRATE_BONUS,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  PET_PHONIX_BOSS_MIT_PCT,
  resolveFatalHpSurvival,
} from "../rpgCatalog";
import {
  computeBossHpDamage,
  computeSkillAgiCritRate,
  getActiveFoodBuff,
  getDailyActivityForDay,
  getFeaturedPet,
  getPetHungerScale,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withDailyActivityUpdated,
  withHp,
  withItemDelta,
  withItemsDelta,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
  type CrateType,
} from "../rpgState";
import { POTION_HEAL_AMOUNT, MIN_HP_FOR_COMBAT, ADVENTURE_ZONES } from "./infinite.constants";
import type { HealResult, AdventureResult } from "./adventureAndShop.types";
import { applyActivePetCombatProgression, getEffectiveActionCooldownMs } from "./combatRules";
import { PetExpedition } from "./petExpedition";

export abstract class Adventure extends PetExpedition {
  async healPlayer(groupJid: string, userJid: string, requestedCount?: number): Promise<HealResult> {
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      if (state.hp >= MAX_PLAYER_HP) {
        throw new AppUserError("HP kamu sudah penuh (100/100)! Tidak perlu pakai potion.");
      }

      const ownedPotions = state.items.potion ?? 0;
      if (ownedPotions <= 0) {
        throw new AppUserError(
          "Kamu belum punya Potion HP! Beli dulu di toko: *.shop buy potion 3*",
        );
      }

      const missingHp = MAX_PLAYER_HP - state.hp;
      const neededToFull = Math.ceil(missingHp / POTION_HEAL_AMOUNT);
      const countToUse =
        requestedCount !== undefined
          ? Math.max(1, Math.min(requestedCount, ownedPotions, neededToFull))
          : Math.min(ownedPotions, neededToFull);

      const hpAfter = Math.min(MAX_PLAYER_HP, state.hp + countToUse * POTION_HEAL_AMOUNT);
      const nextState = withItemDelta(withHp(state, hpAfter), "potion", -countToUse);

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        potionsUsed: countToUse,
        hpBefore: state.hp,
        hpAfter,
        potionsLeft: nextState.items.potion ?? 0,
      };
    });
  }

  async runAdventure(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<AdventureResult> {
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS.adventure ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const zone =
      ADVENTURE_ZONES[this.random.intBetween(0, ADVENTURE_ZONES.length - 1)] ?? ADVENTURE_ZONES[0];
    const baseMoney = BigInt(this.random.intBetween(55_000, 140_000));
    const baseXp = this.random.intBetween(90, 180);
    const xpGained = applyGroupXpEvent(groupJid, baseXp, nowMs);
    const rawDamage = this.random.intBetween(18, 34);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const effectiveLevel = resolveEffectiveLevel(profile);
      const state = parseRpgState(profile.rpgState);
      if (effectiveLevel < 10) {
        throw new AppUserError(
          `Petualangan (.adventure) membutuhkan minimal *Level 10* (levelmu saat ini Lv.${String(effectiveLevel)}). Kumpulkan XP dari *.mulung* dulu!`,
        );
      }

      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa berpetualang sebelum bebas atau ketik *.bebaspenjara*.`,
        );
      }

      const ugdRem = getRemainingUgdMs(state, nowMs);
      if (ugdRem > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD! Istirahat dulu *${formatRemainingDuration(ugdRem)}* lagi.`,
        );
      }

      if (state.hp < MIN_HP_FOR_COMBAT) {
        throw new AppUserError(
          `HP kamu terlalu rendah (${String(state.hp)}/100)! Pulihkan dulu dengan *.heal* sebelum berpetualang.`,
        );
      }

      const effectiveCooldownMs = getEffectiveActionCooldownMs(state, cooldownMs);
      const cdRem = getRemainingCooldownMs(state, "adventure", effectiveCooldownMs, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Kamu baru pulang berpetualang. Tunggu *${formatRemainingDuration(cdRem)}* lagi.`,
        );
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
      const foodBuff = getActiveFoodBuff(state, nowMs);
      const petMitFactor = Math.max(0.55, 1 - (petDrPct + (foodBuff?.defPct ?? 0)) / 100);
      const hpLost = computeBossHpDamage(rawDamage, state, 12, petMitFactor);
      const rawHpAfter = Math.max(0, state.hp - hpLost);
      const fatalGuard = resolveFatalHpSurvival(rawHpAfter, true, state, (c) =>
        this.random.chance(c),
      );

      const effectiveSwordLevel =
        state.tools.sword.durability > 0 ? state.tools.sword.level : 0;
      const swordEnchant = effectiveSwordLevel > 0 ? state.tools.sword.enchant : null;
      const vampiricHealed =
        fatalGuard.hpAfter > 0 && swordEnchant?.id === "vampiric"
          ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier]
          : 0;
      const hpAfter =
        vampiricHealed > 0
          ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHealed)
          : fatalGuard.hpAfter;

      const executionerChance =
        swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
      const totalCritChance = Math.min(0.6, computeSkillAgiCritRate(state.skills.agi) + executionerChance);
      const executionerCrit = totalCritChance > 0 && this.random.chance(totalCritChance);
      const todayKey = toWibDateKey(now);
      const activityToday = getDailyActivityForDay(state, todayKey);
      const isDiminished = activityToday.adventureCount >= 5;

      const foodXpMult = foodBuff && foodBuff.xpPct > 0 ? 1 + foodBuff.xpPct / 100 : 1;
      const rawXpCap = capXpBoost(baseXp, applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(
          Math.round((executionerCrit ? xpGained * 1.2 : xpGained) * foodXpMult),
          state,
        ),
        state.prestige,
      ), state.legacyStars);
      const finalXpGained = isDiminished ? Math.max(10, Math.floor(rawXpCap / 2)) : rawXpCap;

      const swordBonusPct =
        Math.min(10, effectiveSwordLevel) * 8 +
        Math.max(0, Math.min(10, effectiveSwordLevel - 10)) * 3 +
        Math.max(0, effectiveSwordLevel - 20) * 2 +
        (foodBuff?.atkPct ?? 0);
      const kyubiAdvBonusPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? Math.round(PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage] * petHungerScale)
          : 0;
      const execMoneyPct = executionerCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
      const boostedBase =
        (baseMoney * BigInt(100 + swordBonusPct + kyubiAdvBonusPct + execMoneyPct)) / 100n;
      const rawAdvMoney = applyPrestigeMoneyBoost(scaleMoneyByLevel(boostedBase, effectiveLevel), state.prestige);
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        isDiminished ? rawAdvMoney / 2n : rawAdvMoney,
      );

      const dropMult = executionerCrit ? 2 : 1;
      const itemsFound: Record<string, number> = {
        kayu: this.random.intBetween(1, 3),
        batu: this.random.intBetween(1, 3),
        besi: this.random.intBetween(1, 2),
      };
      if (this.random.chance(Math.min(0.85, 0.4 * dropMult))) {
        itemsFound.emas = this.random.intBetween(1, 2);
      }
      if (this.random.chance(Math.min(0.4, 0.15 * dropMult))) {
        itemsFound.berlian = 1;
      }
      if (this.random.chance(0.55)) {
        itemsFound.daging = this.random.intBetween(1, 3);
      }

      const kucingCrateBonus =
        featured?.id === "kucing" && featured.stage > 0
          ? PET_KUCING_CRATE_BONUS[featured.stage] * petHungerScale
          : 0;
      let crateFound: CrateType | null = null;
      if (this.random.chance(Math.min(0.25, (0.05 + kucingCrateBonus * 0.25) * dropMult))) {
        crateFound = "mythic";
      } else if (this.random.chance(Math.min(0.45, (0.2 + kucingCrateBonus * 0.5) * dropMult))) {
        crateFound = "uncommon";
      } else if (this.random.chance(Math.min(0.8, (0.45 + kucingCrateBonus) * dropMult))) {
        crateFound = "common";
      }

      const maxCombatLv = Math.max(
        effectiveSwordLevel,
        state.tools.armor.durability > 0 ? state.tools.armor.level : 0,
      );
      const wearDelta = computeGearDurabilityWear(
        maxCombatLv,
        3,
        featured,
        this.random.chance(0.35),
      );
      let nextState = withDailyActivityUpdated(
        withUpdatedCooldown(withHp(state, hpAfter), "adventure", nowMs),
        todayKey,
        { adventureCount: 1 },
      );
      if (hpAfter === 0 && effectiveLevel >= 15) {
        nextState = withUgdUntil(nextState, nowMs + 10 * 60 * 1000);
      }
      nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });
      nextState = withItemsDelta(nextState, itemsFound);
      nextState = applyActivePetCombatProgression(nextState, 120, 4);
      if (crateFound) {
        nextState = withCrateDelta(nextState, crateFound, 1);
      }

      const enchantNotes: string[] = [];
      if (fatalGuard.survivalNote) {
        enchantNotes.push(fatalGuard.survivalNote);
      }
      if (hpAfter === 0 && effectiveLevel >= 15) {
        enchantNotes.push("Masuk UGD 10 menit karena HP habis (.bebasugd / Elixir)");
      }
      if (isDiminished) {
        enchantNotes.push("Lelah >5x adventure/hari (hasil 50%)");
      }
      if (vampiricHealed > 0) {
        enchantNotes.push(`Vampiric (+${String(vampiricHealed)} HP)`);
      }
      if (executionerCrit) {
        enchantNotes.push(" Executioner Crit (+25% Cuan, +20% XP, 2x Drop)");
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: finalXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "adventure",
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyGained, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        zone,
        moneyGained,
        xpGained: finalXpGained,
        hpLost,
        hpAfter,
        itemsFound,
        crateFound,
        currentMoney: settledProfile.moneyBalance,
        vampiricHealed,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }
}
