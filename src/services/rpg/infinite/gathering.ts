import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, scaleMoneyByLevel } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { INFINITE_RPG_COOLDOWNS_MS } from "../cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  computeToolGatheringMoneyBonusPct,
  COOK_RECIPES,
  ENCHANT_ABUNDANT_EXTRA,
  ENCHANT_ABUNDANT_MONEY_PCT,
  ENCHANT_ALCHEMIST_TIDE_DROP_CHANCE,
  ENCHANT_ALCHEMIST_TIDE_MONEY_PCT,
  ENCHANT_MIDAS_TOUCH_DROP_CHANCE,
  ENCHANT_MIDAS_TOUCH_MONEY_PCT,
  ENCHANT_TREASURE_BONUS,
  ENCHANT_VEIN_BONUS,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  PET_NAGA_MINERAL_BONUS,
} from "../rpgCatalog";
import {
  getFeaturedPet,
  getPetHungerScale,
  getRemainingCooldownMs,
  getRemainingJailMs,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withItemsDelta,
  withToolsDurabilityDelta,
  withUpdatedCooldown,
  type CrateType,
  type ToolType,
} from "../rpgState";
import type { GatherResult } from "./adventureAndShop.types";
import { Adventure } from "./adventure";

export abstract class Gathering extends Adventure {
  async runGathering(
    groupJid: string,
    userJid: string,
    action: "nebang" | "berkebon",
    now: Date = new Date(),
  ): Promise<GatherResult> {
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[action] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa .${action} sebelum bebas atau ketik *.bebaspenjara*.`,
        );
      }
      const cdRem = getRemainingCooldownMs(state, action, cooldownMs, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(cdRem)}* lagi sebelum .${action} kembali.`,
        );
      }

      const toolKey: ToolType = action === "nebang" ? "pickaxe" : "fishingrod";
      const toolState = state.tools[toolKey];
      const toolLevel = toolState.durability > 0 ? toolState.level : 0;
      const toolEnchant = toolLevel > 0 ? toolState.enchant : null;

      const featured = getFeaturedPet(state);
      const petHungerScale = getPetHungerScale(featured);
      const kyubiGatherMoneyPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? Math.round(PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage] * petHungerScale)
          : 0;
      const toolEnchantBonusMoneyPct =
        action === "nebang" && toolEnchant?.id === "midas_touch"
          ? ENCHANT_MIDAS_TOUCH_MONEY_PCT[toolEnchant.tier]
          : action === "berkebon" && toolEnchant?.id === "abundant_harvest"
            ? ENCHANT_ABUNDANT_MONEY_PCT[toolEnchant.tier]
            : action === "berkebon" && toolEnchant?.id === "alchemist_tide"
              ? ENCHANT_ALCHEMIST_TIDE_MONEY_PCT[toolEnchant.tier]
              : 0;

      const toolBonusPercent = computeToolGatheringMoneyBonusPct(toolLevel);
      const baseMoney = BigInt(this.random.intBetween(25_000, 75_000));
      const boosted =
        (baseMoney * BigInt(100 + toolBonusPercent + kyubiGatherMoneyPct + toolEnchantBonusMoneyPct)) / 100n;
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        applyPrestigeMoneyBoost(
          scaleMoneyByLevel(boosted, resolveEffectiveLevel(profile)),
          state.prestige,
        ),
      );
      const xpGained = capXpBoost(65 + toolLevel * 5, applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(
          applyGroupXpEvent(groupJid, 65 + toolLevel * 5, nowMs),
          state,
        ),
        state.prestige,
      ), state.legacyStars);

      const itemsGained: Record<string, number> = {};
      const enchantNotes: string[] = [];
      let crateDropped: CrateType | null = null;
      if (kyubiGatherMoneyPct > 0) {
        enchantNotes.push(`Kyubi (+${String(kyubiGatherMoneyPct)}% Cuan)`);
      }

      if (action === "nebang") {
        itemsGained.kayu = this.random.intBetween(3, 6) + Math.floor(toolLevel / 2);
        itemsGained.batu = this.random.intBetween(1, 3) + (toolLevel >= 15 ? 1 : 0);
        if (this.random.chance(Math.min(0.85, 0.35 + toolLevel * 0.025))) {
          itemsGained.besi = this.random.intBetween(1, 2 + (toolLevel >= 20 ? 1 : 0));
        }

        const nagaMineralBonus =
          featured?.id === "naga" && featured.stage > 0
            ? PET_NAGA_MINERAL_BONUS[featured.stage] * 0.025 * petHungerScale
            : 0;
        const veinBonus =
          toolEnchant?.id === "vein_seeker" ? ENCHANT_VEIN_BONUS[toolEnchant.tier] : 0;
        const emasChance = Math.min(
          0.85,
          Math.max(0, (toolLevel - 10) * 0.03) + veinBonus + nagaMineralBonus,
        );
        if (emasChance > 0 && this.random.chance(emasChance)) {
          itemsGained.emas = this.random.intBetween(1, toolLevel >= 22 ? 2 : 1);
          if (veinBonus > 0) enchantNotes.push("Vein Seeker (Emas)");
        }
        const berlianChance = Math.min(
          0.45,
          (toolLevel >= 15 ? 0.05 + (toolLevel - 15) * 0.012 : 0) +
            veinBonus * 0.45 +
            nagaMineralBonus * 0.4,
        );
        if (berlianChance > 0 && this.random.chance(berlianChance)) {
          itemsGained.berlian = 1;
          if (veinBonus > 0) enchantNotes.push("Vein Seeker (Berlian)");
        }
        if (
          toolEnchant?.id === "vein_seeker" &&
          toolEnchant.tier !== "rare" &&
          this.random.chance(
            toolEnchant.tier === "divine" ? 0.1 : toolEnchant.tier === "mythic" ? 0.06 : 0.03,
          )
        ) {
          itemsGained.batutempa = 1;
          enchantNotes.push("Vein Seeker (Batu Tempa)");
        } else if (toolEnchant?.id === "midas_touch") {
          if (this.random.chance(ENCHANT_MIDAS_TOUCH_DROP_CHANCE[toolEnchant.tier])) {
            const getDiamond =
              (toolEnchant.tier === "mythic" || toolEnchant.tier === "divine") &&
              this.random.chance(0.3);
            const bonusKey = getDiamond ? "berlian" : "emas";
            itemsGained[bonusKey] = (itemsGained[bonusKey] ?? 0) + 1;
            enchantNotes.push(`Midas Touch (+1 ${bonusKey})`);
          }
        }
        if (toolEnchant?.id === "sturdy") {
          const doubleRollChance =
            toolEnchant.tier === "divine"
              ? 0.45
              : toolEnchant.tier === "mythic"
                ? 0.35
                : toolEnchant.tier === "epic"
                  ? 0.22
                  : 0.12;
          if (this.random.chance(doubleRollChance)) {
            itemsGained.kayu *= 2;
            itemsGained.batu *= 2;
            if (itemsGained.besi) itemsGained.besi *= 2;
            enchantNotes.push("Unbreaking (2x Mineral)");
          }
        }

        if (isFlashWeatherActive(groupJid, "demam_emas", nowMs)) {
          itemsGained.kayu *= 2;
          itemsGained.batu *= 2;
          if (itemsGained.besi) itemsGained.besi *= 2;
          itemsGained.emas = (itemsGained.emas ?? 0) + 1;
          enchantNotes.push("Cuaca Demam Emas (2x Material +1 Emas)");
        }
      } else {
        const abundantExtra =
          toolEnchant?.id === "abundant_harvest" ? ENCHANT_ABUNDANT_EXTRA[toolEnchant.tier] : 0;
        const treasureBonus =
          toolEnchant?.id === "treasure_catch" ? ENCHANT_TREASURE_BONUS[toolEnchant.tier] : 0;

        itemsGained.apel = this.random.intBetween(2, 5) + abundantExtra;
        itemsGained.mangga = this.random.intBetween(1, 4) + (abundantExtra >= 2 ? 1 : 0);
        itemsGained.pisang = this.random.intBetween(2, 4);
        itemsGained.anggur =
          this.random.intBetween(1, 3) + (toolLevel >= 15 ? 1 : 0) + (abundantExtra >= 3 ? 1 : 0);
        if (abundantExtra > 0) {
          enchantNotes.push(
            `Abundant Harvest (+${String(toolEnchantBonusMoneyPct)}% Cuan, +${String(abundantExtra)})`,
          );
        } else if (toolEnchant?.id === "alchemist_tide") {
          if (this.random.chance(ENCHANT_ALCHEMIST_TIDE_DROP_CHANCE[toolEnchant.tier])) {
            const dropId =
              toolEnchant.tier === "divine" && this.random.chance(0.3)
                ? "elixir"
                : this.random.chance(0.55)
                  ? "ramuanpet"
                  : "kapsulpet";
            itemsGained[dropId] = (itemsGained[dropId] ?? 0) + 1;
            enchantNotes.push(`Alchemist Tide (+1 ${dropId})`);
          }
        }

        if (this.random.chance(Math.min(0.9, 0.4 + toolLevel * 0.02 + treasureBonus))) {
          itemsGained.ikan =
            this.random.intBetween(1, 3 + (toolLevel >= 20 ? 1 : 0)) +
            Math.floor(abundantExtra / 2);
        }
        const supplyChance = Math.min(
          0.45,
          (toolLevel >= 20 ? 0.12 + (toolLevel - 20) * 0.012 : 0) + treasureBonus,
        );
        if (supplyChance > 0 && this.random.chance(supplyChance)) {
          itemsGained.makananpet = 1 + (toolLevel >= 25 ? 1 : 0);
          if (treasureBonus > 0) enchantNotes.push("Treasure Catch (+Pakan)");
        }
        if (treasureBonus > 0 && this.random.chance(treasureBonus * 0.5)) {
          crateDropped = "common";
          enchantNotes.push("Treasure Catch (Common Crate)");
        }
        if (
          toolEnchant?.id === "treasure_catch" &&
          toolEnchant.tier !== "rare" &&
          this.random.chance(
            toolEnchant.tier === "divine" ? 0.2 : toolEnchant.tier === "mythic" ? 0.14 : 0.07,
          )
        ) {
          const alchItem = this.random.chance(0.55) ? "ramuanpet" : "kapsulpet";
          itemsGained[alchItem] = (itemsGained[alchItem] ?? 0) + 1;
          enchantNotes.push(`Treasure Catch (+1 ${alchItem})`);
        }
      }

      const wearDelta = computeGearDurabilityWear(
        toolLevel,
        4,
        featured,
        this.random.chance(0.35),
      );
      let nextState = withToolsDurabilityDelta(
        withItemsDelta(withUpdatedCooldown(state, action, nowMs), itemsGained),
        { [toolKey]: wearDelta },
      );
      if (crateDropped) {
        nextState = withCrateDelta(nextState, crateDropped, 1);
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
          note: action,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyGained, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        action,
        moneyGained,
        xpGained,
        itemsGained,
        toolBonusPercent,
        toolLabel: toolKey === "pickaxe" ? "Pickaxe" : "Pancingan",
        toolLevel,
        currentMoney: settledProfile.moneyBalance,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }

  listCookRecipes() {
    return COOK_RECIPES;
  }
}
