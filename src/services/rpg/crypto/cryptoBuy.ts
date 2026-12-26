import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { parseRpgState, serializeRpgState, withUpdatedCryptoHolding } from "../rpgState";
import {
  CRYPTO_COINS,
  CRYPTO_FLAT_FEE_BPS,
  MAX_CRYPTO_PORTFOLIO_VALUE,
  MIN_CRYPTO_ORDER_IDR,
} from "./crypto.constants";
import type { CryptoTradeResult } from "./crypto.types";
import { appendCryptoBatch, getCryptoHoldingMicroUnits } from "./cryptoFifo.helper";
import { CryptoMarketView } from "./cryptoMarketView";
import { assertCryptoOrderAvailable, updateCryptoOrderCooldown } from "./cryptoTrade.policy";
import {
  computeCeilMicroUnitsFromIdr,
  computeMicroUnitsValueIdr,
  formatCryptoUnits,
  microUnitsToDisplayNumber,
  parseDecimalToMicroUnits,
  type ParsedCryptoAmountInput,
} from "./cryptoUnits.helper";

export abstract class CryptoBuy extends CryptoMarketView {
  async buyCrypto(
    groupJid: string,
    userJid: string,
    rawSymbol: string,
    amountInput: number | ParsedCryptoAmountInput,
    now: Date = new Date(),
  ): Promise<CryptoTradeResult> {
    const symbol = rawSymbol.trim().toUpperCase();
    const isKnownCoin = CRYPTO_COINS.some((c) => c.symbol === symbol);
    if (!isKnownCoin) {
      const list = CRYPTO_COINS.map((c) => c.symbol).join(", ");
      throw new AppUserError(`Koin "${rawSymbol}" tidak ditemukan. Koin tersedia: ${list}.`);
    }

    const marketQuotes = await this.getLiveMarketSnapshot(now, true);
    const quote = this.findQuoteOrThrow(marketQuotes, symbol);
    const execPriceMicroIdr = quote.askPriceMicroIdr ?? quote.priceMicroIdr;

    let unitsMicro: bigint;
    if (typeof amountInput === "number") {
      const parsed = parseDecimalToMicroUnits(amountInput);
      if (!parsed) {
        throw new AppUserError(
          "Jumlah unit beli harus berupa angka positif (maks 8 desimal, contoh: 0.002).",
        );
      }
      unitsMicro = parsed;
    } else if (amountInput.mode === "units") {
      if (amountInput.unitsMicro <= 0n) {
        throw new AppUserError("Jumlah unit beli harus lebih besar dari 0.");
      }
      unitsMicro = amountInput.unitsMicro;
    } else {
      if (amountInput.amountIdr < MIN_CRYPTO_ORDER_IDR) {
        throw new AppUserError(
          `Minimal pembelian kripto adalah *${formatRupiah(MIN_CRYPTO_ORDER_IDR)}* per transaksi.`,
        );
      }
      unitsMicro = computeCeilMicroUnitsFromIdr(amountInput.amountIdr, execPriceMicroIdr);
    }

    const grossCost = computeMicroUnitsValueIdr(unitsMicro, execPriceMicroIdr);
    if (grossCost < MIN_CRYPTO_ORDER_IDR) {
      throw new AppUserError(
        `Minimal transaksi beli kripto adalah *${formatRupiah(MIN_CRYPTO_ORDER_IDR)}* (nilai ${formatCryptoUnits(unitsMicro)} ${quote.symbol} saat ini hanya ${formatRupiah(grossCost)}).`,
      );
    }

    const feeAmount = (grossCost * CRYPTO_FLAT_FEE_BPS) / 10_000n;
    const treasuryTax = feeAmount / 2n;
    const brokerFee = feeAmount - treasuryTax;
    const totalCost = grossCost + feeAmount;
    if (totalCost <= 0n || totalCost > MAX_SAFE_MONEY_BIGINT) {
      throw new AppUserError("Nominal pembelian kripto terlalu besar.");
    }

    const priceMicroMap = new Map(marketQuotes.map((q) => [q.symbol, q.priceMicroIdr]));
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Uang dompet tidak cukup! Nilai ${formatCryptoUnits(unitsMicro)} ${quote.symbol} = ${formatRupiah(grossCost)} + pajak beli 1% (${formatRupiah(feeAmount)}) = *${formatRupiah(totalCost)}*, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "membeli kripto");
      assertCryptoOrderAvailable(state, nowMs);

      let currentCryptoValue = 0n;
      const heldSymbols = new Set([...Object.keys(state.crypto), ...Object.keys(state.cryptoMeta)]);
      for (const coinSym of heldSymbols) {
        const heldMicro = getCryptoHoldingMicroUnits(
          state.crypto[coinSym] ?? 0,
          state.cryptoMeta[coinSym],
        );
        const coinPriceMicro = priceMicroMap.get(coinSym) ?? 0n;
        if (heldMicro > 0n && coinPriceMicro > 0n) {
          currentCryptoValue += computeMicroUnitsValueIdr(heldMicro, coinPriceMicro);
        }
      }

      if (currentCryptoValue + grossCost > MAX_CRYPTO_PORTFOLIO_VALUE) {
        throw new AppUserError(
          `Total posisi kripto dibatasi maksimal *${formatRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)}* (portofolio kriptomu saat ini: ${formatRupiah(currentCryptoValue)}).`,
        );
      }

      const prevMicro = getCryptoHoldingMicroUnits(
        state.crypto[quote.symbol] ?? 0,
        state.cryptoMeta[quote.symbol],
      );
      const { newHoldingMicro, meta } = appendCryptoBatch(
        prevMicro,
        state.cryptoMeta[quote.symbol],
        unitsMicro,
        grossCost,
        feeAmount,
        execPriceMicroIdr,
        nowMs,
        profile.createdAt.getTime(),
      );

      const newHoldingDisplay = microUnitsToDisplayNumber(newHoldingMicro);
      const updatedState = withUpdatedCryptoHolding(state, quote.symbol, newHoldingDisplay, meta);
      const nextState = updateCryptoOrderCooldown(updatedState, nowMs);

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

      if (treasuryTax > 0n) {
        await creditTreasuryInTx(tx, groupJid, treasuryTax);
      }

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
          note: `buy ${formatCryptoUnits(unitsMicro)} ${quote.symbol} @ ${quote.price.toString()} (fee ${feeAmount.toString()}, tax ${treasuryTax.toString()})`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: 0n,
        correlationId,
        txRepo: this.txRepo,
        now,
      });

      return {
        action: "buy",
        symbol: quote.symbol,
        coinName: quote.name,
        units: microUnitsToDisplayNumber(unitsMicro),
        unitsMicro,
        unitPrice: quote.price,
        unitPriceMicroIdr: execPriceMicroIdr,
        grossMoney: grossCost,
        feeAmount,
        brokerFee,
        treasuryTax,
        totalMoney: totalCost,
        newHolding: newHoldingDisplay,
        newHoldingMicro,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
