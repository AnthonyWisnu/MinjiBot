import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { computeMarketFee, EXCHANGE_BUY_FEE_BPS } from "../dynamicMarket.engine";
import { appendStockBatch } from "../market/stockFifo.helper";
import { stockOrderSlippage } from "../market/stockMarket.service";
import { parseRpgState, serializeRpgState, withUpdatedCryptoHolding } from "../rpgState";
import { MAX_CRYPTO_UNITS_PER_TX, MAX_CRYPTO_UNITS_PER_COIN, MAX_CRYPTO_PORTFOLIO_VALUE, CRYPTO_COINS } from "./crypto.constants";
import {
  asCryptoHolding,
  assertCryptoOrderAvailable,
  updateCryptoBuyOrder,
} from "./cryptoTrade.policy";
import type { CryptoTradeResult } from "./crypto.types";
import { CryptoMarketView } from "./cryptoMarketView";

export abstract class CryptoBuy extends CryptoMarketView {
  async buyCrypto(
    groupJid: string,
    userJid: string,
    rawSymbol: string,
    units: number,
    now: Date = new Date(),
  ): Promise<CryptoTradeResult> {
    if (!Number.isInteger(units) || units <= 0 || units > MAX_CRYPTO_UNITS_PER_TX) {
      throw new AppUserError(
        `Jumlah unit beli harus bilangan bulat antara 1 sampai ${MAX_CRYPTO_UNITS_PER_TX.toLocaleString("id-ID")} unit per transaksi.`,
      );
    }

    const marketQuotes = this.getMarketSnapshot(now);
    const symbol = rawSymbol.trim().toUpperCase();
    const quote = marketQuotes.find((q) => q.symbol === symbol);
    if (!quote) {
      const list = CRYPTO_COINS.map((c) => c.symbol).join(", ");
      throw new AppUserError(`Koin "${rawSymbol}" tidak ditemukan. Koin tersedia: ${list}.`);
    }

    const quotedCost = quote.price * BigInt(units);
    const grossCost =
      quotedCost + stockOrderSlippage(quotedCost, units, quote.shocked === "crash" ? "buy_crash" : null);
    const feeAmount = computeMarketFee(grossCost, EXCHANGE_BUY_FEE_BPS);
    const totalCost = grossCost + feeAmount;
    if (totalCost <= 0n || totalCost > MAX_SAFE_MONEY_BIGINT) {
      throw new AppUserError("Nominal pembelian terlalu besar.");
    }

    const priceMap = new Map(marketQuotes.map((q) => [q.symbol, q.price]));
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Uang dompet tidak cukup! Nilai ${String(units)} ${quote.symbol} = ${formatRupiah(grossCost)} + biaya bursa ${formatRupiah(feeAmount)} (total ${formatRupiah(totalCost)}), dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      assertCryptoOrderAvailable(state, nowMs);
      let currentCryptoValue = 0n;
      for (const [coinSym, qty] of Object.entries(state.crypto)) {
        if (qty > 0) {
          currentCryptoValue += (priceMap.get(coinSym) ?? 0n) * BigInt(qty);
        }
      }
      if (currentCryptoValue + grossCost > MAX_CRYPTO_PORTFOLIO_VALUE) {
        throw new AppUserError(
          `Total posisi kripto dibatasi maksimal ${formatRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)} anti-monopoli (portofolio kriptomu saat ini: ${formatRupiah(currentCryptoValue)}).`,
        );
      }

      const prevQty = state.crypto[quote.symbol] ?? 0;
      const prevMeta = state.cryptoMeta[quote.symbol];
      const newHolding = prevQty + units;
      if (newHolding > MAX_CRYPTO_UNITS_PER_COIN) {
        throw new AppUserError(`Maksimal kepemilikan ${quote.symbol} adalah ${MAX_CRYPTO_UNITS_PER_COIN.toLocaleString("id-ID")} unit.`);
      }
      const previous = prevQty > 0 ? asCryptoHolding(prevQty, prevMeta, quote.price) : undefined;
      const holding = appendStockBatch(previous, units, totalCost / BigInt(units), nowMs, profile.createdAt.getTime());
      const updatedState = withUpdatedCryptoHolding(state, quote.symbol, newHolding, {
        boughtAt: holding.boughtAt ?? nowMs, avgPrice: holding.avgPrice, batches: holding.batches,
      });
      const nextState = updateCryptoBuyOrder(updatedState, nowMs, quote.symbol, units);

      const updateRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (updateRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat membeli kripto.");
      }

      await creditTreasuryInTx(tx, groupJid, feeAmount);

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.CRYPTO_BUY,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy ${String(units)} ${quote.symbol} @ ${quote.price.toString()} (fee ${feeAmount.toString()})`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: 0n, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        action: "buy",
        symbol: quote.symbol,
        coinName: quote.name,
        units,
        unitPrice: quote.price,
        grossMoney: grossCost,
        feeAmount,
        totalMoney: totalCost,
        newHolding,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
