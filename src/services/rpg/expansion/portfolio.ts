import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { computeMarketFee } from "../dynamicMarket.engine";
import {
  computeMemberNetWorthBreakdown,
  createNetWorthMarketSnapshot,
  resolveDepositoBreakdown,
} from "../netWorth";
import {
  STOCK_DIVIDEND_CLAIM_COOLDOWN_MS,
  STOCK_DIVIDEND_MAX_DAYS,
  STOCK_DIVIDEND_RATE_BPS,
  STOCK_MAP,
} from "../rpgExpansionCatalog";
import {
  applyDailyAutoWealthTaxInTx,
  creditTreasuryInTx,
  settlePendingWealthTaxFromInflowInTx,
} from "../autoWealthTax";
import { computeMicroUnitsValueIdr, getCryptoHoldingMicroUnits } from "../cryptoMarket.service";
import { accrueStockBatchDividends } from "../market/stockFifo.helper";
import {
  getRemainingCooldownMs,
  parseRpgState,
  serializeRpgState,
  withStockDividendAt,
  withStockHolding,
  withUpdatedCooldown,
} from "../rpgState";
import type {
  ClaimStockDividendResult,
  PortfolioStockEntry,
  FullPortfolioOverview,
} from "./expansion.types";
import { computeHourlyPropertyIncome } from "./propertyIncome";
import { StockTrade } from "./stockTrade";

export abstract class Portfolio extends StockTrade {
  async claimStockDividend(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<ClaimStockDividendResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mengklaim dividen saham");
      const heldEntries = Object.entries(state.stocks).filter(([, h]) => h.lots > 0);
      if (heldEntries.length === 0) {
        throw new AppUserError(
          "Kamu belum punya saham. Beli saham dulu lewat *.belisaham <kode> <lot>*.",
        );
      }

      const antiSpamRem = getRemainingCooldownMs(
        state,
        "stock_dividend",
        STOCK_DIVIDEND_CLAIM_COOLDOWN_MS,
        nowMs,
      );
      if (antiSpamRem > 0) {
        throw new AppUserError(
          `Klaim dividen saham berikutnya tersedia dalam *${formatRemainingDuration(antiSpamRem)}*.`,
        );
      }

      const fallbackDividendAt = Math.max(
        state.lastStockDividendAt,
        state.cooldowns.stock_dividend ?? 0,
      );
      const eligibleTickers: ClaimStockDividendResult["eligibleTickers"] = [];
      const ineligibleTickers: string[] = [];
      let eligibleMarketValue = 0n;
      let totalDividend = 0n;
      let maxDaysClaimed = 0;
      let minRemainingHoldMs = Infinity;
      let nextState = state;

      for (const [ticker, holding] of heldEntries) {
        const spec = STOCK_MAP.get(ticker);
        if (!spec) continue;
        const accrual = accrueStockBatchDividends({
          holding,
          baseLotPrice: spec.baseLotPrice,
          rateBps: STOCK_DIVIDEND_RATE_BPS,
          nowMs,
          fallbackBoughtAtMs: profile.createdAt.getTime(),
          fallbackDividendAtMs: fallbackDividendAt,
          maxDays: STOCK_DIVIDEND_MAX_DAYS,
        });
        if (accrual.eligibleLots <= 0 || accrual.grossDividend <= 0n) {
          ineligibleTickers.push(ticker);
          if (accrual.minWaitMs < minRemainingHoldMs) {
            minRemainingHoldMs = accrual.minWaitMs;
          }
          continue;
        }
        nextState = withStockHolding(nextState, ticker, accrual.updatedHolding);
        eligibleMarketValue += accrual.eligibleBaseValue;
        totalDividend += accrual.grossDividend;
        if (accrual.maxDaysAccrued > maxDaysClaimed) {
          maxDaysClaimed = accrual.maxDaysAccrued;
        }
        eligibleTickers.push({
          ticker,
          lots: accrual.eligibleLots,
          days: accrual.maxDaysAccrued,
          marketValue: accrual.eligibleBaseValue,
          dividend: accrual.grossDividend,
        });
      }

      if (eligibleTickers.length === 0) {
        const waitLabel = Number.isFinite(minRemainingHoldMs)
          ? formatRemainingDuration(minRemainingHoldMs)
          : "24 jam";
        throw new AppUserError(
          `Belum ada lot saham yang mencapai 24 jam untuk menabung dividen. Lot terdekat siap dalam *${waitLabel}* lagi.`,
        );
      }

      nextState = withStockDividendAt(nextState, nowMs);
      nextState = withUpdatedCooldown(nextState, "stock_dividend", nowMs);

      const dividendTax = computeMarketFee(totalDividend, 1_000);
      await creditTreasuryInTx(tx, groupJid, dividendTax);
      const afterTax = totalDividend > dividendTax ? totalDividend - dividendTax : 0n;
      const seized = applyDebtCollectorSeizure(nextState, afterTax, nowMs);
      const pendingSettle = await settlePendingWealthTaxFromInflowInTx({
        tx,
        profileId: profile.id,
        groupJid,
        userJid,
        grossInflow: seized.netIncome,
        walletBefore: profile.moneyBalance,
        state: seized.nextState,
        correlationId,
        txRepo: this.txRepo,
      });
      nextState = pendingSettle.nextState;

      const credit = clampMoneyCredit(profile.moneyBalance, pendingSettle.netInflow);
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: credit },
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
          amount: credit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `stock_dividend:${eligibleTickers.map((t) => `${t.ticker}x${String(t.days)}d`).join(",")}`,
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
        eligibleTickers,
        ineligibleTickers,
        eligibleMarketValue,
        grossDividend: totalDividend,
        dividendMoney: credit,
        dividendTax,
        maxDaysClaimed,
        autoWealthTaxPaid: wealthTax.taxPaid + pendingSettle.settledTax,
        currentMoney: wealthTax.walletAfter,
      };
    });
  }

  async getFullPortfolio(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<FullPortfolioOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const quotes = this.getStockMarket(now);
    const quoteMap = new Map(quotes.map((q) => [q.ticker, q]));
    const fallbackDividendAt = Math.max(
      state.lastStockDividendAt,
      state.cooldowns.stock_dividend ?? 0,
    );

    const stocks: PortfolioStockEntry[] = [];
    let totalStocksValue = 0n;
    for (const [ticker, holding] of Object.entries(state.stocks)) {
      const q = quoteMap.get(ticker);
      if (!q || holding.lots <= 0) continue;
      const avgPrice = BigInt(holding.avgPrice);
      const marketValue = q.lotPrice * BigInt(holding.lots);
      const costBasis = avgPrice * BigInt(holding.lots);
      const pnl = marketValue - costBasis;
      const pnlPercent = costBasis > 0n ? Number((pnl * 1000n) / costBasis) / 10 : 0;
      totalStocksValue += marketValue;

      const spec = STOCK_MAP.get(ticker);
      const pendingAccrual = spec
        ? accrueStockBatchDividends({
            holding,
            baseLotPrice: spec.baseLotPrice,
            rateBps: STOCK_DIVIDEND_RATE_BPS,
            nowMs,
            fallbackBoughtAtMs: profile.createdAt.getTime(),
            fallbackDividendAtMs: fallbackDividendAt,
            maxDays: STOCK_DIVIDEND_MAX_DAYS,
          })
        : null;

      stocks.push({
        ticker,
        name: q.name,
        lots: holding.lots,
        avgPrice,
        currentPrice: q.lotPrice,
        marketValue,
        pnl,
        pnlPercent,
        ...(pendingAccrual && pendingAccrual.grossDividend > 0n
          ? {
              pendingDividendGross: pendingAccrual.grossDividend,
              pendingDividendDays: pendingAccrual.maxDaysAccrued,
            }
          : {}),
      });
    }

    const liveCryptoQuotes = await this.cryptoMarket.getLiveMarketSnapshot(now, false);
    const cryptoQuotes = new Map(liveCryptoQuotes.map((c) => [c.symbol, c]));
    const liveCryptoMicroPrices = new Map(liveCryptoQuotes.map((c) => [c.symbol, c.priceMicroIdr]));
    const liveCryptoPrices = new Map(liveCryptoQuotes.map((c) => [c.symbol, c.price]));
    let totalCryptoValue = 0n;
    const heldCryptoSymbols = new Set([
      ...Object.keys(state.crypto),
      ...Object.keys(state.cryptoMeta),
    ]);
    for (const symbol of heldCryptoSymbols) {
      const cq = cryptoQuotes.get(symbol);
      const heldMicro = getCryptoHoldingMicroUnits(
        state.crypto[symbol] ?? 0,
        state.cryptoMeta[symbol],
      );
      if (cq && heldMicro > 0n) {
        totalCryptoValue += computeMicroUnitsValueIdr(heldMicro, cq.priceMicroIdr);
      }
    }

    const dep = resolveDepositoBreakdown(state, nowMs);
    const propTotals = computeHourlyPropertyIncome(state.properties);
    const uniqueCards = Object.keys(state.cards).length;
    const totalCardCopies = Object.values(state.cards).reduce((acc, q) => acc + q, 0);

    const baseSnap = createNetWorthMarketSnapshot(now);
    const marketSnap = {
      ...baseSnap,
      cryptoPrices: liveCryptoPrices,
      cryptoMicroPrices: liveCryptoMicroPrices,
    };
    const nw = computeMemberNetWorthBreakdown(profile, now, marketSnap);

    return {
      moneyBalance: profile.moneyBalance,
      bankBalance: profile.bankBalance,
      depositoValue: dep.totalWithdrawValue,
      stocks,
      totalStocksValue,
      totalCryptoValue,
      totalPropertyValue: nw.propertyValue,
      totalPropertyOwned: propTotals.totalOwned,
      startupValuation: nw.startupValuation,
      inventoryValue: nw.inventoryValue,
      loanDebt: nw.loanDebt,
      pendingWealthTax: nw.pendingWealthTax,
      grossAssets: nw.grossAssets,
      uniqueCards,
      totalCardCopies,
      netWorth: nw.netWorth,
    };
  }
}
