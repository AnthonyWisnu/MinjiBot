import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MAX_DAILY_SHOP_CRATE_BUY } from "../infinite/infinite.constants";
import {
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withDailyShopCrateBuy,
} from "../rpgState";
import {
  POINT_SHOP_CRATE_PRICES,
} from "./arena.constants";
import type { PointShopCrateKey, BuyXpResult, BuyCratePointResult } from "./arena.types";
import { PetArena } from "./petArena";

export abstract class PointShop extends PetArena {
  // ======================== 5. TOKO POIN & SEDEKAH ========================

  buyXpWithPoints(
    _groupJid: string,
    _userJid: string,
    _pointsToSpend: number,
  ): Promise<BuyXpResult> {
    return Promise.reject(new AppUserError("Pembelian XP dengan poin sudah tidak tersedia."));
  }

  async buyCrateWithPoints(
    groupJid: string,
    userJid: string,
    crate: PointShopCrateKey,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<BuyCratePointResult> {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_DAILY_SHOP_CRATE_BUY) {
      throw new AppUserError(
        `Jumlah beli peti sekaligus harus antara 1 sampai ${String(MAX_DAILY_SHOP_CRATE_BUY)}.`,
      );
    }

    const normUser = normalizeUserJid(userJid);
    const unitPrice = POINT_SHOP_CRATE_PRICES[crate];
    const totalCost = unitPrice * quantity;
    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      if (profile.pointsBalance < totalCost) {
        throw new AppUserError(
          `Poinmu tidak cukup! Harga ${String(quantity)}x ${crate.toUpperCase()} Crate = ${totalCost.toLocaleString("id-ID")} Poin, saldomu: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      const boughtToday =
        state.dailyShopCrateBuy.dateKey === todayKey ? state.dailyShopCrateBuy.count : 0;
      const remainingQuota = Math.max(0, MAX_DAILY_SHOP_CRATE_BUY - boughtToday);
      if (quantity > remainingQuota) {
        throw new AppUserError(
          remainingQuota <= 0
            ? `Kuota beli peti harian (.shop + .tokopoin) sudah habis (${String(MAX_DAILY_SHOP_CRATE_BUY)}/${String(MAX_DAILY_SHOP_CRATE_BUY)}/hari WIB).`
            : `Kuota beli peti harian (.shop + .tokopoin) tersisa ${String(remainingQuota)} peti lagi hari ini.`,
        );
      }

      const nextState = withDailyShopCrateBuy(
        withCrateDelta(state, crate, quantity),
        todayKey,
        boughtToday + quantity,
      );
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, pointsBalance: { gte: totalCost } },
        data: {
          pointsBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo poin tidak mencukupi saat membeli peti.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          correlationId,
          note: `tokopoin_belikotak_${crate}x${String(quantity)}`,
        },
        tx,
      );

      return {
        crate,
        quantity,
        pointsSpent: totalCost,
        currentPoints: updated.pointsBalance,
        ownedCrates: nextState.crates[crate],
      };
    });
  }
}
