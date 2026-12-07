import type { GroupMemberProfile } from "@prisma/client";

import { percentOfBigInt } from "../../utils/currency";
import { roleGuard } from "../../guards/roleGuard";
import { resolveEffectiveLevel } from "../member/level.service";
import { isUserJid, normalizeUserJid } from "../../utils/jid";
import { getStartupValuation } from "./careerPrestigeCatalog";
import { CRYPTO_PRICE_MICRO_SCALE } from "./crypto/crypto.constants";
import { getCryptoHoldingMicroUnits } from "./crypto/cryptoFifo.helper";
import { computeCryptoMicroPriceMapAt, computeCryptoPriceMapAt } from "./crypto/cryptoQuotes";
import { computeMicroUnitsValueIdr } from "./crypto/cryptoUnits.helper";
import {
  getStockQuotesAt,
  PROPERTY_MAP,
  PROPERTY_SELL_REFUND_PERCENT,
} from "./rpgExpansionCatalog";
import { parseRpgState, type MemberRpgState } from "./rpgState";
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
  loanDebt: bigint;
  grossAssets: bigint;
  netWorth: bigint;
  state: MemberRpgState;
}

export interface RankedNetWorthEntry {
  profile: GroupMemberProfile;
  breakdown: MemberNetWorthBreakdown;
  rank: number;
}

/**
 * Total kewajiban pinjaman (pokok + bunga).
 */
export function getLoanTotalDue(state: MemberRpgState): bigint {
  if (!state.loan) return 0n;
  return BigInt(state.loan.principal) + BigInt(state.loan.interest);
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
  const loanDebt = getLoanTotalDue(state);

  const grossAssets =
    profile.moneyBalance +
    profile.bankBalance +
    depositoValue +
    stocksValue +
    cryptoValue +
    propertyValue +
    startupValuation;
  const netWorth = grossAssets > loanDebt ? grossAssets - loanDebt : 0n;

  return {
    moneyBalance: profile.moneyBalance,
    bankBalance: profile.bankBalance,
    depositoValue,
    stocksValue,
    cryptoValue,
    propertyValue,
    startupValuation,
    loanDebt,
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
