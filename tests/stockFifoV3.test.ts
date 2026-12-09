import assert from "node:assert/strict";
import test from "node:test";

import {
  activeMarketTime,
  appendStockBatch,
  consumeSettledStockBatches,
  dividendEligibleLots,
} from "../src/services/rpg/market/stockFifo.helper";
import { assertStockOrderAvailable, updateStockOrder } from "../src/services/rpg/market/stockMarket.service";
import { resetMarketRegimeForTests, resolveDailyStockMultiplier } from "../src/services/rpg/market/marketRegime.helper";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withStockHolding } from "../src/services/rpg/rpgState";

void test("waktu bursa aktif berhenti di luar pukul 06 sampai 23 WIB", () => {
  const buy = Date.parse("2026-12-01T22:00:00+07:00");
  const nextMorning = Date.parse("2026-12-02T07:00:00+07:00");
  assert.equal(activeMarketTime(nextMorning) - activeMarketTime(buy), 2 * 60 * 60 * 1000);
  assert.equal(activeMarketTime(nextMorning - 60_000) - activeMarketTime(buy), 119 * 60_000);
});

void test("FIFO menjual lot lama tanpa memutihkan umur lot baru", () => {
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const first = appendStockBatch(undefined, 10, 1_000n, start, start);
  const both = appendStockBatch(first, 5, 2_000n, start + 60 * 60_000, start);
  assert.throws(() => consumeSettledStockBatches(both, 10, start + 119 * 60_000, start), /dua jam/);
  const sold = consumeSettledStockBatches(both, 10, start + 120 * 60_000, start);
  assert.equal(sold.costBasis, 10_000n);
  assert.equal(sold.remaining?.lots, 5);
  assert.equal(sold.remaining?.avgPrice, "2000");
  assert.throws(() => consumeSettledStockBatches(both, 11, start + 120 * 60_000, start), /dua jam/);
});

void test("lot saham tetap utuh setelah serialisasi dan dividen hanya menghitung lot >= 24 jam", () => {
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const first = appendStockBatch(undefined, 10, 1_000n, start, start);
  const both = appendStockBatch(first, 5, 2_000n, start + 12 * 3_600_000, start);
  const state = withStockHolding(createDefaultRpgState(), "BBCA", both);
  const loaded = parseRpgState(serializeRpgState(state));
  assert.deepEqual(loaded.stocks.BBCA, both);
  assert.equal(dividendEligibleLots(loaded.stocks.BBCA!, start + 24 * 3_600_000, start), 10);
});

void test("kuota beli saham dan jeda order berlaku per hari WIB", () => {
  const now = Date.parse("2026-12-01T09:00:00+07:00");
  const first = updateStockOrder(createDefaultRpgState(), now, "BBCA", 1_000);
  assert.throws(() => assertStockOrderAvailable(first, now + 60_000), /berikutnya/);
  assert.throws(() => updateStockOrder(first, now + 180_000, "BBCA", 501), /1.500/);
  assert.doesNotThrow(() => updateStockOrder(first, now + 180_000, "BBCA", 500));
  assert.doesNotThrow(() => updateStockOrder(first, now + 86_400_000, "BBCA", 1_500));
});

void test("batas harian saham bertahan pada pembukaan dan harga beku ketika bursa tutup", () => {
  resetMarketRegimeForTests();
  const now = Date.parse("2026-12-01T09:00:00+07:00");
  const input = { symbol: "TEST", sector: "Teknologi", volatility: 0.4, previous: 1, nowMs: now, isOpen: true };
  const first = resolveDailyStockMultiplier({ ...input, raw: 8 });
  assert.equal(first.opening, 1);
  assert.ok(first.multiplier <= 1.19);
  const second = resolveDailyStockMultiplier({ ...input, raw: 0.01, nowMs: now + 60_000 });
  assert.ok(second.multiplier >= 0.81);
  const closed = resolveDailyStockMultiplier({ ...input, raw: 2, nowMs: now + 16 * 60 * 60_000, isOpen: false });
  assert.equal(closed.multiplier, second.multiplier);
  const next = resolveDailyStockMultiplier({ ...input, raw: 2, nowMs: now + 24 * 60 * 60_000 });
  assert.equal(next.opening, second.multiplier);
});
