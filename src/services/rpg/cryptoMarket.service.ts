import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { clampMoneyCredit, formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../utils/currency";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../member/memberEconomy.service";
import { creditTreasuryInTx } from "./autoWealthTax";
import {
  calculateMarketSellSettlement,
  computeMarketFee,
  computeWeightedBuyTimestamp,
  EXCHANGE_BUY_FEE_BPS,
  EXCHANGE_SELL_TAX_BPS,
  getDynamicMarketSnapshot,
  type DynamicMarketConfig,
  type SellTaxTier,
} from "./dynamicMarket.engine";
import {
  getRemainingCooldownMs,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
  withUpdatedCryptoHolding,
} from "./rpgState";

const CRYPTO_MIN_REFRESH_MS = 12 * 60 * 1000;
const CRYPTO_MAX_REFRESH_MS = 20 * 60 * 1000;
export const MAX_CRYPTO_UNITS_PER_TX = 1_000;
export const MAX_CRYPTO_PORTFOLIO_VALUE = 100_000_000_000n; // Maks Rp 100 Miliar posisi kripto
const CRYPTO_SELL_XP_COOLDOWN_MS = 10 * 60 * 1000;
const CRYPTO_XP_MIN_GROSS = 5_000_000n;

export interface CryptoCoinSpec {
  symbol: string;
  name: string;
  basePrice: bigint;
  volatility: number;
  seedOffset: number;
}

export const CRYPTO_COINS: readonly CryptoCoinSpec[] = [
  { symbol: "BTC", name: "Bitcoin", basePrice: 120_000_000n, volatility: 0.25, seedOffset: 101 },
  { symbol: "ETH", name: "Ethereum", basePrice: 45_000_000n, volatility: 0.28, seedOffset: 211 },
  { symbol: "SOL", name: "Solana", basePrice: 15_000_000n, volatility: 0.35, seedOffset: 307 },
  { symbol: "DOGE", name: "Dogecoin", basePrice: 1_500_000n, volatility: 0.45, seedOffset: 409 },
  { symbol: "MINJI", name: "MinjiCoin", basePrice: 8_000_000n, volatility: 0.48, seedOffset: 503 },
] as const;

export interface CryptoQuote {
  symbol: string;
  name: string;
  price: bigint;
  previousPrice: bigint;
  changePercent: number;
  shocked?: "pump" | "crash" | null;
}

export interface CryptoMarketOverview {
  quotes: CryptoQuote[];
  nextRefreshMs: number;
  buyFeePercent: number;
  sellTaxPercent: number;
}

export interface CryptoTradeResult {
  action: "buy" | "sell";
  symbol: string;
  coinName: string;
  units: number;
  unitPrice: bigint;
  grossMoney: bigint;
  feeAmount: bigint;
  exchangeFee?: bigint;
  capitalGainTax?: bigint;
  sellTaxBps?: number;
  sellTaxTier?: SellTaxTier;
  realizedPnl?: bigint | null;
  totalMoney: bigint;
  newHolding: number;
  currentMoney: bigint;
}

export interface CryptoPortfolioItem {
  symbol: string;
  name: string;
  units: number;
  unitPrice: bigint;
  marketValue: bigint;
  changePercent: number;
}

export interface CryptoPortfolioSummary {
  items: CryptoPortfolioItem[];
  totalValue: bigint;
  moneyBalance: bigint;
}

interface CryptoProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

interface CryptoTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

interface CryptoTx {
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<{ treasuryBalance: bigint } | null>;
    update(args: {
      where: { groupJid: string };
      data: { treasuryBalance: bigint };
    }): Promise<unknown>;
  };
  groupMemberProfile: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
  };
}

interface CryptoDb {
  $transaction<T>(fn: (tx: CryptoTx) => Promise<T>): Promise<T>;
}

const CRYPTO_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "crypto",
  minRefreshMs: CRYPTO_MIN_REFRESH_MS,
  maxRefreshMs: CRYPTO_MAX_REFRESH_MS,
  shockChance: 0.12,
  meanPullFactor: 0.04,
  assets: CRYPTO_COINS.map((c) => ({
    id: c.symbol,
    volatility: c.volatility,
    minMultiplier: 0.35,
    maxMultiplier: 2.25,
    targetMeanMultiplier: 1,
  })),
};

function computeCoinPriceFromMultiplier(spec: CryptoCoinSpec, multiplier: number): bigint {
  const safeMult = Math.max(0.35, multiplier);
  const basisPoints = BigInt(Math.round(safeMult * 10_000));
  const rawPrice = (spec.basePrice * basisPoints) / 10_000n;
  // Bulatkan ke kelipatan Rp 10.000 agar harga kripto rapi
  const rounded = ((rawPrice + 5_000n) / 10_000n) * 10_000n;
  return rounded < 100_000n ? 100_000n : rounded;
}

export function getCryptoMarketOverviewAt(now: Date = new Date()): CryptoMarketOverview {
  const snapshot = getDynamicMarketSnapshot(CRYPTO_MARKET_CONFIG, now.getTime());
  const quotes: CryptoQuote[] = CRYPTO_COINS.map((spec) => {
    const asset = snapshot.assets[spec.symbol];
    const price = computeCoinPriceFromMultiplier(spec, asset?.multiplier ?? 1);
    const previousPrice = computeCoinPriceFromMultiplier(
      spec,
      asset?.previousMultiplier ?? 1,
    );
    const changePercent =
      previousPrice > 0n
        ? Number(((price - previousPrice) * 1000n) / previousPrice) / 10
        : 0;
    return {
      symbol: spec.symbol,
      name: spec.name,
      price,
      previousPrice,
      changePercent,
      shocked: asset?.shocked ?? null,
    };
  });
  return {
    quotes,
    nextRefreshMs: snapshot.nextRefreshMs,
    buyFeePercent: EXCHANGE_BUY_FEE_BPS / 100,
    sellTaxPercent: EXCHANGE_SELL_TAX_BPS / 100,
  };
}

export function computeCryptoPriceMapAt(now: Date = new Date()): Map<string, bigint> {
  const overview = getCryptoMarketOverviewAt(now);
  const prices = new Map<string, bigint>();
  for (const quote of overview.quotes) {
    prices.set(quote.symbol, quote.price);
  }
  return prices;
}

export class CryptoMarketService {
  constructor(
    private readonly profileRepo: CryptoProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: CryptoTxStore = new GroupMemberTransactionRepository(),
    private readonly db: CryptoDb = prisma,
  ) {}

  getMarketOverview(now: Date = new Date()): CryptoMarketOverview {
    return getCryptoMarketOverviewAt(now);
  }

  getMarketSnapshot(now: Date = new Date()): CryptoQuote[] {
    return getCryptoMarketOverviewAt(now).quotes;
  }

  getQuote(rawSymbol: string, now: Date = new Date()): CryptoQuote {
    const symbol = rawSymbol.trim().toUpperCase();
    const found = this.getMarketSnapshot(now).find((q) => q.symbol === symbol);
    if (!found) {
      const list = CRYPTO_COINS.map((c) => c.symbol).join(", ");
      throw new AppUserError(`Koin "${rawSymbol}" tidak ditemukan. Koin tersedia: ${list}.`);
    }
    return found;
  }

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

    const grossCost = quote.price * BigInt(units);
    const feeAmount = computeMarketFee(grossCost, EXCHANGE_BUY_FEE_BPS);
    const totalCost = grossCost + feeAmount;
    if (totalCost <= 0n || totalCost > MAX_SAFE_MONEY_BIGINT) {
      throw new AppUserError("Nominal pembelian terlalu besar.");
    }

    const priceMap = new Map(marketQuotes.map((q) => [q.symbol, q.price]));
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Uang dompet tidak cukup! Nilai ${String(units)} ${quote.symbol} = ${formatRupiah(grossCost)} + biaya bursa ${formatRupiah(feeAmount)} (total ${formatRupiah(totalCost)}), dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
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
      const prevAvg =
        prevMeta?.avgPrice && /^\d+$/.test(prevMeta.avgPrice)
          ? BigInt(prevMeta.avgPrice)
          : prevQty > 0
            ? quote.price
            : 0n;
      const nextAvg = (prevAvg * BigInt(prevQty) + totalCost) / BigInt(newHolding);
      const nextBoughtAt = computeWeightedBuyTimestamp(prevQty, prevMeta?.boughtAt, units, nowMs);
      const nextState = withUpdatedCryptoHolding(state, quote.symbol, newHolding, {
        boughtAt: nextBoughtAt,
        avgPrice: nextAvg.toString(),
      });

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
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async sellCrypto(
    groupJid: string,
    userJid: string,
    rawSymbol: string,
    unitsOrAll: number | "all",
    now: Date = new Date(),
  ): Promise<CryptoTradeResult> {
    if (
      unitsOrAll !== "all" &&
      (!Number.isInteger(unitsOrAll) || unitsOrAll <= 0 || unitsOrAll > MAX_SAFE_ECONOMY_INT)
    ) {
      throw new AppUserError("Jumlah unit jual harus bilangan bulat positif atau 'all'.");
    }

    const quote = this.getQuote(rawSymbol, now);
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const currentHolding = state.crypto[quote.symbol] ?? 0;
      const prevMeta = state.cryptoMeta[quote.symbol];

      const unitsToSell = unitsOrAll === "all" ? currentHolding : unitsOrAll;
      if (currentHolding <= 0 || unitsToSell <= 0 || unitsToSell > currentHolding) {
        throw new AppUserError(
          `Kamu hanya punya ${String(currentHolding)} unit ${quote.symbol} di portofolio.`,
        );
      }

      const grossProceeds = quote.price * BigInt(unitsToSell);
      const avgUnitCost =
        prevMeta?.avgPrice && /^\d+$/.test(prevMeta.avgPrice) ? BigInt(prevMeta.avgPrice) : 0n;
      const settlement = calculateMarketSellSettlement({
        grossProceeds,
        avgUnitCost,
        quantity: unitsToSell,
        boughtAtMs: prevMeta?.boughtAt,
        nowMs,
      });
      const feeAmount = settlement.totalFee;
      const netProceeds = settlement.netProceeds;
      const proceeds = clampMoneyCredit(profile.moneyBalance, netProceeds);
      const newHolding = currentHolding - unitsToSell;
      const xpEligible =
        grossProceeds >= CRYPTO_XP_MIN_GROSS &&
        getRemainingCooldownMs(state, "crypto_xp", CRYPTO_SELL_XP_COOLDOWN_MS, nowMs) === 0;
      let nextState = withUpdatedCryptoHolding(
        state,
        quote.symbol,
        newHolding,
        newHolding > 0 ? prevMeta ?? null : null,
      );
      if (xpEligible) {
        nextState = withUpdatedCooldown(nextState, "crypto_xp", nowMs);
      }

      const realizedProfitGain =
        settlement.realizedPnl !== null && settlement.realizedPnl > 0n ? settlement.realizedPnl : 0n;

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          ...(realizedProfitGain > 0n
            ? { totalMoneyEarned: { increment: realizedProfitGain } }
            : {}),
          ...(xpEligible ? { experience: { increment: 20 } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      await creditTreasuryInTx(tx, groupJid, feeAmount);

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.CRYPTO_SELL,
          amount: proceeds,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `sell ${String(unitsToSell)} ${quote.symbol} @ ${quote.price.toString()} (tax ${feeAmount.toString()})`,
        },
        tx,
      );

      return {
        action: "sell",
        symbol: quote.symbol,
        coinName: quote.name,
        units: unitsToSell,
        unitPrice: quote.price,
        grossMoney: grossProceeds,
        feeAmount,
        exchangeFee: settlement.exchangeFee,
        capitalGainTax: settlement.capitalGainTax,
        sellTaxBps: settlement.sellTaxBps,
        sellTaxTier: settlement.tierLabel,
        realizedPnl: settlement.realizedPnl,
        totalMoney: proceeds,
        newHolding,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async getPortfolio(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<CryptoPortfolioSummary> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const quotes = this.getMarketSnapshot(now);
    const items: CryptoPortfolioItem[] = [];
    let totalValue = 0n;

    for (const quote of quotes) {
      const units = state.crypto[quote.symbol] ?? 0;
      if (units > 0) {
        const marketValue = BigInt(units) * quote.price;
        totalValue += marketValue;
        items.push({
          symbol: quote.symbol,
          name: quote.name,
          units,
          unitPrice: quote.price,
          marketValue,
          changePercent: quote.changePercent,
        });
      }
    }

    return {
      items,
      totalValue,
      moneyBalance: profile.moneyBalance,
    };
  }
}

export const cryptoMarketService = new CryptoMarketService();
