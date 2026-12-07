import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { STOCK_DIVIDEND_COOLDOWN_MS } from "../cooldownCatalog";
import { computeMarketFee } from "../dynamicMarket.engine";
import {
  computeMemberNetWorthBreakdown,
  createNetWorthMarketSnapshot,
  resolveDepositoBreakdown,
} from "../netWorth";
import { STOCK_DIVIDEND_MIN_HOLD_MS, STOCK_DIVIDEND_RATE_BPS } from "../rpgExpansionCatalog";
import { applyDailyAutoWealthTaxInTx, creditTreasuryInTx } from "../autoWealthTax";
import { computeMicroUnitsValueIdr, getCryptoHoldingMicroUnits } from "../cryptoMarket.service";
import { dividendEligibleLots, normalizeStockBatches } from "../market/stockFifo.helper";
import {
  parseRpgState,
  serializeRpgState,
  withStockDividendAt,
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
    const quotes = this.getStockMarket(now);
    const quoteMap = new Map(quotes.map((q) => [q.ticker, q]));
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const heldEntries = Object.entries(state.stocks).filter(([, h]) => h.lots > 0);
      if (heldEntries.length === 0) {
        throw new AppUserError(
          "Kamu belum punya saham. Beli saham dulu lewat .belisaham <kode> <lot>!",
        );
      }

      const lastClaimedAt = Math.max(
        state.lastStockDividendAt,
        state.cooldowns.stock_dividend ?? 0,
      );
      if (lastClaimedAt > 0 && nowMs - lastClaimedAt < STOCK_DIVIDEND_COOLDOWN_MS) {
        const remaining = STOCK_DIVIDEND_COOLDOWN_MS - (nowMs - lastClaimedAt);
        throw new AppUserError(
          `Dividen saham hanya bisa diklaim setiap 7 hari. Tunggu *${formatRemainingDuration(remaining)}* lagi.`,
        );
      }

      const eligibleTickers: ClaimStockDividendResult["eligibleTickers"] = [];
      const ineligibleTickers: string[] = [];
      let eligibleMarketValue = 0n;
      let totalDividend = 0n;
      let minRemainingHoldMs = Infinity;

      for (const [ticker, holding] of heldEntries) {
        const quote = quoteMap.get(ticker);
        if (!quote) continue;
        const eligibleLots = dividendEligibleLots(holding, nowMs, profile.createdAt.getTime());
        if (eligibleLots <= 0) {
          ineligibleTickers.push(ticker);
          const first = normalizeStockBatches(holding, profile.createdAt.getTime())[0];
          const rem =
            STOCK_DIVIDEND_MIN_HOLD_MS - Math.max(0, nowMs - (first?.boughtAtMs ?? nowMs));
          if (rem < minRemainingHoldMs) minRemainingHoldMs = rem;
          continue;
        }
        const marketValue = quote.lotPrice * BigInt(eligibleLots);
        const dividend = computeMarketFee(marketValue, STOCK_DIVIDEND_RATE_BPS);
        eligibleMarketValue += marketValue;
        totalDividend += dividend;
        eligibleTickers.push({ ticker, lots: eligibleLots, marketValue, dividend });
      }

      if (eligibleTickers.length === 0) {
        const waitLabel = Number.isFinite(minRemainingHoldMs)
          ? formatRemainingDuration(minRemainingHoldMs)
          : "7 hari";
        throw new AppUserError(
          `Belum ada saham yang ditahan selama 7 hari untuk dividen. Tunggu *${waitLabel}* lagi.`,
        );
      }

      let nextState = withStockDividendAt(state, nowMs);
      nextState = withUpdatedCooldown(nextState, "stock_dividend", nowMs);

      const dividendTax = computeMarketFee(totalDividend, 1_000);
      await creditTreasuryInTx(tx, groupJid, dividendTax);
      const settled = applyDebtCollectorSeizure(nextState, totalDividend - dividendTax, nowMs);
      const credit = clampMoneyCredit(profile.moneyBalance, settled.netIncome);
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: credit },
          rpgState: serializeRpgState(settled.nextState),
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
          note: `stock_dividend:${eligibleTickers.map((t) => t.ticker).join(",")}`,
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
        state: settled.nextState,
        todayKey: toWibDateKey(now),
        correlationId,
        txRepo: this.txRepo,
        now,
      });

      return {
        eligibleTickers,
        ineligibleTickers,
        eligibleMarketValue,
        dividendMoney: credit,
        dividendTax,
        autoWealthTaxPaid: wealthTax.taxPaid,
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
    const quotes = this.getStockMarket(now);
    const quoteMap = new Map(quotes.map((q) => [q.ticker, q]));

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
      stocks.push({
        ticker,
        name: q.name,
        lots: holding.lots,
        avgPrice,
        currentPrice: q.lotPrice,
        marketValue,
        pnl,
        pnlPercent,
      });
    }

    const liveCryptoQuotes = await this.cryptoMarket.getLiveMarketSnapshot(now, false);
    const cryptoQuotes = new Map(liveCryptoQuotes.map((c) => [c.symbol, c]));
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

    const dep = resolveDepositoBreakdown(state, now.getTime());
    const propTotals = computeHourlyPropertyIncome(state.properties);
    const uniqueCards = Object.keys(state.cards).length;
    const totalCardCopies = Object.values(state.cards).reduce((acc, q) => acc + q, 0);

    const marketSnap = createNetWorthMarketSnapshot(now);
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
      uniqueCards,
      totalCardCopies,
      netWorth: nw.netWorth,
    };
  }
}
