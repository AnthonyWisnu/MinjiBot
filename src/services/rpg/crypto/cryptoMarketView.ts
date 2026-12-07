import { AppUserError } from "../../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { CRYPTO_COINS } from "./crypto.constants";
import {
  getCachedOrReferenceCryptoOverview,
  getLiveCryptoMarketOverview,
  type CryptoFetchFn,
} from "./cryptoLiveFeed";
import type { CryptoMarketOverview, CryptoQuote } from "./crypto.types";
import type { CryptoDb, CryptoProfileStore, CryptoTxStore } from "./crypto.ports";

export abstract class CryptoMarketView {
  constructor(
    protected readonly profileRepo: CryptoProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: CryptoTxStore = new GroupMemberTransactionRepository(),
    protected readonly db: CryptoDb = prisma,
    protected readonly fetchFn?: CryptoFetchFn,
  ) {}

  getMarketOverview(now: Date = new Date()): CryptoMarketOverview {
    return getCachedOrReferenceCryptoOverview(now);
  }

  getMarketSnapshot(now: Date = new Date()): CryptoQuote[] {
    return this.getMarketOverview(now).quotes;
  }

  async getLiveMarketOverview(
    now: Date = new Date(),
    forTrade = false,
  ): Promise<CryptoMarketOverview> {
    return getLiveCryptoMarketOverview({
      now,
      forTrade,
      ...(this.fetchFn ? { fetchFn: this.fetchFn } : {}),
    });
  }

  async getLiveMarketSnapshot(now: Date = new Date(), forTrade = false): Promise<CryptoQuote[]> {
    const overview = await this.getLiveMarketOverview(now, forTrade);
    return overview.quotes;
  }

  protected findQuoteOrThrow(quotes: CryptoQuote[], rawSymbol: string): CryptoQuote {
    const symbol = rawSymbol.trim().toUpperCase();
    const found = quotes.find((q) => q.symbol === symbol);
    if (!found) {
      const list = CRYPTO_COINS.map((c) => c.symbol).join(", ");
      throw new AppUserError(`Koin "${rawSymbol}" tidak ditemukan. Koin tersedia: ${list}.`);
    }
    return found;
  }

  getQuote(rawSymbol: string, now: Date = new Date()): CryptoQuote {
    return this.findQuoteOrThrow(this.getMarketSnapshot(now), rawSymbol);
  }
}
