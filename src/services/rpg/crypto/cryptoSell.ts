import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import {
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
  withUpdatedCryptoHolding,
} from "../rpgState";
import { MIN_CRYPTO_ORDER_IDR } from "./crypto.constants";
import type { CryptoTradeResult } from "./crypto.types";
import { CryptoBuy } from "./cryptoBuy";
import { getCryptoHoldingMicroUnits, settleCryptoSaleBatches } from "./cryptoFifo.helper";
import { assertCryptoOrderAvailable } from "./cryptoTrade.policy";
import {
  formatCryptoUnits,
  microUnitsToDisplayNumber,
  parseDecimalToMicroUnits,
} from "./cryptoUnits.helper";

export abstract class CryptoSell extends CryptoBuy {
  async sellCrypto(
    groupJid: string,
    userJid: string,
    rawSymbol: string,
    unitsOrAll: number | bigint | "all",
    now: Date = new Date(),
  ): Promise<CryptoTradeResult> {
    let sellMicroOrAll: bigint | "all";
    if (unitsOrAll === "all") {
      sellMicroOrAll = "all";
    } else if (typeof unitsOrAll === "bigint") {
      if (unitsOrAll <= 0n) {
        throw new AppUserError("Jumlah unit jual harus lebih besar dari 0 atau 'all'.");
      }
      sellMicroOrAll = unitsOrAll;
    } else {
      const parsed = parseDecimalToMicroUnits(unitsOrAll);
      if (!parsed) {
        throw new AppUserError(
          "Jumlah unit jual harus berupa angka positif (maks 8 desimal) atau 'all'.",
        );
      }
      sellMicroOrAll = parsed;
    }

    const marketQuotes = await this.getLiveMarketSnapshot(now, true);
    const quote = this.findQuoteOrThrow(marketQuotes, rawSymbol);
    const execPriceMicroIdr = quote.bidPriceMicroIdr ?? quote.priceMicroIdr;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "menjual kripto");
      assertCryptoOrderAvailable(state, nowMs);

      const prevMeta = state.cryptoMeta[quote.symbol];
      const currentHoldingMicro = getCryptoHoldingMicroUnits(
        state.crypto[quote.symbol] ?? 0,
        prevMeta,
      );

      if (currentHoldingMicro <= 0n) {
        throw new AppUserError(`Kamu tidak memiliki ${quote.symbol} di portofolio.`);
      }

      const settlement = settleCryptoSaleBatches({
        symbol: quote.symbol,
        holdingMicro: currentHoldingMicro,
        meta: prevMeta,
        sellMicroOrAll,
        priceMicroIdr: execPriceMicroIdr,
        nowMs,
        fallbackBoughtAtMs: profile.createdAt.getTime(),
        formatDuration: formatRemainingDuration,
      });

      const isPartialSale = settlement.remainingMicro > 0n && sellMicroOrAll !== "all";
      if (isPartialSale && settlement.grossProceeds < MIN_CRYPTO_ORDER_IDR) {
        throw new AppUserError(
          `Minimal nominal jual sebagian adalah *${formatRupiah(MIN_CRYPTO_ORDER_IDR)}* (gunakan *.crypto sell ${quote.symbol.toLowerCase()} all* untuk menjual seluruh aset).`,
        );
      }

      const proceeds = clampMoneyCredit(profile.moneyBalance, settlement.netProceeds);
      const remainingDisplay = microUnitsToDisplayNumber(settlement.remainingMicro);

      let nextState = withUpdatedCryptoHolding(
        state,
        quote.symbol,
        remainingDisplay,
        settlement.remainingMeta,
      );
      nextState = withUpdatedCooldown(nextState, "crypto_order", nowMs);

      const realizedProfitGain = settlement.realizedPnl > 0n ? settlement.realizedPnl : 0n;

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          ...(realizedProfitGain > 0n
            ? { totalMoneyEarned: { increment: realizedProfitGain } }
            : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      if (settlement.treasuryTax > 0n) {
        await creditTreasuryInTx(tx, groupJid, settlement.treasuryTax);
      }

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
          note: `sell ${formatCryptoUnits(settlement.soldMicro)} ${quote.symbol} @ ${quote.price.toString()} (fee ${settlement.totalFee.toString()}, tax ${settlement.treasuryTax.toString()})`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: realizedProfitGain,
        correlationId,
        txRepo: this.txRepo,
        now,
      });

      return {
        action: "sell",
        symbol: quote.symbol,
        coinName: quote.name,
        units: microUnitsToDisplayNumber(settlement.soldMicro),
        unitsMicro: settlement.soldMicro,
        unitPrice: quote.price,
        unitPriceMicroIdr: execPriceMicroIdr,
        grossMoney: settlement.grossProceeds,
        feeAmount: settlement.totalFee,
        brokerFee: settlement.brokerFee,
        treasuryTax: settlement.treasuryTax,
        exchangeFee: settlement.exchangeFee,
        capitalGainTax: settlement.capitalGainTax,
        sellTaxBps: settlement.sellTaxBps,
        realizedPnl: settlement.realizedPnl,
        totalMoney: proceeds,
        newHolding: remainingDisplay,
        newHoldingMicro: settlement.remainingMicro,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
