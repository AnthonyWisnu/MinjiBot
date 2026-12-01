import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, scaleMoneyByLevel } from "../../../../utils/currency";
import { applyGroupXpEvent } from "../../../group/groupXpEvent.cache";
import { capXpBoost } from "../../../member/economy/xpBoost.policy";
import { isFlashWeatherActive } from "../../../group/groupFlashEvent.cache";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../../member/level.service";
import { toWibDateKey } from "../../../../utils/wibDate";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../../careerPrestigeCatalog";
import { RPG_COOLDOWNS_MS } from "../../cooldownCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  computeToolGatheringMoneyBonusPct,
  ENCHANT_ABUNDANT_EXTRA,
  ENCHANT_ABUNDANT_MONEY_PCT,
  ENCHANT_ALCHEMIST_TIDE_DROP_CHANCE,
  ENCHANT_ALCHEMIST_TIDE_MONEY_PCT,
  ENCHANT_MIDAS_TOUCH_DROP_CHANCE,
  ENCHANT_MIDAS_TOUCH_MONEY_PCT,
  ENCHANT_TREASURE_BONUS,
  ENCHANT_VEIN_BONUS,
  PET_KUCING_CRATE_BONUS,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  PET_NAGA_MINERAL_BONUS,
} from "../../rpgCatalog";
import {
  getDailyActivityForDay,
  getFeaturedPet,
  getPetHungerScale,
  getRemainingCooldownMs,
  getRemainingJailMs,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withDailyActivityUpdated,
  withItemsDelta,
  withToolsDurabilityDelta,
  withUpdatedCooldown,
} from "../../rpgState";
import type { RpgJobType } from "./rpgEconomy.constants";
import { JOB_DEFINITIONS } from "./jobDefinitions";
import type { JobRunResult } from "./rpgEconomy.types";
import { GroupTreasuryService } from "./groupTreasury";

export abstract class Jobs extends GroupTreasuryService {
  async runJob(
    groupJid: string,
    userJid: string,
    jobType: RpgJobType,
    now: Date = new Date(),
  ): Promise<JobRunResult> {
    const def = JOB_DEFINITIONS[jobType];
    const cooldownMs = RPG_COOLDOWNS_MS[jobType] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const isRare = this.random.chance(def.rareChance);
    const baseMoney = BigInt(
      isRare
        ? this.random.intBetween(def.rareMinMoney, def.rareMaxMoney)
        : this.random.intBetween(def.minMoney, def.maxMoney),
    );
    const baseXp = isRare ? def.rareXp : def.xp;
    const storyPool = isRare ? def.rareStories : def.stories;
    const story = storyPool[this.random.intBetween(0, storyPool.length - 1)] ?? def.title;
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const jailRemaining = getRemainingJailMs(state, nowMs);
      if (jailRemaining > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRemaining)}* lagi)! Tunggu bebas atau ketik *.bebaspenjara*.`,
        );
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < def.minLevel) {
        throw new AppUserError(
          `Pekerjaan *${def.title}* (\`.${jobType}\`) membutuhkan minimal *Level ${String(def.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}).\nNaikkan lewat *.levelup* atau kerjakan *.mulung* (Min Lv.1)!`,
        );
      }
      const remaining = getRemainingCooldownMs(state, jobType, cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Kamu baru saja ${jobType}. Istirahat dulu *${formatRemainingDuration(remaining)}* lagi.`,
        );
      }

      const featured = getFeaturedPet(state);
      const petHungerScale = getPetHungerScale(featured);
      const isActiveGatherOrHunt =
        jobType === "nambang" || jobType === "mancing" || jobType === "berburu";
      const kyubiActivePct =
        isActiveGatherOrHunt && featured?.id === "kyubi" && featured.stage > 0
          ? Math.round(PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage] * petHungerScale)
          : 0;
      const pickActive =
        state.tools.pickaxe.durability > 0 && state.tools.pickaxe.level > 0;
      const rodActive =
        state.tools.fishingrod.durability > 0 && state.tools.fishingrod.level > 0;

      let gearMoneyPct = 0;
      if (jobType === "nambang" && pickActive) {
        gearMoneyPct = computeToolGatheringMoneyBonusPct(state.tools.pickaxe.level);
        if (state.tools.pickaxe.enchant?.id === "midas_touch") {
          gearMoneyPct += ENCHANT_MIDAS_TOUCH_MONEY_PCT[state.tools.pickaxe.enchant.tier];
        }
      } else if (jobType === "mancing" && rodActive) {
        gearMoneyPct = computeToolGatheringMoneyBonusPct(state.tools.fishingrod.level);
        if (state.tools.fishingrod.enchant?.id === "abundant_harvest") {
          gearMoneyPct += ENCHANT_ABUNDANT_MONEY_PCT[state.tools.fishingrod.enchant.tier];
        } else if (state.tools.fishingrod.enchant?.id === "alchemist_tide") {
          gearMoneyPct += ENCHANT_ALCHEMIST_TIDE_MONEY_PCT[state.tools.fishingrod.enchant.tier];
        }
      }

      const todayKey = toWibDateKey(now);
      const activityToday = getDailyActivityForDay(state, todayKey);
      const isDiminished = activityToday.jobCount >= 6;

      const totalMoneyMultPct = BigInt(100 + gearMoneyPct + kyubiActivePct);
      const rawScaledMoney = applyPrestigeMoneyBoost(
        scaleMoneyByLevel((baseMoney * totalMoneyMultPct) / 100n, playerLevel),
        state.prestige,
      );
      const scaledMoney = isDiminished ? rawScaledMoney / 2n : rawScaledMoney;
      const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledMoney);
      const rawXpGained = capXpBoost(baseXp, applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(applyGroupXpEvent(groupJid, baseXp, nowMs), state),
        state.prestige,
      ), state.legacyStars);
      const xpGained = isDiminished ? Math.max(5, Math.floor(rawXpGained / 2)) : rawXpGained;
      let nextState = withDailyActivityUpdated(
        withUpdatedCooldown(state, jobType, nowMs),
        todayKey,
        { jobCount: 1 },
      );
      let finalStory = story;
      if (isDiminished) {
        finalStory += " (Tenaga lelah >6x kerja/hari: hasil 50%)";
      }
      if (kyubiActivePct > 0) {
        finalStory += ` (Kyubi +${String(kyubiActivePct)}% Cuan)`;
      }

      if (jobType === "nambang") {
        if (pickActive) {
          const pickLv = state.tools.pickaxe.level;
          const pickEnchant = state.tools.pickaxe.enchant;
          const nagaMineralBonus =
            featured?.id === "naga" && featured.stage > 0
              ? PET_NAGA_MINERAL_BONUS[featured.stage] * 0.025 * petHungerScale
              : 0;
          const pickEmasChance = Math.min(0.6, Math.max(0, (pickLv - 8) * 0.025) + nagaMineralBonus);
          if (pickEmasChance > 0 && this.random.chance(pickEmasChance)) {
            nextState = withItemsDelta(nextState, { emas: 1 });
            finalStory += " (Pickaxe: +1 emas)";
          }
          const pickDiamondChance = Math.min(
            0.35,
            (pickLv >= 10 ? Math.min(0.25, 0.08 + (pickLv - 10) * 0.005) : 0) + nagaMineralBonus * 0.4,
          );
          if (pickDiamondChance > 0 && this.random.chance(pickDiamondChance)) {
            nextState = withItemsDelta(nextState, { berlian: 1 });
            finalStory += " (+1 berlian!)";
          }
          if (pickEnchant?.id === "vein_seeker") {
            const chance = ENCHANT_VEIN_BONUS[pickEnchant.tier];
            if (chance > 0 && this.random.chance(chance)) {
              const getDiamond = this.random.chance(chance * 0.4);
              const dropKey = getDiamond ? "berlian" : "emas";
              nextState = withItemsDelta(nextState, { [dropKey]: 1 });
              finalStory += ` (Vein Seeker: +1 ${dropKey}!)`;
            }
            if (
              pickEnchant.tier !== "rare" &&
              this.random.chance(
                pickEnchant.tier === "divine" ? 0.1 : pickEnchant.tier === "mythic" ? 0.06 : 0.03,
              )
            ) {
              nextState = withItemsDelta(nextState, { batutempa: 1 });
              finalStory += " (Batu Tempa!)";
            }
          } else if (pickEnchant?.id === "midas_touch") {
            const dropChance = ENCHANT_MIDAS_TOUCH_DROP_CHANCE[pickEnchant.tier];
            if (this.random.chance(dropChance)) {
              const getDiamond =
                (pickEnchant.tier === "mythic" || pickEnchant.tier === "divine") &&
                this.random.chance(0.3);
              const dropKey = getDiamond ? "berlian" : "emas";
              nextState = withItemsDelta(nextState, { [dropKey]: 1 });
              finalStory += ` (Midas Touch: +1 ${dropKey}!)`;
            }
          } else if (pickEnchant?.id === "sturdy") {
            const dblChance =
              pickEnchant.tier === "divine"
                ? 0.45
                : pickEnchant.tier === "mythic"
                  ? 0.35
                  : pickEnchant.tier === "epic"
                    ? 0.22
                    : 0.12;
            if (this.random.chance(dblChance)) {
              nextState = withItemsDelta(nextState, { besi: 2, batu: 3 });
              finalStory += " (Unbreaking: +2 besi, +3 batu!)";
            }
          }
          const pickWear = computeGearDurabilityWear(
            pickLv,
            3,
            featured,
            this.random.chance(0.35),
          );
          nextState = withToolsDurabilityDelta(nextState, { pickaxe: pickWear });
        }
        if (featured?.id === "kucing" && featured.stage > 0) {
          if (this.random.chance(PET_KUCING_CRATE_BONUS[featured.stage] * 0.6 * petHungerScale)) {
            nextState = withCrateDelta(nextState, "common", 1);
            finalStory += " (Kucing: +1 Common Crate!)";
          }
        }
        if (isFlashWeatherActive(groupJid, "demam_emas", nowMs)) {
          const extraDiamond = this.random.chance(0.45) ? 1 : 0;
          nextState = withItemsDelta(nextState, {
            emas: 2,
            ...(extraDiamond > 0 ? { berlian: extraDiamond } : {}),
          });
          finalStory += ` (Demam Emas: +2 emas${extraDiamond > 0 ? " +1 berlian" : ""}!)`;
        }
      } else if (jobType === "mancing" && rodActive) {
        const rodLv = state.tools.fishingrod.level;
        const rodEnchant = state.tools.fishingrod.enchant;
        const baseRodFish = 1 + Math.floor(rodLv / 10);
        nextState = withItemsDelta(nextState, { ikan: baseRodFish });
        if (rodLv >= 15 && this.random.chance(Math.min(0.45, 0.15 + (rodLv - 15) * 0.02))) {
          nextState = withItemsDelta(nextState, { makananpet: 1 });
          finalStory += " (Pancingan: +1 pakan pet!)";
        }
        if (rodEnchant?.id === "abundant_harvest") {
          const extraFish = ENCHANT_ABUNDANT_EXTRA[rodEnchant.tier];
          nextState = withItemsDelta(nextState, { ikan: extraFish });
          finalStory += ` (Abundant Harvest: +${String(extraFish)} ikan!)`;
        } else if (rodEnchant?.id === "alchemist_tide") {
          const tideChance = ENCHANT_ALCHEMIST_TIDE_DROP_CHANCE[rodEnchant.tier];
          if (this.random.chance(tideChance)) {
            const alchDrop =
              rodEnchant.tier === "divine" && this.random.chance(0.3)
                ? "elixir"
                : this.random.chance(0.55)
                  ? "ramuanpet"
                  : "kapsulpet";
            nextState = withItemsDelta(nextState, { [alchDrop]: 1 });
            finalStory += ` (Alchemist Tide: +1 ${alchDrop}!)`;
          }
        } else if (rodEnchant?.id === "treasure_catch") {
          const chance = ENCHANT_TREASURE_BONUS[rodEnchant.tier];
          if (chance > 0 && this.random.chance(chance)) {
            nextState = withCrateDelta(nextState, "common", 1);
            finalStory += " (Treasure Catch: +1 Common Crate!)";
          }
          if (
            rodEnchant.tier !== "rare" &&
            this.random.chance(
              rodEnchant.tier === "divine" ? 0.2 : rodEnchant.tier === "mythic" ? 0.14 : 0.07,
            )
          ) {
            const alchDrop = this.random.chance(0.55) ? "ramuanpet" : "kapsulpet";
            nextState = withItemsDelta(nextState, { [alchDrop]: 1 });
            finalStory += ` (Treasure Catch: +1 ${alchDrop}!)`;
          }
        }
        const rodWear = computeGearDurabilityWear(rodLv, 3, featured, this.random.chance(0.35));
        nextState = withToolsDurabilityDelta(nextState, { fishingrod: rodWear });
      } else if (jobType === "berburu") {
        const swordActive = state.tools.sword.durability > 0 && state.tools.sword.level > 0;
        const meatQty = this.random.intBetween(1, 2) + (isRare || (swordActive && state.tools.sword.level >= 10) ? 1 : 0);
        nextState = withItemsDelta(nextState, { daging: meatQty });
        finalStory += ` (Hasil Buruan: +${String(meatQty)} daging)`;
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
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
          note: jobType,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyGained, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        jobType,
        title: def.title,
        story: finalStory,
        isRare,
        moneyGained,
        xpGained,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
