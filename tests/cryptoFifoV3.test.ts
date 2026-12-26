import assert from "node:assert/strict";
import test from "node:test";

import {
  appendCryptoBatch,
  getCryptoHoldingMicroUnits,
  inspectCryptoBatchMaturity,
} from "../src/services/rpg/crypto/cryptoFifo.helper";
import {
  asCryptoHolding,
  assertCryptoOrderAvailable,
  settleCryptoSaleBatches,
} from "../src/services/rpg/crypto/cryptoTrade.policy";
import { parseDecimalToMicroUnits } from "../src/services/rpg/crypto/cryptoUnits.helper";
import {
  CRYPTO_ORDER_COOLDOWN_MS,
  CRYPTO_PRICE_MICRO_SCALE,
} from "../src/services/rpg/crypto/crypto.constants";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
  withUpdatedCryptoHolding,
} from "../src/services/rpg/rpgState";

void test("FIFO kripto desimal bisa dijual kapan saja tanpa hold lock dengan biaya 1% (0,5% burn + 0,5% Kas Negara)", () => {
  const start = Date.parse("2026-12-01T00:00:00Z");
  const priceMicro = 800_000_000n * CRYPTO_PRICE_MICRO_SCALE;
  const qtyA = parseDecimalToMicroUnits("0.002")!;
  const qtyB = parseDecimalToMicroUnits("0.003")!;

  const b1 = appendCryptoBatch(0n, undefined, qtyA, 1_600_000n, 16_000n, priceMicro, start, start);
  const b2 = appendCryptoBatch(
    b1.newHoldingMicro,
    b1.meta,
    qtyB,
    2_400_000n,
    24_000n,
    priceMicro,
    start + 30_000,
    start,
  );

  // Langsung matang 100% tanpa waktu kunci jual
  const at1m = start + 60_000;
  const maturity = inspectCryptoBatchMaturity(b2.newHoldingMicro, b2.meta, priceMicro, at1m, start);
  assert.equal(maturity.matureMicro, qtyA + qtyB);
  assert.equal(maturity.lockedMicro, 0n);

  const doubledPriceMicro = 1_600_000_000n * CRYPTO_PRICE_MICRO_SCALE;
  const sold = settleCryptoSaleBatches({
    symbol: "BTC",
    holdingMicro: b2.newHoldingMicro,
    meta: b2.meta,
    sellMicroOrAll: qtyA,
    priceMicroIdr: doubledPriceMicro,
    nowMs: at1m,
    fallbackBoughtAtMs: start,
  });

  // 0.002 * 1.6M = 3.200.000 gross, flat 1% fee = 32.000 (16k burn + 16k Kas Negara), 0 CGT -> 3.168.000 net; sisa 0.003 BTC
  assert.equal(sold.soldMicro, qtyA);
  assert.equal(sold.grossProceeds, 3_200_000n);
  assert.equal(sold.exchangeFee, 32_000n);
  assert.equal(sold.brokerFee, 16_000n);
  assert.equal(sold.treasuryTax, 16_000n);
  assert.equal(sold.capitalGainTax, 0n);
  assert.equal(sold.netProceeds, 3_168_000n);
  assert.equal(sold.remainingMicro, qtyB);
});

void test("holding kripto desimal (0.0025 BTC) bertahan setelah serialisasi dan jeda anti-spam 20 detik", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const priceMicro = 860_000_000n * CRYPTO_PRICE_MICRO_SCALE;
  const qty = parseDecimalToMicroUnits("0.0025")!;
  const appended = appendCryptoBatch(0n, undefined, qty, 2_150_000n, 21_500n, priceMicro, now, now);
  const state = withUpdatedCooldown(
    withUpdatedCryptoHolding(createDefaultRpgState(), "BTC", 0.0025, appended.meta),
    "crypto_order",
    now,
  );
  const loaded = parseRpgState(serializeRpgState(state));
  assert.equal(loaded.crypto.BTC, 0.0025);
  assert.equal(getCryptoHoldingMicroUnits(loaded.crypto.BTC ?? 0, loaded.cryptoMeta.BTC), qty);
  assert.equal(asCryptoHolding(loaded.crypto.BTC ?? 0, loaded.cryptoMeta.BTC, 0n).lots, 0.0025);
  assert.throws(() => assertCryptoOrderAvailable(loaded, now + CRYPTO_ORDER_COOLDOWN_MS - 1), /berikutnya/);
  assert.doesNotThrow(() => assertCryptoOrderAvailable(loaded, now + CRYPTO_ORDER_COOLDOWN_MS));
});
