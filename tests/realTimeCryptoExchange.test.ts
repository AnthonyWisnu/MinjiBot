import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/minjibot_test";
process.env.COMMAND_PREFIX = ".";
process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
process.env.SESSION_DIR = "./sessions-test";
process.env.TEMP_DIR = "./tmp-test";
process.env.LOG_LEVEL = "silent";

import {
  CRYPTO_COINS,
  CryptoMarketService,
  formatCryptoPriceIdr,
  formatCryptoUnits,
  getLiveCryptoMarketOverview,
  parseCryptoAmountInput,
  resetCryptoLiveFeedForTests,
} from "../src/services/rpg/cryptoMarket.service";
import {
  computeMemberNetWorthBreakdown,
  createNetWorthMarketSnapshot,
} from "../src/services/rpg/netWorth";
import { buildMemberProfile } from "./helpers/factories";
import { createInMemoryRpgHarness } from "./helpers/phase2Rpg.fixture";

afterEach(() => {
  resetCryptoLiveFeedForTests();
});

const SAMPLE_INDODAX_TICKERS = {
  tickers: {
    btc_idr: { last: "862609000", name: "Bitcoin" },
    eth_idr: { last: "26534000", name: "Ethereum" },
    sol_idr: { last: "1133721", name: "Solana" },
    bnb_idr: { last: "8515937", name: "BNB" },
    xrp_idr: { last: "14275", name: "XRP" },
    doge_idr: { last: "912", name: "Dogecoin" },
    ada_idr: { last: "2397", name: "Cardano" },
    ton_idr: { last: "14567", name: "Toncoin" },
    pepe_idr: { last: "0.065073", name: "Pepe" },
    usdt_idr: { last: "18558", name: "Tether USDt" },
  },
  prices_24h: {
    btcidr: "806571000",
    ethidr: "24922000",
    solidr: "1057296",
    bnbidr: "7884200",
    xrpidr: "13791",
    dogeidr: "836",
    adaidr: "2269",
    tonidr: "14299",
    pepeidr: "0.05658",
    usdtidr: "18604",
  },
};

const SAMPLE_COINGECKO_SIMPLE = Object.fromEntries(
  CRYPTO_COINS.map((coin) => [
    coin.coingeckoId,
    {
      idr: coin.symbol === "PEPE" ? 0.064414 : coin.symbol === "BTC" ? 854_000_000 : 1_000_000,
      idr_24h_change: 5.5,
    },
  ]),
);

void test("real-time crypto feed prefers Indodax IDR, falls back to CoinGecko, and caches 20s", async () => {
  let calls = 0;
  const now = new Date("2026-12-07T01:00:00Z");

  const indodaxOverview = await getLiveCryptoMarketOverview({
    now,
    fetchFn: async (input) => {
      calls += 1;
      assert.ok(String(input).includes("indodax.com"));
      return new Response(JSON.stringify(SAMPLE_INDODAX_TICKERS), { status: 200 });
    },
  });

  assert.equal(indodaxOverview.source, "indodax");
  assert.equal(calls, 1);
  assert.equal(indodaxOverview.quotes.find((q) => q.symbol === "BTC")?.price, 862_609_000n);
  const pepe = indodaxOverview.quotes.find((q) => q.symbol === "PEPE");
  assert.ok(pepe);
  assert.equal(pepe.priceMicroIdr, 65_073n);
  assert.equal(formatCryptoPriceIdr(pepe.priceMicroIdr), "Rp 0,065073");

  // Dalam jendela 20 detik, cache melayani tanpa hit jaringan ulang
  const cachedOverview = await getLiveCryptoMarketOverview({
    now: new Date(now.getTime() + 10_000),
    fetchFn: async () => {
      calls += 1;
      throw new Error("should not call fetch inside 20s TTL");
    },
  });
  assert.equal(calls, 1);
  assert.equal(cachedOverview.quotes.find((q) => q.symbol === "BTC")?.price, 862_609_000n);

  // Setelah TTL lewat dan Indodax gagal, fallback otomatis ke CoinGecko
  resetCryptoLiveFeedForTests();
  const cgOverview = await getLiveCryptoMarketOverview({
    now,
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes("indodax.com")) {
        return new Response("down", { status: 503 });
      }
      assert.ok(url.includes("coingecko.com"));
      return new Response(JSON.stringify(SAMPLE_COINGECKO_SIMPLE), { status: 200 });
    },
  });
  assert.equal(cgOverview.source, "coingecko");
  assert.equal(cgOverview.quotes.find((q) => q.symbol === "BTC")?.price, 854_000_000n);
});

void test("parseCryptoAmountInput parses fractional decimals and IDR shorthands", () => {
  assert.deepEqual(parseCryptoAmountInput(["0.002"]), { mode: "units", unitsMicro: 200_000n });
  assert.deepEqual(parseCryptoAmountInput(["0,00005"]), { mode: "units", unitsMicro: 5_000n });
  assert.deepEqual(parseCryptoAmountInput(["500rb"]), { mode: "idr", amountIdr: 500_000n });
  assert.deepEqual(parseCryptoAmountInput(["rp", "250000"]), { mode: "idr", amountIdr: 250_000n });
  assert.deepEqual(parseCryptoAmountInput(["1.5jt"]), { mode: "idr", amountIdr: 1_500_000n });
  assert.equal(formatCryptoUnits(200_000n), "0.002");
  assert.equal(formatCryptoUnits(1n), "0.00000001");
});

void test("buy 0.002 BTC, reject < 100k, calculate Net Worth without BigInt crash, and fail cleanly when all exchanges fail", async () => {
  const harness = createInMemoryRpgHarness([
    buildMemberProfile({
      id: "p1",
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 50_000_000n,
    }),
  ]);
  const crypto = new CryptoMarketService(
    harness.profileRepo,
    harness.txRepo,
    harness.db,
    async () => {
      return new Response(JSON.stringify(SAMPLE_INDODAX_TICKERS), { status: 200 });
    },
  );
  const now = new Date("2026-12-07T02:00:00Z");

  // 0.0001 BTC (~86.260) ditolak karena < Rp 100.000
  await assert.rejects(
    () => crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "BTC", 0.0001, now),
    /Minimal transaksi beli kripto/,
  );

  // Beli 0.002 BTC @ 862.609.000 = 1.725.218 + 1% (17.252) = 1.742.470
  const buyRes = await crypto.buyCrypto("120@g.us", "6281@s.whatsapp.net", "BTC", 0.002, now);
  assert.equal(buyRes.units, 0.002);
  assert.equal(buyRes.grossMoney, 1_725_218n);
  assert.equal(buyRes.feeAmount, 17_252n);
  assert.equal(buyRes.totalMoney, 1_742_470n);

  const savedProfile = [...harness.profiles.values()][0];
  assert.ok(savedProfile);
  const nw = computeMemberNetWorthBreakdown(savedProfile, now, createNetWorthMarketSnapshot(now));
  assert.equal(nw.cryptoValue, 1_725_218n);

  // Saat cache kedaluwarsa (>30d) dan semua API error, transaksi ditolak bersih tanpa harga palsu
  const offlineCrypto = new CryptoMarketService(
    harness.profileRepo,
    harness.txRepo,
    harness.db,
    async () => {
      return new Response("upstream error", { status: 500 });
    },
  );
  await assert.rejects(
    () =>
      offlineCrypto.buyCrypto(
        "120@g.us",
        "6281@s.whatsapp.net",
        "ETH",
        0.1,
        new Date(now.getTime() + 45_000),
      ),
    /tidak dapat diperbarui/i,
  );
});

void test("Indodax Bid/Ask spread executes buy at Ask (sell) and sell at Bid (buy) without principal debt seizure", async () => {
  const spreadTickers = {
    tickers: {
      ...SAMPLE_INDODAX_TICKERS.tickers,
      btc_idr: { last: "862609000", buy: "860000000", sell: "865000000", name: "Bitcoin" },
    },
    prices_24h: SAMPLE_INDODAX_TICKERS.prices_24h,
  };
  const harness = createInMemoryRpgHarness([
    buildMemberProfile({
      id: "p2",
      groupJid: "120@g.us",
      userJid: "6282@s.whatsapp.net",
      moneyBalance: 50_000_000n,
    }),
  ]);
  const crypto = new CryptoMarketService(
    harness.profileRepo,
    harness.txRepo,
    harness.db,
    async () => new Response(JSON.stringify(spreadTickers), { status: 200 }),
  );
  const t0 = new Date("2026-12-07T03:00:00Z");
  const bought = await crypto.buyCrypto("120@g.us", "6282@s.whatsapp.net", "BTC", 0.002, t0);
  // Beli di Ask 865.000.000 * 0.002 = 1.730.000
  assert.equal(bought.grossMoney, 1_730_000n);
  const sold = await crypto.sellCrypto(
    "120@g.us",
    "6282@s.whatsapp.net",
    "BTC",
    "all",
    new Date(t0.getTime() + 25_000),
  );
  // Jual di Bid 860.000.000 * 0.002 = 1.720.000 - 1% (17.200) = 1.702.800
  assert.equal(sold.grossMoney, 1_720_000n);
  assert.equal(sold.totalMoney, 1_702_800n);
  assert.equal(sold.treasuryTax, 8_600n);
  assert.equal(sold.brokerFee, 8_600n);
});
