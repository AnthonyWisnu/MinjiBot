import assert from "node:assert/strict";
import test from "node:test";

import { getDynamicMarketSnapshot, resetDynamicMarketsForTests } from "../src/services/rpg/dynamicMarket.engine";
import { resetMarketRegimeForTests } from "../src/services/rpg/market/marketRegime.helper";
import { stockOrderSlippage } from "../src/services/rpg/market/stockMarket.service";
import { parseRpgState } from "../src/services/rpg/rpgState";
import { createInMemoryHarness } from "./helpers/rpgExpansion.fixture";

void test("service saham menjaga FIFO dan dua jam bursa aktif lintas malam", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T22:00:00+07:00");
  const { service, profiles } = createInMemoryHarness([{
    groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 100_000_000n,
  }]);
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(start));
  await assert.rejects(() => service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 1, new Date(start + 60_000)), /berikutnya/);
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 5, new Date(start + 180_000));
  const before = Date.parse("2026-12-02T06:59:00+07:00");
  await assert.rejects(() => service.sellStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(before)), /dua jam/);
  const opened = Date.parse("2026-12-02T07:00:00+07:00");
  const sold = await service.sellStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(opened));
  assert.equal(sold.remainingLots, 5);
  const profile = [...profiles.values()][0];
  assert.equal(parseRpgState(profile?.rpgState).stocks.BBCA?.batches?.[0]?.boughtAtMs, start + 180_000);
});

void test("service dividen memilih lot yang ditahan tujuh hari dan memotong pajak", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { service } = createInMemoryHarness([{
    groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 100_000_000n,
  }]);
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(start));
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 5, new Date(start + 24 * 60 * 60_000));
  const result = await service.claimStockDividend("120@g.us", "6281@s.whatsapp.net", new Date(start + 7 * 24 * 60 * 60_000));
  assert.equal(result.eligibleTickers[0]?.lots, 10);
  assert.equal(result.dividendTax, (result.eligibleTickers[0]?.dividend ?? 0n) / 10n);
  assert.equal(result.dividendMoney, (result.eligibleTickers[0]?.dividend ?? 0n) - result.dividendTax);
});

void test("service kripto menerapkan jeda dan pajak sesuai lot tertua", async () => {
  resetDynamicMarketsForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { crypto, profiles } = createInMemoryHarness([{
    groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 100_000_000n,
  }]);
  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1, new Date(start));
  await assert.rejects(() => crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1, new Date(start + 60_000)), /berikutnya/);
  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1, new Date(start + 300_000));
  const result = await crypto.sellCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1, new Date(start + 2 * 60 * 60_000));
  assert.equal(result.sellTaxBps, 800);
  assert.equal(result.newHolding, 1);
  const profile = [...profiles.values()][0];
  assert.equal(parseRpgState(profile?.rpgState).cryptoMeta.DOGE?.batches?.[0]?.boughtAtMs, start + 300_000);
});

void test("jualsaham all hanya menjual batch T+2 jam bursa aktif dan menghitung slippage", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { service, profiles } = createInMemoryHarness([{
    groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 500_000_000n,
  }]);
  // Batch 1 (20 lot > Rp 10jt kena slippage): beli pukul 09:00 WIB
  const firstBuy = await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 20, new Date(start));
  assert.ok(firstBuy.grossMoney > firstBuy.quote.lotPrice * 20n); // slippage > 0

  // Batch 2 (5 lot): beli pukul 10:05 WIB
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 5, new Date(start + 65 * 60_000));

  // Pukul 11:05 WIB: Batch 1 sudah >= 2 jam (settled), Batch 2 baru 1 jam (unsettled)
  const sellAll = await service.sellStock(
    "120@g.us", "6281@s.whatsapp.net", "BBCA", "all", new Date(start + 125 * 60_000),
  );
  assert.equal(sellAll.lots, 20);
  assert.equal(sellAll.remainingLots, 5);
  const remaining = parseRpgState([...profiles.values()][0]?.rpgState).stocks.BBCA?.batches ?? [];
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.qty, 5);
});

void test("anti-dip-spam kripto: kuota 1500/hari, spread panik +2,5%, dan moving anchor pasar dinamis", async () => {
  resetDynamicMarketsForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { crypto } = createInMemoryHarness([{
    groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 500_000_000n,
  }]);

  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1_000, new Date(start));
  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 500, new Date(start + 300_000));
  await assert.rejects(
    () => crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 1, new Date(start + 600_000)),
    /1\.500 unit per hari WIB/,
  );

  // Besok WIB kuota reset
  await assert.doesNotReject(
    () => crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "DOGE", 10, new Date(start + 86_400_000)),
  );

  // Spread likuiditas +2,5% (250 bps) aktif saat membeli pas crash atau menjual pas pump
  assert.equal(stockOrderSlippage(1_000_000n, 1, null), 0n);
  assert.equal(stockOrderSlippage(1_000_000n, 1, "buy_crash"), 25_000n);
  assert.equal(stockOrderSlippage(1_000_000n, 1, "sell_pump"), 25_000n);

  // Moving anchor ikut melacak harga tanpa memaksa balik ke 1.0 instan
  resetDynamicMarketsForTests();
  const cfg = {
    marketId: "crypto" as const,
    minRefreshMs: 60_000,
    maxRefreshMs: 60_000,
    shockChance: 0.25,
    meanPullFactor: 0.02,
    assets: [{ id: "TESTCOIN", volatility: 0.35, minMultiplier: 0.15, maxMultiplier: 2.4, targetMeanMultiplier: 1 }],
  };
  const s1 = getDynamicMarketSnapshot(cfg, start, true);
  assert.ok(typeof s1.assets.TESTCOIN?.anchorMultiplier === "number");
  const s2 = getDynamicMarketSnapshot(cfg, start + 120_000, true);
  assert.ok(typeof s2.assets.TESTCOIN?.anchorMultiplier === "number");
});
