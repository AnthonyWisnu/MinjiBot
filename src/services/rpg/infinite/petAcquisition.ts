import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import {
  applyPetExpGain,
  getPetDisplayName,
  PET_EGG_MAP,
  PET_LABELS,
  PET_SHOP_MAP,
  type PetEggTier,
} from "../rpgCatalog";
import {
  MAX_PET_LEVEL,
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  type PetType,
} from "../rpgState";
import type { PetAdoptResult, PetEggHatchResult } from "./petAndInventory.types";
import { InventoryService } from "./inventory";

export abstract class PetAcquisition extends InventoryService {
  async adoptPet(groupJid: string, userJid: string, pet: PetType): Promise<PetAdoptResult> {
    const spec = PET_SHOP_MAP.get(pet);
    if (!spec) {
      throw new AppUserError(
        `Pet *${PET_LABELS[pet]}* tidak dijual langsung di Pet Shop! Dapatkan lewat *.telurpet mitos*, *.open*, atau *.fight${pet}*.`,
      );
    }

    const xpGained = applyGroupXpEvent(groupJid, 50);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const playerLevel = resolveEffectiveLevel(profile);

      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Syarat adopsi *${spec.label}* minimal Level ${String(spec.minLevel)} (levelmu saat ini Lv.${String(playerLevel)}).`,
        );
      }
      if (state.pets[pet].level > 0) {
        throw new AppUserError(
          `Kamu sudah memiliki pet *${PET_LABELS[pet]}* (Lv.${String(state.pets[pet].level)})! Naikkan levelnya lewat *.feed ${pet}*, *.ramuan ${pet}*, atau *.telurpet*.`,
        );
      }
      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Biaya adopsi *${spec.label}* sebesar ${formatRupiah(spec.price)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withPetState(state, pet, { level: 1, exp: 0, hunger: 100 });
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses adopsi pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `petshop_adopt_${pet}`,
        },
        tx,
      );

      return {
        pet,
        petLabel: PET_LABELS[pet],
        pricePaid: spec.price,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async hatchPetEgg(
    groupJid: string,
    userJid: string,
    tier: PetEggTier,
  ): Promise<PetEggHatchResult> {
    const spec = PET_EGG_MAP.get(tier);
    if (!spec) {
      throw new AppUserError("Tier telur tersedia: biasa, langka, mitos.");
    }

    const totalWeight = spec.pool.reduce((sum, entry) => sum + entry.weight, 0);
    const roll = this.random.intBetween(1, Math.max(1, totalWeight));
    let cursor = 0;
    let hatchedPet: PetType = spec.pool[0]?.pet ?? "kucing";
    for (const entry of spec.pool) {
      cursor += entry.weight;
      if (roll <= cursor) {
        hatchedPet = entry.pet;
        break;
      }
    }

    const xpGained = applyGroupXpEvent(groupJid, spec.xp);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const playerLevel = resolveEffectiveLevel(profile);

      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Syarat menetas *${spec.label}* minimal Level ${String(spec.minLevel)} (levelmu saat ini Lv.${String(playerLevel)}).`,
        );
      }
      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Harga *${spec.label}* adalah ${formatRupiah(spec.price)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const cur = state.pets[hatchedPet];
      const oldLevel = cur.level;
      let newLevel = oldLevel;
      let outcome: PetEggHatchResult["outcome"] = "unlocked";
      const bonusItems: Record<string, number> = {};
      let nextState = state;

      let newExp = cur.exp;
      if (oldLevel <= 0) {
        newLevel = 1;
        newExp = 0;
        outcome = "unlocked";
        nextState = withPetState(state, hatchedPet, { level: 1, exp: 0, hunger: 100 });
      } else if (oldLevel < 10) {
        newLevel = oldLevel + 1;
        outcome = "leveled_up";
        nextState = withPetState(state, hatchedPet, {
          level: newLevel,
          exp: cur.exp,
          hunger: 100,
        });
      } else if (oldLevel < MAX_PET_LEVEL) {
        const expAward = applyPetExpGain(oldLevel, cur.exp, 2_500, MAX_PET_LEVEL);
        newLevel = expAward.level;
        newExp = expAward.exp;
        outcome = "leveled_up";
        nextState = withPetState(state, hatchedPet, {
          level: newLevel,
          exp: newExp,
          hunger: 100,
        });
      } else {
        outcome = "max_compensated";
        bonusItems.ramuanpet = 3;
        bonusItems.makananpet = 5;
        nextState = withItemsDelta(state, bonusItems);
      }

      const xpReservation = reserveCappedDailyXp(
        nextState,
        toWibDateKey(new Date()),
        "paidSinkXp",
        xpGained,
      );
      const effectiveXp = xpReservation.xpGranted;
      nextState = xpReservation.nextState;

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          experience: { increment: effectiveXp },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup membeli telur pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `telurpet_${tier}_${hatchedPet}`,
        },
        tx,
      );

      return {
        tier,
        eggLabel: spec.label,
        pricePaid: spec.price,
        pet: hatchedPet,
        petLabel: getPetDisplayName(hatchedPet, nextState.pets[hatchedPet].stage),
        outcome,
        oldLevel,
        newLevel,
        bonusItems,
        xpGained: effectiveXp,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
