import type { GroupMemberProfile } from "@prisma/client";

import { percentOfBigInt } from "../../utils/currency";
import { roleGuard } from "../../guards/roleGuard";
import { isUserJid, normalizeUserJid } from "../../utils/jid";
import { getStartupValuation } from "./careerPrestigeCatalog";
import { computeCryptoPriceMapAt } from "./cryptoMarket.service";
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
  for (const [symbol, units] of Object.entries(state.crypto)) {
    const unitPrice = market.cryptoPrices.get(symbol);
    if (unitPrice && units > 0) {
      cryptoValue += unitPrice * BigInt(units);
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

/**
 * Memilih kandidat penerima sedekah/bansos/subsidi di luar Top 10 Net Worth.
 * Jika grup memiliki <= 10 anggota eligible (fallback), kecualikan paruh atas peringkat
 * agar grup kecil (misal 6-10 orang) tetap bisa menyalurkan bantuan ke peringkat bawah.
 */
export function selectNonTop10NetWorthCandidates(
  profiles: GroupMemberProfile[],
  excludeJids: Iterable<string> = [],
  now: Date = new Date(),
): {
  ranked: RankedNetWorthEntry[];
  top10Jids: Set<string>;
  candidates: RankedNetWorthEntry[];
  usedSmallGroupFallback: boolean;
} {
  const ranked = rankProfilesByNetWorth(profiles, now);
  const top10Jids = new Set(
    ranked.slice(0, 10).map((entry) => normalizeUserJid(entry.profile.userJid)),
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

  const strictNonTop10 = eligibleRanked.filter((entry) => entry.rank > 10);
  if (strictNonTop10.length > 0) {
    return {
      ranked,
      top10Jids,
      candidates: strictNonTop10,
      usedSmallGroupFallback: false,
    };
  }

  if (eligibleRanked.length === 0) {
    return {
      ranked,
      top10Jids,
      candidates: [],
      usedSmallGroupFallback: true,
    };
  }

  const fallbackExcludeTop =
    eligibleRanked.length <= 1 ? 0 : Math.max(1, Math.floor(eligibleRanked.length / 2));

  return {
    ranked,
    top10Jids,
    candidates: eligibleRanked.slice(fallbackExcludeTop),
    usedSmallGroupFallback: true,
  };
}
