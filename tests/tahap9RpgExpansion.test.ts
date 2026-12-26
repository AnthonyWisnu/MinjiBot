import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { commandRouter } from "../src/commands";
import { LiveCryptoService } from "../src/services/info/liveCrypto.service";
import { gachaCardService } from "../src/services/media/gachaCard.service";
import { GACHA_CARDS, GACHA_PULL_PRICE, MAX_PROPERTY_TRADE_QTY, PROPERTY_CATALOG, PROPERTY_MAP, PROPERTY_MAX_ACCUMULATION_HOURS } from "../src/services/rpg/rpgExpansionCatalog";
import { parseRpgState, serializeRpgState, createDefaultRpgState } from "../src/services/rpg/rpgState";
import { createInMemoryHarness } from "./helpers/rpgExpansion.fixture";

void test("Tahap 9: all 21 expansion commands & aliases are registered in commandRouter", () => {
  const expected = [
    "misi",
    "quest",
    "klaimmisi",
    "achievement",
    "lencana",
    "properti",
    "beliproperti",
    "jualproperti",
    "panen",
    "collect",
    "gaji",
    "deposito",
    "depo",
    "cairdeposito",
    "saham",
    "belisaham",
    "jualsaham",
    "dividensaham",
    "portofolio",
    "hargakripto",
    "gachakartu",
    "pullcard",
    "koleksi",
    "trade",
    "barter",
    "buatkode",
    "redeem",
    "listkode",
  ];
  for (const cmd of expected) {
    assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar`);
  }
});

void test("Tahap 9: Daily Quest completion, claim, and double-claim guard", async () => {
  const now = new Date("2026-11-28T05:00:00.000Z"); // 12:00 WIB
  const baseState = createDefaultRpgState();
  baseState.cooldowns.kerja = now.getTime() - 60_000;
  baseState.cooldowns.nambang = now.getTime() - 30_000;

  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 10_000_000n,
      limitBalance: 10,
      lastDailyClaimAt: now,
      lastActiveAt: now,
      messageCount: 12,
      rpgState: serializeRpgState(baseState) as never,
    },
  ]);

  const overview = await service.getDailyQuests("120@g.us", "6281@s.whatsapp.net", now);
  assert.equal(overview.claimableCount, 4);

  const claimed = await service.claimDailyQuests("120@g.us", "6281@s.whatsapp.net", now);
  assert.equal(claimed.claimedQuests.length, 4);
  assert.equal(claimed.totalMoney, 180_000n);
  assert.equal(claimed.totalLimit, 2);
  assert.equal(claimed.currentLimit, 12);

  await assert.rejects(
    () => service.claimDailyQuests("120@g.us", "6281@s.whatsapp.net", now),
    /sudah kamu klaim/,
  );
});

void test("Tahap 9: Properties buy, passive harvest after 6 hours, and 65% sell refund", async () => {
  const t0 = new Date("2026-11-28T01:00:00.000Z");
  const t6h = new Date(t0.getTime() + 6 * 60 * 60 * 1000);
  const { service } = createInMemoryHarness([
    { groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 200_000_000n },
  ]);

  const warung = PROPERTY_MAP.get("warung");
  assert.ok(warung);

  const bought = await service.buyProperty("120@g.us", "6281@s.whatsapp.net", "warung", 2, t0);
  assert.equal(bought.ownedAfter, 2);
  assert.equal(bought.totalMoney, warung.price * 2n);

  // Lv.1 cannot buy Lv.190 Pulau Resort
  await assert.rejects(
    () => service.buyProperty("120@g.us", "6281@s.whatsapp.net", "pulau", 1, t0),
    /Level 190/,
  );

  // Immediately harvesting before 20 min should be rejected
  await assert.rejects(
    () => service.harvestProperties("120@g.us", "6281@s.whatsapp.net", new Date(t0.getTime() + 60_000)),
    /belum siap dipanen/,
  );

  // After 6 hours: 2 warung * incomePerHour * 6 jam, -5% upkeep
  const harvested = await service.harvestProperties("120@g.us", "6281@s.whatsapp.net", t6h);
  const expectedGross = warung.incomePerHour * 12n;
  const expectedTax = (expectedGross * BigInt(warung.upkeepPercent)) / 100n;
  assert.equal(harvested.grossMoney, expectedGross);
  assert.equal(harvested.operationalTax, expectedTax);
  assert.equal(harvested.harvestedMoney, expectedGross - expectedTax);

  const sold = await service.sellProperty("120@g.us", "6281@s.whatsapp.net", "warung", 1, new Date(t6h.getTime() + 6 * 60 * 60_000 + 60_000));
  assert.equal(sold.ownedAfter, 1);
  assert.equal(sold.totalMoney, (warung.price * 65n) / 100n);
});

void test("Tahap 9: Rank Salary, Deposito interest, and IDX Stock buy/sell/portfolio", async () => {
  const day1 = new Date("2026-11-28T03:00:00.000Z");
  const day4 = new Date(day1.getTime() + 3 * 24 * 60 * 60 * 1000);
  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 500_000_000n,
      experience: 20_000, // Epic rank (17.150 - 35.149 XP)
    },
  ]);

  // Salary for Epic = Rp 280rb + 1 Limit
  const sal = await service.claimSalary("120@g.us", "6281@s.whatsapp.net", day1);
  assert.equal(sal.rank, "Epic");
  assert.equal(sal.money, 280_000n);
  assert.equal(sal.limit, 1);
  await assert.rejects(
    () => service.claimSalary("120@g.us", "6281@s.whatsapp.net", day1),
    /sudah diambil/,
  );

  // Deposito Rp 100jt for 3 days @ 1.5%/day = +4.5jt interest, matang tanpa penalti (>=3 hari lock)
  await service.openDeposito("120@g.us", "6281@s.whatsapp.net", 100_000_000n, day1);
  const depOut = await service.withdrawDeposito("120@g.us", "6281@s.whatsapp.net", day4);
  assert.equal(depOut.daysHeld, 3);
  assert.equal(depOut.interest, 4_500_000n);
  assert.equal(depOut.earlyPenalty, 0n);
  assert.equal(depOut.totalReceived, 104_500_000n);

  // Stocks buy & sell (after T+2h settlement)
  const buyRes = await service.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 5, day4);
  assert.equal(buyRes.remainingLots, 5);
  const pf = await service.getFullPortfolio("120@g.us", "6281@s.whatsapp.net", day4);
  assert.equal(pf.stocks.length, 1);
  assert.ok(pf.netWorth > 0n);

  const day4Settled = new Date(day4.getTime() + 125 * 60_000);
  const sellRes = await service.sellStock("120@g.us", "6281@s.whatsapp.net", "BBCA", "all", day4Settled);
  assert.equal(sellRes.remainingLots, 0);
});

void test("Tahap 9: Gacha Card pull, Sharp 600x840 PNG rendering, Achievements, Trade, and Redeem", async () => {
  const { service, profiles } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 300_000_000n,
      level: 15,
      messageCount: 150,
    },
    {
      groupJid: "120@g.us",
      userJid: "6282@s.whatsapp.net",
      level: 15,
      messageCount: 50,
      moneyBalance: 10_000_000n,
    },
    {
      groupJid: "120@g.us",
      userJid: "6283@s.whatsapp.net",
      level: 15,
      messageCount: 50,
      moneyBalance: 10_000_000n,
    },
  ]);

  // Pull guaranteed UR (randomValue = 0.01)
  const pull = await service.pullGachaCard("120@g.us", "6281@s.whatsapp.net", 0.01);
  assert.equal(pull.card.rarity, "UR");
  assert.equal(pull.isNew, true);
  assert.equal(pull.cost, GACHA_PULL_PRICE);

  // Visual card renders valid 600x840 PNG via Sharp
  const pngBuffer = await gachaCardService.renderCard({
    card: pull.card,
    ownerLabel: "Sultan Minji",
    isNew: true,
    ownedCopies: 1,
  });
  const meta = await sharp(pngBuffer).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.width, 600);
  assert.equal(meta.height, 840);

  // Achievements should unlock jutawan, petualang, raja_kartu_ur, aktif_grup
  const ach = await service.getAchievements("120@g.us", "6281@s.whatsapp.net");
  const unlockedIds = new Set(ach.unlocked.map((a) => a.id));
  assert.ok(unlockedIds.has("jutawan"));
  assert.ok(unlockedIds.has("petualang"));
  assert.ok(unlockedIds.has("raja_kartu_ur"));
  assert.ok(unlockedIds.has("aktif_grup"));
  assert.ok(ach.bonusLimit > 0);

  // Trade the UR card by serial number to 6282
  const tradeRes = await service.tradeItem(
    "120@g.us",
    "6281@s.whatsapp.net",
    "6282@s.whatsapp.net",
    pull.card.serial,
    1,
  );
  assert.equal(tradeRes.itemType, "card");
  assert.equal(tradeRes.senderRemaining, 0);
  assert.equal(tradeRes.recipientTotal, 1);

  // Verify rpgState persistence roundtrip
  const recipientProf = Array.from(profiles.values()).find(
    (p) => p.userJid === "6282@s.whatsapp.net",
  );
  assert.ok(recipientProf);
  const parsedState = parseRpgState(recipientProf.rpgState);
  assert.equal(parsedState.cards[pull.card.id], 1);

  // Redeem code creation, claim, and double-claim prevention
  await service.createRedeemCode("120@g.us", "6281@s.whatsapp.net", "SULTAN99", 10, 50_000_000n, 1);
  const redeemed = await service.redeemCode("120@g.us", "6282@s.whatsapp.net", "sultan99");
  assert.equal(redeemed.rewardLimit, 10);
  assert.equal(redeemed.rewardMoney, 50_000_000n);
  assert.equal(redeemed.claimsUsed, 1);

  await assert.rejects(
    () => service.redeemCode("120@g.us", "6282@s.whatsapp.net", "SULTAN99"),
    /sudah pernah mengklaim/,
  );
  await assert.rejects(
    () => service.redeemCode("120@g.us", "6281@s.whatsapp.net", "SULTAN99"),
    /tidak bisa mengklaim kodenya sendiri/,
  );
  await assert.rejects(
    () => service.redeemCode("120@g.us", "6283@s.whatsapp.net", "SULTAN99"),
    /Kuota klaim.*habis/,
  );
  assert.equal(GACHA_CARDS.length, 20);
});

void test("Tahap 9: LiveCryptoService fetches CoinGecko prices and caches for 60s", async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          bitcoin: { idr: 1_550_000_000, usd: 96500, usd_24h_change: 2.34 },
        }),
    };
  }) as unknown as typeof fetch;

  const svc = new LiveCryptoService(mockFetch);
  const first = await svc.getPrices("btc");
  const second = await svc.getPrices("btc");

  assert.equal(calls, 1);
  assert.equal(first.length, 1);
  assert.equal(first[0]?.symbol, "BTC");
  assert.equal(first[0]?.idr, 1_550_000_000);
  assert.equal(second[0]?.usd, 96500);
});

void test("Property Rebalance: 9 tiers (incl. Kota Lv.230), 72h stacking, progressive ROI (8-12.5d BEP), batch 10 & max buy/sell", async () => {
  assert.equal(PROPERTY_CATALOG.length, 9);
  assert.equal(MAX_PROPERTY_TRADE_QTY, 10);
  assert.equal(PROPERTY_MAX_ACCUMULATION_HOURS, 72);

  let totalUnits = 0;
  let totalModal = 0n;
  let prevNetDailyRoi = 0;
  for (const spec of PROPERTY_CATALOG) {
    totalUnits += spec.maxOwned;
    totalModal += spec.price * BigInt(spec.maxOwned);
    const dailyGross = spec.incomePerHour * 24n;
    const dailyNet = (dailyGross * BigInt(100 - spec.upkeepPercent)) / 100n;
    const netBepDays = Number(spec.price) / Number(dailyNet);
    const netDailyRoi = Number(dailyNet) / Number(spec.price);
    assert.ok(
      netBepDays >= 8 && netBepDays <= 12.5,
      `${spec.id} net BEP ${netBepDays.toFixed(2)}d harus antara 8-12.5 hari`,
    );
    assert.ok(
      netDailyRoi > prevNetDailyRoi,
      `${spec.id} net ROI ${(netDailyRoi * 100).toFixed(2)}% harus naik progresif dari tier sebelumnya ${(prevNetDailyRoi * 100).toFixed(2)}%`,
    );
    prevNetDailyRoi = netDailyRoi;
  }
  assert.equal(totalUnits, 30);
  assert.equal(totalModal, 1_615_000_000n);

  const kota = PROPERTY_MAP.get("kota");
  assert.ok(kota);
  assert.equal(kota.minLevel, 230);
  assert.equal(kota.maxOwned, 1);

  const t0 = new Date("2026-11-30T01:00:00.000Z");
  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      level: 450,
      moneyBalance: 1_000_000_000_000n,
    },
  ]);

  // Beli 10 warung sekaligus lewat parameter "max"
  const buyMaxWarung = await service.buyProperty("120@g.us", "6281@s.whatsapp.net", "warung", "max", t0);
  assert.equal(buyMaxWarung.quantity, 10);
  assert.equal(buyMaxWarung.ownedAfter, 10);

  // Jual semua warung sekaligus lewat "max" (lewat 6 jam anti-flip)
  const sellMaxWarung = await service.sellProperty("120@g.us", "6281@s.whatsapp.net", "warung", "max", new Date(t0.getTime() + 6 * 60 * 60_000 + 60_000));
  assert.equal(sellMaxWarung.quantity, 10);
  assert.equal(sellMaxWarung.ownedAfter, 0);

  // Lv.450 dapat membeli Kota Mandiri Pribadi maks 1 unit
  const buyKota = await service.buyProperty("120@g.us", "6281@s.whatsapp.net", "kota", "max", t0);
  assert.equal(buyKota.quantity, 1);
  assert.equal(buyKota.ownedAfter, 1);
});
