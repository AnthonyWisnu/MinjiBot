import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import {
  applyPetExpGain,
  getPetDisplayName,
  PET_EXPEDITION_ZONE_MAP,
  PET_GRIFFIN_EXP_SUPPLY_BONUS,
  PET_KUCING_CRATE_BONUS,
  PET_KYUBI_EXP_MONEY_PCT,
  PET_NAGA_MINERAL_BONUS,
  PET_PHONIX_EXP_XP_PCT,
  PET_TIER_WEIGHT,
} from "../rpgCatalog";
import {
  clampPetStage,
  MAX_PET_LEVEL,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withItemsDelta,
  withPetExpedition,
  withPetState,
  type CrateType,
} from "../rpgState";
import type { PetExpeditionClaimResult } from "./petAndInventory.types";
import { PetExpeditionStart } from "./petExpeditionStart";

export abstract class PetExpedition extends PetExpeditionStart {
  async claimPetExpedition(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetExpeditionClaimResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mengklaim hasil ekspedisi pet");

      if (!state.petExpedition) {
        throw new AppUserError(
          "Tidak ada pet yang sedang menjalankan ekspedisi. Kirim pet dulu dengan *.ekspedisipet <pet>*!",
        );
      }

      const exp = state.petExpedition;
      const petState = state.pets[exp.pet];
      const petStage = clampPetStage(petState.stage);
      const petLabel = getPetDisplayName(exp.pet, petStage);
      const remainingMs = Math.max(0, exp.endsAt - nowMs);
      if (remainingMs > 0) {
        throw new AppUserError(
          `Pet *${petLabel}* masih menjelajah! Kembali dalam *${formatRemainingDuration(remainingMs)}*.`,
        );
      }

      const tier = PET_TIER_WEIGHT[exp.pet];
      const petOldLevel = Math.max(1, petState.level);
      const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);

      // Loot skala tier, level, & perk evolusi pet
      const griffinSupplyBonus = exp.pet === "griffin" ? PET_GRIFFIN_EXP_SUPPLY_BONUS[petStage] : 0;
      const nagaMineralBonus = exp.pet === "naga" ? PET_NAGA_MINERAL_BONUS[petStage] : 0;

      const itemsFound: Record<string, number> = {
        makananpet:
          this.random.intBetween(1, 2 + (tier >= 4 ? 1 : 0)) + (griffinSupplyBonus >= 2 ? 1 : 0),
        kayu: this.random.intBetween(2, 4 + tier),
        batu: this.random.intBetween(2, 4 + tier),
        besi: this.random.intBetween(1, 2 + Math.floor(tier / 2)) + nagaMineralBonus,
      };
      if (this.random.chance(Math.min(0.85, 0.25 + tier * 0.08 + petStage * 0.05))) {
        itemsFound.emas =
          this.random.intBetween(1, 1 + Math.floor(tier / 3)) + Math.floor(nagaMineralBonus / 2);
      }
      if (
        (tier >= 4 || nagaMineralBonus >= 2) &&
        this.random.chance(Math.min(0.75, 0.25 + Math.max(0, tier - 4) * 0.1 + petStage * 0.06))
      ) {
        itemsFound.berlian = 1 + (nagaMineralBonus >= 5 ? 2 : nagaMineralBonus >= 3 ? 1 : 0);
      }
      const ramuanChance = Math.min(
        0.75,
        0.12 + tier * 0.04 + petOldLevel * 0.008 + griffinSupplyBonus * 0.08,
      );
      if (this.random.chance(ramuanChance)) {
        itemsFound.ramuanpet = 1 + (griffinSupplyBonus >= 4 ? 2 : griffinSupplyBonus >= 2 ? 1 : 0);
      }

      // Stage 3-5 Alkemis Drops: ekspedisi tingkat lanjut membawa bahan tempa & kapsul
      if (
        petStage >= 3 &&
        this.random.chance(petStage >= 5 ? 0.48 : petStage === 4 ? 0.35 : 0.22)
      ) {
        const dropKey = this.random.chance(0.55) ? "kapsulpet" : "elixir";
        itemsFound[dropKey] = (itemsFound[dropKey] ?? 0) + 1;
      }
      if (petStage >= 4 && this.random.chance(petStage >= 5 ? 0.28 : 0.14)) {
        itemsFound.batutempa = (itemsFound.batutempa ?? 0) + 1;
      }
      if (petStage >= 5 && this.random.chance(0.15)) {
        itemsFound.jampasir = (itemsFound.jampasir ?? 0) + 1;
      }

      let crateFound: CrateType | null = null;
      const kucingCrateBonus = exp.pet === "kucing" ? PET_KUCING_CRATE_BONUS[petStage] : 0;
      const crateRollChance = Math.min(
        0.85,
        0.14 + tier * 0.04 + petOldLevel * 0.008 + petStage * 0.03 + kucingCrateBonus,
      );
      if (this.random.chance(crateRollChance)) {
        if (
          (tier >= 5 || petStage >= 3) &&
          this.random.chance(Math.min(0.55, 0.22 + petStage * 0.05))
        ) {
          crateFound = "mythic";
        } else if ((tier >= 3 || petStage >= 2) && this.random.chance(0.45)) {
          crateFound = "uncommon";
        } else {
          crateFound = "common";
        }
      }

      const basePocket = BigInt(this.random.intBetween(40_000, 90_000));
      const kyubiMoneyBonusPct = exp.pet === "kyubi" ? PET_KYUBI_EXP_MONEY_PCT[petStage] : 0;
      const berkahPetActive = isFlashWeatherActive(groupJid, "berkah_pet", nowMs);
      const petWeatherMultPct = berkahPetActive ? 30 : 0;
      const petFactorPct = BigInt(
        100 + tier * 15 + petOldLevel * 3 + petStage * 12 + kyubiMoneyBonusPct + petWeatherMultPct,
      );
      const scaledMoney = (basePocket * petFactorPct) / 100n;
      const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledMoney);

      const phonixXpBoostPct = exp.pet === "phonix" ? PET_PHONIX_EXP_XP_PCT[petStage] : 0;
      const basePlayerXp = 75 + tier * 15 + petStage * 20;
      const petBoostedXp = Math.round((basePlayerXp * (100 + phonixXpBoostPct)) / 100);
      const xpGained = capXpBoost(basePlayerXp, applyGroupXpEvent(groupJid, petBoostedXp, nowMs), state.legacyStars);

      const rawPetExp =
        ((65 + tier * 12 + petOldLevel * 6 + petStage * 30) * (100 + phonixXpBoostPct)) / 100;
      const petExpGained = Math.round(rawPetExp * (berkahPetActive ? 1.3 : 1));
      const leveled = applyPetExpGain(petOldLevel, petState.exp, petExpGained, MAX_PET_LEVEL);
      const nextPetLevel = leveled.level;
      const nextPetExp = leveled.exp;

      let nextState = withPetExpedition(state, null);
      nextState = withPetState(nextState, exp.pet, {
        level: nextPetLevel,
        exp: nextPetExp,
        hunger: petState.hunger,
        stage: petStage,
      });
      nextState = withItemsDelta(nextState, itemsFound);
      if (crateFound) {
        nextState = withCrateDelta(nextState, crateFound, 1);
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
          note: `pet_expedition_${exp.pet}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: moneyGained,
        correlationId: correlationId,
        txRepo: this.txRepo,
        now: new Date(nowMs),
      });
      return {
        pet: exp.pet,
        petLabel,
        zoneName: zone?.name ?? "Zona Petualangan",
        moneyGained,
        xpGained,
        itemsFound,
        crateFound,
        petExpGained,
        petOldLevel,
        petNewLevel: nextPetLevel,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
