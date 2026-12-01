import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit } from "../../../utils/currency";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { stockOrderSlippage } from "../market/stockMarket.service";
import { asCryptoHolding, assertCryptoOrderAvailable, settleCryptoBatches } from "./cryptoTrade.policy";
import {
  getRemainingCooldownMs,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
  withUpdatedCryptoHolding,
} from "../rpgState";
import { CRYPTO_SELL_XP_COOLDOWN_MS, CRYPTO_XP_MIN_GROSS } from "./crypto.constants";
import type { CryptoTradeResult } from "./crypto.types";
import { CryptoBuy } from "./cryptoBuy";

export abstract class CryptoSell extends CryptoBuy {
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
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertCryptoOrderAvailable(state, nowMs);
      const currentHolding = state.crypto[quote.symbol] ?? 0;
      const prevMeta = state.cryptoMeta[quote.symbol];

      const unitsToSell = unitsOrAll === "all" ? currentHolding : unitsOrAll;
      if (currentHolding <= 0 || unitsToSell <= 0 || unitsToSell > currentHolding) {
        throw new AppUserError(
          `Kamu hanya punya ${String(currentHolding)} unit ${quote.symbol} di portofolio.`,
        );
      }

      const quotedProceeds = quote.price * BigInt(unitsToSell);
      const grossProceeds =
        quotedProceeds -
        stockOrderSlippage(quotedProceeds, unitsToSell, quote.shocked === "pump" ? "sell_pump" : null);
      const settlement = settleCryptoBatches({
        holding: asCryptoHolding(currentHolding, prevMeta, quote.price), units: unitsToSell,
        grossProceeds, nowMs, fallbackBoughtAtMs: profile.createdAt.getTime(),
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
        settlement.remaining ? {
          boughtAt: settlement.remaining.boughtAt ?? nowMs,
          avgPrice: settlement.remaining.avgPrice,
          batches: settlement.remaining.batches,
        } : null,
      );
      nextState = withUpdatedCooldown(nextState, "crypto_order", nowMs);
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

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: proceeds, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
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
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
