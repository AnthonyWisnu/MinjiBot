import { AppUserError } from "../../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { CRYPTO_COINS } from "./crypto.constants";
import type { CryptoQuote, CryptoMarketOverview } from "./crypto.types";
import type { CryptoProfileStore, CryptoTxStore, CryptoDb } from "./crypto.ports";
import { getCryptoMarketOverviewAt } from "./cryptoQuotes";

export abstract class CryptoMarketView {
  constructor(
    protected readonly profileRepo: CryptoProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: CryptoTxStore = new GroupMemberTransactionRepository(),
    protected readonly db: CryptoDb = prisma,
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
}
