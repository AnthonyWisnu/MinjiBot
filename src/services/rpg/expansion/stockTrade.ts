import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import {
  computeMarketFee,
  EXCHANGE_BUY_FEE_BPS,
  splitMarketFee,
} from "../dynamicMarket.engine";
import {
  appendStockBatch,
  computeSoldBatchesMaturedDividends,
  consumeAllSettledStockBatches,
  consumeSettledStockBatches,
  settleConsumedStockBatches,
} from "../market/stockFifo.helper";
import { assertStockOrderAvailable, stockOrderSlippage, updateStockOrder } from "../market/stockMarket.service";
import {
  getStockMarketOverviewAt,
  getStockQuotesAt,
  MAX_STOCK_BUY_LOTS_PER_TX,
  MAX_STOCK_LOTS_PER_TICKER,
  MAX_STOCK_PORTFOLIO_VALUE,
  resolveStockMarketSession,
  STOCK_DIVIDEND_MAX_DAYS,
  STOCK_DIVIDEND_RATE_BPS,
  STOCK_MAP,
  type StockMarketOverview,
  type StockQuote,
} from "../rpgExpansionCatalog";
import { creditTreasuryInTx } from "../autoWealthTax";
import { parseRpgState, serializeRpgState, withStockHolding } from "../rpgState";
import type { StockTradeResult } from "./expansion.types";
import { Deposito } from "./deposito";

export abstract class StockTrade extends Deposito {
  private ensureStockMarketOpen(now: Date): void {
    const session = resolveStockMarketSession(now);
    if (!session.isOpen) {
      throw new AppUserError(
        `Bursa Saham sedang *TUTUP*! Jam perdagangan: *${session.openTimeLabel}*.\nBuka kembali dalam *${formatRemainingDuration(session.nextTransitionMs)}*.\n_Pasar Kripto (.crypto) tetap aktif 24 jam._`,
      );
    }
  }

  getStockMarketOverview(now: Date = new Date()): StockMarketOverview {
    return getStockMarketOverviewAt(now);
  }

  getStockMarket(now: Date = new Date()): StockQuote[] {
    return getStockQuotesAt(now);
  }

  async buyStock(
    groupJid: string,
    userJid: string,
    rawTicker: string,
    lots: number,
    now: Date = new Date(),
  ): Promise<StockTradeResult> {
    if (!Number.isInteger(lots) || lots <= 0 || lots > MAX_STOCK_BUY_LOTS_PER_TX) {
      throw new AppUserError(
        `Jumlah lot beli harus bilangan bulat antara 1 sampai ${MAX_STOCK_BUY_LOTS_PER_TX.toLocaleString("id-ID")} lot per transaksi.`,
      );
    }

    this.ensureStockMarketOpen(now);

    const ticker = rawTicker.trim().toUpperCase();
    const stockQuotes = this.getStockMarket(now);
    const quote = stockQuotes.find((q) => q.ticker === ticker);
    if (!quote) {
      const list = Array.from(STOCK_MAP.keys()).join(", ");
      throw new AppUserError(`Emiten "${rawTicker}" tidak terdaftar di bursa. Pilihan: ${list}.`);
    }

    const quotedCost = quote.lotPrice * BigInt(lots);
    const grossCost = quotedCost + stockOrderSlippage(quotedCost, lots, quote.shocked === "crash" ? "buy_crash" : null);
    const feeAmount = computeMarketFee(grossCost, EXCHANGE_BUY_FEE_BPS);
    const { brokerFee, treasuryTax } = splitMarketFee(feeAmount);
    const totalCost = grossCost + feeAmount;
    if (totalCost <= 0n || totalCost > MAX_SAFE_MONEY_BIGINT) {
      throw new AppUserError("Nominal pembelian saham terlalu besar.");
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Dompet tidak cukup! Nilai ${String(lots)} lot ${quote.ticker} = ${formatRupiah(grossCost)} + biaya bursa ${formatRupiah(feeAmount)} (total ${formatRupiah(totalCost)}), dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "bertransaksi saham");
      assertStockOrderAvailable(state, nowMs);
      const prev = state.stocks[quote.ticker];
      const prevLots = prev?.lots ?? 0;
      const nextLots = prevLots + lots;
      if (nextLots > MAX_STOCK_LOTS_PER_TICKER) {
        throw new AppUserError(
          `Kepemilikan maksimal *${quote.ticker}* dibatasi ${MAX_STOCK_LOTS_PER_TICKER.toLocaleString("id-ID")} lot per emiten anti-monopoli (saat ini punya: ${prevLots.toLocaleString("id-ID")} lot).`,
        );
      }

      let currentStockValue = 0n;
      for (const sq of stockQuotes) {
        const held = state.stocks[sq.ticker];
        if (held && held.lots > 0) {
          currentStockValue += sq.lotPrice * BigInt(held.lots);
        }
      }
      if (currentStockValue + grossCost > MAX_STOCK_PORTFOLIO_VALUE) {
        throw new AppUserError(
          `Total posisi portofolio saham dibatasi maksimal ${formatRupiah(MAX_STOCK_PORTFOLIO_VALUE)} anti-monopoli (portofoliomu saat ini: ${formatRupiah(currentStockValue)}).`,
        );
      }

      const newHolding = appendStockBatch(prev, lots, totalCost / BigInt(lots), nowMs, profile.createdAt.getTime());
      const nextAvg = BigInt(newHolding.avgPrice);
      const nextState = updateStockOrder(withStockHolding(state, quote.ticker, newHolding), nowMs, quote.ticker, lots);

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat membeli saham.");
      }

      if (treasuryTax > 0n) {
        await creditTreasuryInTx(tx, groupJid, treasuryTax);
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.EXCHANGE_DEBIT,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy_stock:${quote.ticker}x${String(lots)}:fee_${feeAmount.toString()}:tax_${treasuryTax.toString()}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: 0n, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        action: "buy",
        quote,
        lots,
        grossMoney: grossCost,
        feeAmount,
        brokerFee,
        treasuryTax,
        totalMoney: totalCost,
        remainingLots: nextLots,
        avgPrice: nextAvg,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }

  async sellStock(
    groupJid: string,
    userJid: string,
    rawTicker: string,
    lotsOrAll: number | "all",
    now: Date = new Date(),
  ): Promise<StockTradeResult> {
    if (
      lotsOrAll !== "all" &&
      (!Number.isInteger(lotsOrAll) || lotsOrAll <= 0 || lotsOrAll > MAX_SAFE_ECONOMY_INT)
    ) {
      throw new AppUserError("Jumlah lot jual harus bilangan bulat positif atau 'all'.");
    }

    this.ensureStockMarketOpen(now);

    const ticker = rawTicker.trim().toUpperCase();
    const quote = this.getStockMarket(now).find((q) => q.ticker === ticker);
    if (!quote) {
      const list = Array.from(STOCK_MAP.keys()).join(", ");
      throw new AppUserError(`Emiten "${rawTicker}" tidak terdaftar di bursa. Pilihan: ${list}.`);
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "bertransaksi saham");
      assertStockOrderAvailable(state, nowMs);
      const prev = state.stocks[quote.ticker];
      if (!prev || prev.lots <= 0) {
        throw new AppUserError(`Kamu tidak memiliki saham ${quote.ticker}.`);
      }

      const consumed =
        lotsOrAll === "all"
          ? consumeAllSettledStockBatches(prev, nowMs, profile.createdAt.getTime())
          : (() => {
              if (lotsOrAll > prev.lots) {
                throw new AppUserError(
                  `Saham ${quote.ticker} milikmu hanya ${String(prev.lots)} lot.`,
                );
              }
              return {
                soldLots: lotsOrAll,
                ...consumeSettledStockBatches(prev, lotsOrAll, nowMs, profile.createdAt.getTime()),
              };
            })();
      const sellLots = consumed.soldLots;
      const avgPrice = consumed.costBasis / BigInt(sellLots);
      const quotedProceeds = quote.lotPrice * BigInt(sellLots);
      const grossProceeds =
        quotedProceeds - stockOrderSlippage(quotedProceeds, sellLots, quote.shocked === "pump" ? "sell_pump" : null);
      const settlement = settleConsumedStockBatches({
        soldBatches: consumed.soldBatches,
        soldLots: sellLots,
        grossProceeds,
        nowMs,
      });
      const stockSpec = STOCK_MAP.get(quote.ticker);
      const lastDividendAnchor = Math.max(
        state.lastStockDividendAt,
        state.cooldowns.stock_dividend ?? 0,
      );
      const autoDiv = stockSpec
        ? computeSoldBatchesMaturedDividends({
            soldBatches: consumed.soldBatches,
            baseLotPrice: stockSpec.baseLotPrice,
            rateBps: STOCK_DIVIDEND_RATE_BPS,
            nowMs,
            fallbackDividendAtMs: lastDividendAnchor,
            maxDays: STOCK_DIVIDEND_MAX_DAYS,
          })
        : { maturedLots: 0, maxDays: 0, grossDividend: 0n };
      const autoDividendTax = computeMarketFee(autoDiv.grossDividend, 1_000);
      const autoDividendNet =
        autoDiv.grossDividend > autoDividendTax ? autoDiv.grossDividend - autoDividendTax : 0n;

      const feeAmount = settlement.totalFee;
      const netProceeds = settlement.netProceeds;
      const realizedPnl = settlement.realizedPnl ?? 0n;
      const totalCredit = netProceeds + autoDividendNet;
      const credit = clampMoneyCredit(profile.moneyBalance, totalCredit);
      const remainingLots = prev.lots - sellLots;

      const nextState = updateStockOrder(withStockHolding(state, quote.ticker, consumed.remaining), nowMs);
      const taxableGain = (realizedPnl > 0n ? realizedPnl : 0n) + autoDividendNet;

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          ...(taxableGain > 0n ? { totalMoneyEarned: { increment: taxableGain } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      const totalTreasuryCredit = settlement.treasuryTax + autoDividendTax;
      if (totalTreasuryCredit > 0n) {
        await creditTreasuryInTx(tx, groupJid, totalTreasuryCredit);
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.EXCHANGE_CREDIT,
          amount: credit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `sell_stock:${quote.ticker}x${String(sellLots)}:fee_${feeAmount.toString()}:tax_${settlement.treasuryTax.toString()}${autoDividendNet > 0n ? `:autodiv_${autoDividendNet.toString()}` : ""}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: taxableGain, correlationId, txRepo: this.txRepo, now,
      });

      return {
        action: "sell",
        quote,
        lots: sellLots,
        grossMoney: grossProceeds,
        feeAmount,
        brokerFee: settlement.brokerFee,
        treasuryTax: settlement.treasuryTax,
        exchangeFee: settlement.exchangeFee,
        capitalGainTax: settlement.capitalGainTax,
        sellTaxBps: settlement.sellTaxBps,
        sellTaxTier: settlement.tierLabel,
        autoDividendGross: autoDiv.grossDividend,
        autoDividendTax,
        autoDividendNet,
        autoDividendDays: autoDiv.maxDays,
        totalMoney: netProceeds,
        remainingLots,
        avgPrice,
        realizedPnl,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
