import assert from "node:assert/strict";
import test from "node:test";

import { asCryptoHolding, assertCryptoOrderAvailable, settleCryptoBatches } from "../src/services/rpg/crypto/cryptoTrade.policy";
import { appendStockBatch } from "../src/services/rpg/market/stockFifo.helper";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withUpdatedCooldown, withUpdatedCryptoHolding } from "../src/services/rpg/rpgState";

void test("pajak kripto FIFO dihitung sesuai umur tiap pembelian", () => {
  const start = Date.parse("2026-12-01T00:00:00Z");
  const first = appendStockBatch(undefined, 10, 100n, start, start);
  const both = appendStockBatch(first, 5, 100n, start + 5 * 60 * 60_000, start);
  const result = settleCryptoBatches({
    holding: both, units: 15, grossProceeds: 15_000n,
    nowMs: start + 7 * 60 * 60_000, fallbackBoughtAtMs: start,
  });
  assert.equal(result.exchangeFee, 600n);
  assert.equal(result.capitalGainTax, 1_290n);
  assert.equal(result.netProceeds, 13_110n);
  assert.equal(result.realizedPnl, 11_610n);
  assert.equal(result.remaining, null);
});

void test("lot kripto bertahan setelah serialisasi dan jeda order lima menit", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const holding = appendStockBatch(undefined, 3, 1_000n, now, now);
  const state = withUpdatedCooldown(withUpdatedCryptoHolding(createDefaultRpgState(), "BTC", 3, {
    boughtAt: now, avgPrice: holding.avgPrice, batches: holding.batches,
  }), "crypto_order", now);
  const loaded = parseRpgState(serializeRpgState(state));
  assert.deepEqual(asCryptoHolding(3, loaded.cryptoMeta.BTC, 0n), holding);
  assert.throws(() => assertCryptoOrderAvailable(loaded, now + 299_999), /berikutnya/);
  assert.doesNotThrow(() => assertCryptoOrderAvailable(loaded, now + 300_000));
});
