import assert from "node:assert/strict";
import test from "node:test";

import {
  accrueStockBatchDividends,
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

void test("FIFO menjual lot tertua kapan saja tanpa hold lock dan menjaga cost basis", () => {
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const first = appendStockBatch(undefined, 10, 1_000n, start, start);
  const both = appendStockBatch(first, 5, 2_000n, start + 60_000, start);
  const sold = consumeSettledStockBatches(both, 10, start + 90_000, start);
  assert.equal(sold.costBasis, 10_000n);
  assert.equal(sold.remaining?.lots, 5);
  assert.equal(sold.remaining?.avgPrice, "2000");
  const soldAll = consumeSettledStockBatches(both, 15, start + 90_000, start);
  assert.equal(soldAll.costBasis, 20_000n);
  assert.equal(soldAll.remaining, null);
});

void test("lot saham tetap utuh setelah serialisasi dan dividen menabung per batch hingga 7 hari", () => {
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const first = appendStockBatch(undefined, 10, 1_000n, start, start);
  const both = appendStockBatch(first, 5, 2_000n, start + 6 * 86_400_000 + 23 * 3_600_000, start);
  const state = withStockHolding(createDefaultRpgState(), "BBCA", both);
  const loaded = parseRpgState(serializeRpgState(state));
  assert.deepEqual(loaded.stocks.BBCA, both);
  assert.equal(dividendEligibleLots(loaded.stocks.BBCA!, start + 7 * 86_400_000, start), 10);

  // Batch 1 (7 hari) + Batch 2 (baru 1 jam -> 0 hari!): mustahil exploit beli 1 jam sebelum klaim!
  const accrual = accrueStockBatchDividends({
    holding: loaded.stocks.BBCA!,
    baseLotPrice: 1_000_000n,
    rateBps: 300,
    nowMs: start + 10 * 86_400_000, // 10 hari -> cap maksimal 7 hari untuk batch 1, batch 2 baru 3 hari 1 jam -> 3 hari!
    fallbackBoughtAtMs: start,
    fallbackDividendAtMs: 0,
    maxDays: 7,
  });
  assert.equal(accrual.eligibleLots, 15);
  assert.equal(accrual.maxDaysAccrued, 7);
  // Batch 1: 10 * 1jt * 3% * 7 = 2.100.000; Batch 2: 5 * 1jt * 3% * 3 = 450.000 -> total 2.550.000
  assert.equal(accrual.grossDividend, 2_550_000n);
});

void test("kuota beli saham dan jeda anti-spam 20 detik berlaku per hari WIB", () => {
  const now = Date.parse("2026-12-01T09:00:00+07:00");
  const first = updateStockOrder(createDefaultRpgState(), now, "BBCA", 1_000);
  assert.throws(() => assertStockOrderAvailable(first, now + 10_000), /berikutnya/);
  assert.throws(() => updateStockOrder(first, now + 20_000, "BBCA", 501), /1.500/);
  assert.doesNotThrow(() => updateStockOrder(first, now + 20_000, "BBCA", 500));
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
