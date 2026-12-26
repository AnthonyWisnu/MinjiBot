import type { GroupMemberProfile } from "@prisma/client";

import { percentOfBigInt } from "../../utils/currency";
import { roleGuard } from "../../guards/roleGuard";
import { resolveEffectiveLevel } from "../member/level.service";
import { isUserJid, normalizeUserJid } from "../../utils/jid";
import {
  getStartupValuation,
  PINJOL_LATE_FEE_DAILY_PCT,
  PINJOL_LATE_FEE_MAX_PCT,
} from "./careerPrestigeCatalog";
import { SHOP_ITEM_MAP } from "./catalogs/coreShop.catalog";
import { CRYPTO_PRICE_MICRO_SCALE } from "./crypto/crypto.constants";
import { getCryptoHoldingMicroUnits } from "./crypto/cryptoFifo.helper";
import { computeCryptoMicroPriceMapAt, computeCryptoPriceMapAt } from "./crypto/cryptoQuotes";
import { computeMicroUnitsValueIdr } from "./crypto/cryptoUnits.helper";
import {
  getStockQuotesAt,
  PROPERTY_MAP,
  PROPERTY_SELL_REFUND_PERCENT,
} from "./rpgExpansionCatalog";
import {
  CRATE_TYPES,
  getPendingWealthTax,
  parseRpgState,
  type LoanState,
  type MemberRpgState,
} from "./rpgState";
import { resolveDepositoBreakdown } from "./economy/deposito.service";

export { resolveDepositoBreakdown } from "./economy/deposito.service";
export type { DepositoBreakdown } from "./economy/deposito.service";

export interface NetWorthMarketSnapshot {
  now: Date;
  stockPrices: Map<string, bigint>;
  cryptoPrices: Map<string, bigint>;
  cryptoMicroPrices?: Map<string, bigint>;
}

export interface MemberNetWorthBreakdown {
  moneyBalance: bigint;
  bankBalance: bigint;
  depositoValue: bigint;
  stocksValue: bigint;
  cryptoValue: bigint;
  propertyValue: bigint;
  startupValuation: bigint;
  inventoryValue: bigint;
  loanDebt: bigint;
  pendingWealthTax: bigint;
  grossAssets: bigint;
  netWorth: bigint;
  state: MemberRpgState;
}

export interface RankedNetWorthEntry {
  profile: GroupMemberProfile;
  breakdown: MemberNetWorthBreakdown;
  rank: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VALUABLE_INVENTORY_ITEM_IDS = ["emas", "berlian", "batutempa", "jampasir"] as const;

/**
 * Menghitung denda keterlambatan harian pinjol (+2% pokok/hari telat, cap +50% pokok).
 */
export function computeLoanLateFee(
  loan: LoanState,
  nowMs: number = Date.now(),
): { overdueDays: number; effectiveDays: number; lateFee: bigint } {
  if (loan.dueAt <= 0 || nowMs <= loan.dueAt) {
    return { overdueDays: 0, effectiveDays: 0, lateFee: 0n };
  }
  const overdueDays = Math.floor((nowMs - loan.dueAt) / MS_PER_DAY);
  if (overdueDays <= 0) {
    return { overdueDays: 0, effectiveDays: 0, lateFee: 0n };
  }
  const maxDays = Math.floor(PINJOL_LATE_FEE_MAX_PCT / PINJOL_LATE_FEE_DAILY_PCT);
  const effectiveDays = Math.min(maxDays, overdueDays);
  const settledDays = Math.max(0, loan.lateFeeDaysSettled ?? 0);
  const pendingDays = Math.max(0, effectiveDays - settledDays);
  const latePct = pendingDays * PINJOL_LATE_FEE_DAILY_PCT;
  const lateFee = latePct > 0 ? percentOfBigInt(BigInt(loan.principal), latePct) : 0n;
  return { overdueDays, effectiveDays, lateFee };
}

/**
 * Total kewajiban pinjaman (pokok + bunga + denda keterlambatan harian).
 */
export function getLoanTotalDue(state: MemberRpgState, nowMs: number = Date.now()): bigint {
  if (!state.loan) return 0n;
  const { lateFee } = computeLoanLateFee(state.loan, nowMs);
  return BigInt(state.loan.principal) + BigInt(state.loan.interest) + lateFee;
}

/**
 * Menghitung nilai likuidasi aset berharga di tas (emas, berlian, batu tempa, jam pasir, & peti).
 */
export function computeValuableInventoryValue(state: MemberRpgState): bigint {
  let total = 0n;
  for (const itemId of VALUABLE_INVENTORY_ITEM_IDS) {
    const qty = state.items[itemId] ?? 0;
    if (qty <= 0) continue;
    const spec = SHOP_ITEM_MAP.get(itemId);
    if (spec && spec.sellPrice > 0n) {
      total += spec.sellPrice * BigInt(qty);
    }
  }
  for (const crateId of CRATE_TYPES) {
    const qty = state.crates[crateId];
    if (qty <= 0) continue;
    const spec = SHOP_ITEM_MAP.get(crateId);
    if (spec && spec.sellPrice > 0n) {
      total += spec.sellPrice * BigInt(qty);
    }
  }
  return total;
}

export function createNetWorthMarketSnapshot(now: Date = new Date()): NetWorthMarketSnapshot {
  const stockPrices = new Map<string, bigint>();
  for (const quote of getStockQuotesAt(now)) {
    stockPrices.set(quote.ticker, quote.lotPrice);
  }
  return {
    now,
    stockPrices,
    cryptoPrices: computeCryptoPriceMapAt(now),
    cryptoMicroPrices: computeCryptoMicroPriceMapAt(now),
  };
}

/**
 * Menghitung Net Worth penuh seorang member dari profil & market snapshot.
 * Net Worth = Dompet + Bank + Deposito + Saham + Crypto + Properti + Startup - Utang Pinjol.
 */
export function computeMemberNetWorthBreakdown(
  profile: Pick<GroupMemberProfile, "moneyBalance" | "bankBalance" | "rpgState">,
  now: Date = new Date(),
  market: NetWorthMarketSnapshot = createNetWorthMarketSnapshot(now),
): MemberNetWorthBreakdown {
  const state = parseRpgState(profile.rpgState);
  const nowMs = market.now.getTime();
  const depBreakdown = resolveDepositoBreakdown(state, nowMs);
  const depositoValue = depBreakdown.principal + depBreakdown.accruedInterest;

  let stocksValue = 0n;
  for (const [ticker, holding] of Object.entries(state.stocks)) {
    const lotPrice = market.stockPrices.get(ticker);
    if (lotPrice && holding.lots > 0) {
      stocksValue += lotPrice * BigInt(holding.lots);
    }
  }

  let cryptoValue = 0n;
  const heldCryptoSymbols = new Set([
    ...Object.keys(state.crypto),
    ...Object.keys(state.cryptoMeta),
  ]);
  for (const symbol of heldCryptoSymbols) {
    const heldMicro = getCryptoHoldingMicroUnits(
      state.crypto[symbol] ?? 0,
      state.cryptoMeta[symbol],
    );
    if (heldMicro <= 0n) continue;
    const microPrice = market.cryptoMicroPrices?.get(symbol);
    if (microPrice !== undefined && microPrice > 0n) {
      cryptoValue += computeMicroUnitsValueIdr(heldMicro, microPrice);
      continue;
    }
    const unitPrice = market.cryptoPrices.get(symbol);
    if (unitPrice && unitPrice > 0n) {
      cryptoValue += computeMicroUnitsValueIdr(heldMicro, unitPrice * CRYPTO_PRICE_MICRO_SCALE);
    }
  }

  let propertyValue = 0n;
  for (const [propId, qty] of Object.entries(state.properties)) {
    const spec = PROPERTY_MAP.get(propId);
    if (spec && qty > 0) {
      propertyValue += percentOfBigInt(spec.price, PROPERTY_SELL_REFUND_PERCENT) * BigInt(qty);
    }
  }

  const startupValuation = state.startup
    ? getStartupValuation(state.startup.level, state.startup.employees)
    : 0n;
  const inventoryValue = computeValuableInventoryValue(state);
  const loanDebt = getLoanTotalDue(state, nowMs);
  const pendingWealthTax = getPendingWealthTax(state);

  const grossAssets =
    profile.moneyBalance +
    profile.bankBalance +
    depositoValue +
    stocksValue +
    cryptoValue +
    propertyValue +
    startupValuation +
    inventoryValue;
  const totalLiabilities = loanDebt + pendingWealthTax;
  const netWorth = grossAssets > totalLiabilities ? grossAssets - totalLiabilities : 0n;

  return {
    moneyBalance: profile.moneyBalance,
    bankBalance: profile.bankBalance,
    depositoValue,
    stocksValue,
    cryptoValue,
    propertyValue,
    startupValuation,
    inventoryValue,
    loanDebt,
    pendingWealthTax,
    grossAssets,
    netWorth,
    state,
  };
}

/**
 * Mengurutkan profil non-SuperOwner berdasarkan Net Worth tertinggi -> terendah.
 */
export function rankProfilesByNetWorth(
  profiles: GroupMemberProfile[],
  now: Date = new Date(),
): RankedNetWorthEntry[] {
  const market = createNetWorthMarketSnapshot(now);
  const entries = profiles
    .filter((p) => !roleGuard.isSuperOwner(p.userJid))
    .map((profile) => ({
      profile,
      breakdown: computeMemberNetWorthBreakdown(profile, now, market),
    }));

  entries.sort((a, b) => {
    if (b.breakdown.netWorth > a.breakdown.netWorth) return 1;
    if (b.breakdown.netWorth < a.breakdown.netWorth) return -1;
    if (b.profile.experience !== a.profile.experience) {
      return b.profile.experience - a.profile.experience;
    }
    return a.profile.userJid.localeCompare(b.profile.userJid);
  });

  return entries.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

export function getTop10NetWorthJids(
  profiles: GroupMemberProfile[],
  now: Date = new Date(),
): Set<string> {
  const ranked = rankProfilesByNetWorth(profiles, now);
  return new Set(ranked.slice(0, 10).map((entry) => normalizeUserJid(entry.profile.userJid)));
}

export const BANSOS_FREE_NET_WORTH_THRESHOLD = 2_000_000n;
const ACTIVE_SEASON_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function isActiveSeasonMember(
  profile: Pick<GroupMemberProfile, "experience" | "level" | "lastActiveAt">,
  nowMs: number = Date.now(),
): boolean {
  return (
    profile.experience > 0 ||
    resolveEffectiveLevel(profile) > 1 ||
    nowMs - profile.lastActiveAt.getTime() <= ACTIVE_SEASON_WINDOW_MS
  );
}

/**
 * Memilih kandidat penerima sedekah/bansos/subsidi secara adil lintas ukuran grup:
 * - Hanya menghitung warga aktif Season (experience > 0 / level > 1 / aktif <= 7 hari) bila tersedia.
 * - Mengecualikan Top 25% warga aktif (min 1, maks 10) agar grup kecil (10 org) dan besar (200 org) sama-sama adil.
 */
export function selectNonTop10NetWorthCandidates(
  profiles: GroupMemberProfile[],
  excludeJids: Iterable<string> = [],
  now: Date = new Date(),
): {
  ranked: RankedNetWorthEntry[];
  top10Jids: Set<string>;
  topExcludedCount: number;
  candidates: RankedNetWorthEntry[];
  usedSmallGroupFallback: boolean;
} {
  const nowMs = now.getTime();
  const activeOnly = profiles.filter((p) => isActiveSeasonMember(p, nowMs));
  const pool = activeOnly.length > 0 ? activeOnly : profiles;
  const ranked = rankProfilesByNetWorth(pool, now);
  const topExcludedCount =
    ranked.length <= 1 ? 0 : Math.max(1, Math.min(10, Math.ceil(ranked.length * 0.25)));
  const top10Jids = new Set(
    ranked.slice(0, topExcludedCount).map((entry) => normalizeUserJid(entry.profile.userJid)),
  );
  const excludeSet = new Set<string>();
  for (const jid of excludeJids) {
    const norm = normalizeUserJid(jid);
    if (norm) excludeSet.add(norm);
  }

  const eligibleRanked = ranked.filter((entry) => {
    const norm = normalizeUserJid(entry.profile.userJid);
    return norm.length > 0 && isUserJid(norm) && !excludeSet.has(norm);
  });

  const nonTop = eligibleRanked.filter((entry) => entry.rank > topExcludedCount);
  if (nonTop.length > 0) {
    return {
      ranked,
      top10Jids,
      topExcludedCount,
      candidates: nonTop,
      usedSmallGroupFallback: topExcludedCount < 10,
    };
  }

  if (eligibleRanked.length === 0) {
    return {
      ranked,
      top10Jids,
      topExcludedCount,
      candidates: [],
      usedSmallGroupFallback: true,
    };
  }

  const fallbackExcludeTop =
    eligibleRanked.length <= 1 ? 0 : Math.max(1, Math.floor(eligibleRanked.length / 2));

  return {
    ranked,
    top10Jids,
    topExcludedCount,
    candidates: eligibleRanked.slice(fallbackExcludeTop),
    usedSmallGroupFallback: true,
  };
}
