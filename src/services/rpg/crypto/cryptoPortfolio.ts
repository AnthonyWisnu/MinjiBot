import { parseRpgState } from "../rpgState";
import type { CryptoPortfolioItem, CryptoPortfolioSummary } from "./crypto.types";
import { getCryptoHoldingMicroUnits, inspectCryptoBatchMaturity } from "./cryptoFifo.helper";
import { CryptoSell } from "./cryptoSell";
import { computeMicroUnitsValueIdr, microUnitsToDisplayNumber } from "./cryptoUnits.helper";

export abstract class CryptoPortfolio extends CryptoSell {
  async getPortfolio(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<CryptoPortfolioSummary> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const overview = await this.getLiveMarketOverview(now, false);
    const items: CryptoPortfolioItem[] = [];
    let totalValue = 0n;
    const nowMs = now.getTime();
    const fallbackBoughtAtMs = profile.createdAt.getTime();

    for (const quote of overview.quotes) {
      const meta = state.cryptoMeta[quote.symbol];
      const unitsMicro = getCryptoHoldingMicroUnits(state.crypto[quote.symbol] ?? 0, meta);
      if (unitsMicro > 0n) {
        const maturity = inspectCryptoBatchMaturity(
          unitsMicro,
          meta,
          quote.priceMicroIdr,
          nowMs,
          fallbackBoughtAtMs,
        );
        const marketValue = computeMicroUnitsValueIdr(unitsMicro, quote.priceMicroIdr);
        totalValue += marketValue;
        items.push({
          symbol: quote.symbol,
          name: quote.name,
          units: microUnitsToDisplayNumber(unitsMicro),
          unitsMicro,
          matureUnitsMicro: maturity.matureMicro,
          lockedUnitsMicro: maturity.lockedMicro,
          nextUnlockInMs: maturity.nextUnlockInMs,
          unitPrice: quote.price,
          unitPriceMicroIdr: quote.priceMicroIdr,
          marketValue,
          changePercent: quote.changePercent,
        });
      }
    }

    return {
      items,
      totalValue,
      moneyBalance: profile.moneyBalance,
      source: overview.source,
    };
  }
}
