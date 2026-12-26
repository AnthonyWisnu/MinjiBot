import assert from "node:assert/strict";
import test from "node:test";

import {
  getDynamicMarketSnapshot,
  resetDynamicMarketsForTests,
} from "../src/services/rpg/dynamicMarket.engine";
import { resetMarketRegimeForTests } from "../src/services/rpg/market/marketRegime.helper";
import { stockOrderSlippage } from "../src/services/rpg/market/stockMarket.service";
import { parseRpgState } from "../src/services/rpg/rpgState";
import { createInMemoryHarness } from "./helpers/rpgExpansion.fixture";

void test("service saham menjaga FIFO, bebas waktu jual saat jam bursa, dan jeda 20 detik", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { service, profiles } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 100_000_000n,
    },
  ]);
  const b1 = await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(start));
  assert.equal(b1.treasuryTax, b1.feeAmount / 2n);
  await assert.rejects(
    () => service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 1, new Date(start + 10_000)),
    /berikutnya/,
  );
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 5, new Date(start + 20_000));
  // Bisa langsung jual setelah 20 detik tanpa harus menunggu 2 jam
  const sold = await service.sellStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "BBCA",
    10,
    new Date(start + 40_000),
  );
  assert.equal(sold.sellTaxBps, 100);
  assert.equal(sold.capitalGainTax, 0n);
  assert.equal(sold.remainingLots, 5);
  const profile = [...profiles.values()][0];
  assert.equal(
    parseRpgState(profile?.rpgState).stocks.BBCA?.batches?.[0]?.boughtAtMs,
    start + 20_000,
  );
});

void test("service dividen menabung per batch hingga 7 hari berbasis baseLotPrice, potong PPh 10%, dan auto-cair saat jual", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 100_000_000n,
    },
  ]);
  await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 10, new Date(start));
  await service.buyStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "BBCA",
    5,
    new Date(start + 3 * 86_400_000 + 23 * 3_600_000),
  );
  // Hari ke-4: Batch 1 sudah 4 hari, Batch 2 baru 1 jam -> hanya Batch 1 (4 hari) yang cair!
  const result = await service.claimStockDividend(
    "120@g.us",
    "6281@s.whatsapp.net",
    new Date(start + 4 * 86_400_000),
  );
  assert.equal(result.eligibleTickers[0]?.lots, 10);
  assert.equal(result.eligibleTickers[0]?.days, 4);
  // BBCA baseLotPrice = 1.000.000 -> 10 lot * 1jt * 3% * 4 hari = 1.200.000 gross
  assert.equal(result.grossDividend, 1_200_000n);
  assert.equal(result.dividendTax, 120_000n);
  assert.equal(result.dividendMoney, 1_080_000n);

  // Jual seluruh saham 2 hari kemudian -> Batch 1 & Batch 2 sama-sama matang 2 hari, auto-cair saat jual!
  const sold = await service.sellStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "BBCA",
    "all",
    new Date(start + 6 * 86_400_000),
  );
  assert.equal(sold.lots, 15);
  assert.ok((sold.autoDividendGross ?? 0n) > 0n);
  assert.equal(sold.autoDividendNet, (sold.autoDividendGross ?? 0n) - (sold.autoDividendTax ?? 0n));
});

void test("service kripto bebas waktu jual, 0 XP anti wash-trade, dan pajak 1% (0,5% Kas + 0,5% burn)", async () => {
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { crypto, profiles } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 500_000_000n,
      experience: 100,
    },
  ]);
  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "BTC", 0.002, new Date(start));
  await assert.rejects(
    () =>
      crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "BTC", 0.002, new Date(start + 10_000)),
    /berikutnya/,
  );
  await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "BTC", 0.003, new Date(start + 20_000));
  // Bisa langsung jual 20 detik setelah beli tanpa hold lock 3 jam!
  const result = await crypto.sellCrypto(
    "120@g.us",
    "6281@s.whatsapp.net",
    "BTC",
    0.002,
    new Date(start + 40_000),
  );
  assert.equal(result.sellTaxBps, 100);
  assert.equal(result.treasuryTax, result.feeAmount / 2n);
  assert.equal(result.units, 0.002);
  assert.equal(result.newHolding, 0.003);
  const profile = [...profiles.values()][0];
  assert.equal(profile?.experience, 100, "Jual kripto tidak memberi XP (tutup wash-trade)");
  assert.equal(
    parseRpgState(profile?.rpgState).cryptoMeta.BTC?.batches?.[0]?.boughtAtMs,
    start + 20_000,
  );
});

void test("jualsaham all menjual seluruh lot instan dan menghitung whale slippage > 25jt", async () => {
  resetDynamicMarketsForTests();
  resetMarketRegimeForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { service, profiles } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 500_000_000n,
    },
  ]);
  // Order whale > Rp 25jt kena slippage
  const firstBuy = await service.buyStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "MNJI",
    30,
    new Date(start),
  );
  assert.ok(firstBuy.grossMoney > firstBuy.quote.lotPrice * 30n);

  await service.buyStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "MNJI",
    5,
    new Date(start + 25_000),
  );

  const sellAll = await service.sellStock(
    "120@g.us",
    "6281@s.whatsapp.net",
    "MNJI",
    "all",
    new Date(start + 50_000),
  );
  assert.equal(sellAll.lots, 35);
  assert.equal(sellAll.remainingLots, 0);
  assert.equal(parseRpgState([...profiles.values()][0]?.rpgState).stocks.MNJI, undefined);
});

void test("aturan kripto real-time: minimal order 100rb, maksimal aset 1M, dukung pembelian nominal Rupiah & slippage saham tetap utuh", async () => {
  resetDynamicMarketsForTests();
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const { crypto } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 2_000_000_000n,
    },
  ]);

  await assert.rejects(
    () =>
      crypto.buyCrypto(
        "120@g.us",
        "6281@s.whatsapp.net",
        "DOGE",
        { mode: "idr", amountIdr: 50_000n },
        new Date(start),
      ),
    /Minimal pembelian kripto/,
  );

  const buyPepe = await crypto.buyCrypto(
    "120@g.us",
    "6281@s.whatsapp.net",
    "PEPE",
    { mode: "idr", amountIdr: 100_000n },
    new Date(start),
  );
  assert.ok(buyPepe.grossMoney >= 100_000n);
  assert.equal(buyPepe.feeAmount, buyPepe.grossMoney / 100n);

  // Membeli 999jt lagi OK, tetapi melebihi Rp 1M portofolio ditolak
  await crypto.buyCrypto(
    "120@g.us",
    "6281@s.whatsapp.net",
    "ETH",
    { mode: "idr", amountIdr: 500_000_000n },
    new Date(start + 300_000),
  );
  await assert.rejects(
    () =>
      crypto.buyCrypto(
        "120@g.us",
        "6281@s.whatsapp.net",
        "BTC",
        { mode: "idr", amountIdr: 600_000_000n },
        new Date(start + 600_000),
      ),
    /maksimal \*?Rp 1\.000\.000\.000/i,
  );

  // Spread likuiditas saham +1,5% (150 bps) aktif saat membeli pas crash atau menjual pas pump
  assert.equal(stockOrderSlippage(1_000_000n, 1, null), 0n);
  assert.equal(stockOrderSlippage(1_000_000n, 1, "buy_crash"), 15_000n);
  assert.equal(stockOrderSlippage(1_000_000n, 1, "sell_pump"), 15_000n);

  // Moving anchor ikut melacak harga tanpa memaksa balik ke 1.0 instan
  resetDynamicMarketsForTests();
  const cfg = {
    marketId: "crypto" as const,
    minRefreshMs: 60_000,
    maxRefreshMs: 60_000,
    shockChance: 0.25,
    meanPullFactor: 0.02,
    assets: [
      {
        id: "TESTCOIN",
        volatility: 0.35,
        minMultiplier: 0.15,
        maxMultiplier: 2.4,
        targetMeanMultiplier: 1,
      },
    ],
  };
  const s1 = getDynamicMarketSnapshot(cfg, start, true);
  assert.ok(typeof s1.assets.TESTCOIN?.anchorMultiplier === "number");
  const s2 = getDynamicMarketSnapshot(cfg, start + 120_000, true);
  assert.ok(typeof s2.assets.TESTCOIN?.anchorMultiplier === "number");
});
