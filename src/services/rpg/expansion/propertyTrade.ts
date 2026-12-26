import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRupiah, minBigInt, percentOfBigInt } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  MAX_PROPERTY_TRADE_QTY,
  PROPERTY_CATALOG,
  PROPERTY_MAP,
  PROPERTY_SELL_REFUND_PERCENT,
} from "../rpgExpansionCatalog";
import { applyDailyAutoWealthTaxInTx } from "../autoWealthTax";
import { parseRpgState, serializeRpgState, withPropertyDelta, withPropertyHarvestAt } from "../rpgState";
import type { PropertyTradeResult } from "./expansion.types";
import { PropertyOverviewService } from "./propertyOverview";

export abstract class PropertyTrade extends PropertyOverviewService {
  async buyProperty(
    groupJid: string,
    userJid: string,
    rawPropertyId: string,
    quantity: number | "max" = 1,
    now: Date = new Date(),
  ): Promise<PropertyTradeResult> {
    const isMax = quantity === "max";
    if (
      !isMax &&
      (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_PROPERTY_TRADE_QTY)
    ) {
      throw new AppUserError(
        `Jumlah beli properti harus bilangan bulat 1 sampai ${String(MAX_PROPERTY_TRADE_QTY)} (atau ketik max).`,
      );
    }

    const spec = PROPERTY_MAP.get(rawPropertyId.trim().toLowerCase());
    if (!spec) {
      const list = PROPERTY_CATALOG.map((p) => p.id).join(", ");
      throw new AppUserError(`Properti "${rawPropertyId}" tidak ada. Pilihan: ${list}.`);
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Membeli *${spec.name}* membutuhkan minimal *Level ${String(spec.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "bertransaksi properti");
      const currentOwned = state.properties[spec.id] ?? 0;
      const remainingSlots = Math.max(0, spec.maxOwned - currentOwned);
      if (remainingSlots <= 0 || (!isMax && quantity > remainingSlots)) {
        throw new AppUserError(
          `Batas maksimal ${spec.name} adalah ${String(spec.maxOwned)} unit (kamu sudah punya ${String(currentOwned)}).`,
        );
      }

      // Auto-panen pendapatan tertunda dengan pajak operasional 10% + potong tunggakan wealth tax (tanpa memblokir beli baru)
      const tradeHarvest = await this.settlePendingPropertyOnTradeInTx({
        tx,
        profile,
        state,
        groupJid,
        userJid,
        correlationId,
        nowMs,
        enforceHarvestLockout: false,
      });
      const autoHarvested = tradeHarvest.autoHarvested;

      const effectiveBalance = profile.moneyBalance + autoHarvested;
      const maxBatchSlots = Math.min(remainingSlots, MAX_PROPERTY_TRADE_QTY);
      const resolvedQuantity = isMax
        ? Number(minBigInt(effectiveBalance / spec.price, BigInt(maxBatchSlots)))
        : quantity;

      if (resolvedQuantity <= 0) {
        throw new AppUserError(
          `Dompet tidak cukup! Harga 1x ${spec.name} = ${formatRupiah(spec.price)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const totalCost = spec.price * BigInt(resolvedQuantity);
      if (effectiveBalance < totalCost) {
        throw new AppUserError(
          `Dompet tidak cukup! Harga ${String(resolvedQuantity)}x ${spec.name} = ${formatRupiah(totalCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      let nextState = withPropertyDelta(tradeHarvest.nextState, spec.id, resolvedQuantity);
      nextState = withPropertyHarvestAt(nextState, nowMs);

      const netDelta = autoHarvested - totalCost;
      if (netDelta < 0n) {
        const netDebit = -netDelta;
        const res = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: netDebit } },
          data: {
            moneyBalance: { decrement: netDebit },
            ...(autoHarvested > 0n ? { totalMoneyEarned: { increment: autoHarvested } } : {}),
            rpgState: serializeRpgState(nextState),
          },
        });
        if (res.count === 0) {
          throw new AppUserError("Saldo dompet tidak mencukupi saat membeli properti.");
        }
      } else {
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { increment: netDelta },
            totalMoneyEarned: { increment: autoHarvested },
            rpgState: serializeRpgState(nextState),
          },
        });
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      if (autoHarvested > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_EARN,
            amount: autoHarvested,
            balanceBefore: profile.moneyBalance,
            balanceAfter: profile.moneyBalance + autoHarvested,
            correlationId,
            note: `property_autoharvest_on_buy:${spec.id}`,
          },
          tx,
        );
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance + autoHarvested,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy_property:${spec.id}x${String(resolvedQuantity)}`,
        },
        tx,
      );

      const wealthTax = await applyDailyAutoWealthTaxInTx({
        tx,
        profileId: profile.id,
        groupJid,
        userJid,
        currentWallet: updated.moneyBalance,
        currentBank: updated.bankBalance,
        state: nextState,
        todayKey: toWibDateKey(now),
        correlationId,
        txRepo: this.txRepo,
        now,
      });

      return {
        action: "buy",
        spec,
        quantity: resolvedQuantity,
        totalMoney: totalCost,
        autoHarvested,
        ownedAfter: currentOwned + resolvedQuantity,
        currentMoney: wealthTax.walletAfter,
      };
    });
  }

  async sellProperty(
    groupJid: string,
    userJid: string,
    rawPropertyId: string,
    quantity: number | "max" = 1,
    now: Date = new Date(),
  ): Promise<PropertyTradeResult> {
    const isMax = quantity === "max";
    if (
      !isMax &&
      (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_PROPERTY_TRADE_QTY)
    ) {
      throw new AppUserError(
        `Jumlah jual properti harus bilangan bulat 1 sampai ${String(MAX_PROPERTY_TRADE_QTY)} (atau ketik max).`,
      );
    }

    const spec = PROPERTY_MAP.get(rawPropertyId.trim().toLowerCase());
    if (!spec) {
      const list = PROPERTY_CATALOG.map((p) => p.id).join(", ");
      throw new AppUserError(`Properti "${rawPropertyId}" tidak ada. Pilihan: ${list}.`);
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "bertransaksi properti");
      const currentOwned = state.properties[spec.id] ?? 0;
      const resolvedQuantity = isMax
        ? Math.min(currentOwned, MAX_PROPERTY_TRADE_QTY)
        : quantity;
      if (resolvedQuantity <= 0 || currentOwned < resolvedQuantity) {
        throw new AppUserError(
          `Kamu hanya memiliki ${String(currentOwned)} unit ${spec.name}.`,
        );
      }

      const tradeHarvest = await this.settlePendingPropertyOnTradeInTx({
        tx,
        profile,
        state,
        groupJid,
        userJid,
        correlationId,
        nowMs,
      });
      const autoHarvested = tradeHarvest.autoHarvested;

      const refundPerUnit = percentOfBigInt(spec.price, PROPERTY_SELL_REFUND_PERCENT);
      const refundTotal = refundPerUnit * BigInt(resolvedQuantity);
      const refundCredit = clampMoneyCredit(profile.moneyBalance + autoHarvested, refundTotal);
      const totalCredit = autoHarvested + refundCredit;

      let nextState = withPropertyDelta(tradeHarvest.nextState, spec.id, -resolvedQuantity);
      const remainingTotal = Object.values(nextState.properties).reduce((acc, q) => acc + q, 0);
      nextState = withPropertyHarvestAt(nextState, remainingTotal > 0 ? nowMs : 0);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: totalCredit },
          ...(autoHarvested > 0n ? { totalMoneyEarned: { increment: autoHarvested } } : {}),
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
          amount: totalCredit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `sell_property:${spec.id}x${String(resolvedQuantity)}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: autoHarvested, correlationId, txRepo: this.txRepo, now, debtAlreadySettled: true, pendingTaxAlreadySettled: true,
      });

      return {
        action: "sell",
        spec,
        quantity: resolvedQuantity,
        totalMoney: refundCredit,
        autoHarvested,
        ownedAfter: currentOwned - resolvedQuantity,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
