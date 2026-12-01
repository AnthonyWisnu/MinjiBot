import { parseRpgState } from "../rpgState";
import type { CryptoPortfolioItem, CryptoPortfolioSummary } from "./crypto.types";
import { CryptoSell } from "./cryptoSell";

export abstract class CryptoPortfolio extends CryptoSell {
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
