import assert from "node:assert/strict";
import test from "node:test";
import type { GroupRedeemCode } from "@prisma/client";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { INSURANCE_CATALOG } from "../src/services/rpg/careerPrestigeCatalog";
import { CryptoMarketService } from "../src/services/rpg/cryptoMarket.service";
import { BLACK_MARKET_CATALOG, BUFF_DURATION_MS, BUFF_MAX_STACK_MS, RaidFarmBuffBountyService } from "../src/services/rpg/raidFarmBuffBounty.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import {
  clearFlashWeatherCacheForTests,
  setCachedFlashWeatherSection,
} from "../src/services/group/groupFlashEvent.cache";
import { GACHA_CARDS, GACHA_PULL_PRICE } from "../src/services/rpg/rpgExpansionCatalog";
import { MAX_DAILY_SHOP_CRATE_BUY, RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { createDefaultRpgState, parseRpgState, serializeRpgState, type MemberRpgState } from "../src/services/rpg/rpgState";
import { createRpgTestDb } from "./helpers/batchRpg.fixture";

void test("Batch Black Market: .belibuff multi-item & .gunakan batch/all menghormati batas stack 6 jam", async () => {
  const harness = createRpgTestDb([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 200_000_000n,
    },
  ]);

  const service = new RaidFarmBuffBountyService(
    harness,
    harness.txRepo,
    { intBetween: (min) => min, chance: () => true },
    harness.db,
  );

  // Multi-item purchase merges duplicate keys cleanly (pin non-discount weather so test is clock-independent)
  const nowWall = Date.now();
  setCachedFlashWeatherSection("120@g.us", {
    active: {
      groupJid: "120@g.us",
      type: "hujan_subur",
      label: "Hujan Subur",
      emoji: "🌧️",
      effectDesc: "test",
      triggeredBy: "manual",
      actorJid: "6281@s.whatsapp.net",
      startedAt: nowWall,
      endsAt: nowWall + 60_000,
    },
    nextAutoEligibleAt: nowWall + 86_400_000,
    lastManualTriggerAt: nowWall,
  });
  let bought;
  try {
    bought = await service.buyBlackMarketBuffBatch("120@g.us", "6281@s.whatsapp.net", [
      { buffId: "jamukuat", quantity: 8 },
      { buffId: "perisaibaja", quantity: 2 },
      { buffId: "jimatcuan", quantity: 2 },
    ]);
  } finally {
    clearFlashWeatherCacheForTests();
  }
  assert.equal(bought.items.length, 3);
  const expectedCost = 450_000n * 8n + 500_000n * 2n + 600_000n * 2n;
  assert.equal(bought.totalCost, expectedCost);

  const nowMs = 1_700_000_000_000;
  // Use "all" on jamukuat (owned 8): stops cleanly at 6h cap (6 bottles) and leaves 2 unused
  const jamuRes = await service.useBlackMarketBuffBatch(
    "120@g.us",
    "6281@s.whatsapp.net",
    "jamukuat",
    "all",
    nowMs,
  );
  assert.equal(jamuRes.activated.length, 1);
  const firstActivated = jamuRes.activated[0];
  assert.ok(firstActivated);
  assert.equal(firstActivated.usedCount, 6);
  assert.equal(firstActivated.remainingOwned, 2);
  assert.equal(firstActivated.activeRemainingMs, BUFF_MAX_STACK_MS);
  assert.equal(firstActivated.reachedCap, true);

  // Using another single jamukuat while already maxed at 6h rejects cleanly without burning stock
  await assert.rejects(
    () => service.useBlackMarketBuffBatch("120@g.us", "6281@s.whatsapp.net", "jamukuat", 1, nowMs),
    /maksimal/i,
  );

  // .gunakan all activates remaining non-maxed buff types (perisaibaja & jimatcuan) and skips maxed jamukuat
  const allRes = await service.useBlackMarketBuffBatch(
    "120@g.us",
    "6281@s.whatsapp.net",
    "all",
    1,
    nowMs,
  );
  assert.equal(allRes.activated.length, 2);
  assert.equal(allRes.skippedMaxed.length, 1);
  assert.equal(allRes.skippedMaxed[0]?.id, "jamukuat");
  for (const act of allRes.activated) {
    assert.equal(act.usedCount, 1);
    assert.equal(act.activeRemainingMs, BUFF_DURATION_MS);
  }
  assert.equal(BLACK_MARKET_CATALOG.length, 4);
});

void test("Batch Shop, Craft All & Upgrade Batch: multi-item buy, kuota peti, sellall aman, craft all & upgrade max", async () => {
  const initState: MemberRpgState = createDefaultRpgState();
  initState.items = {
    kayu: 50,
    batu: 50,
    besi: 50,
    emas: 30,
    potion: 5,
    makananpet: 10,
    ramuanpet: 4,
    apel: 3,
    steak: 2,
  };
  initState.crates.common = 2;
  initState.tools.sword = { level: 1, durability: 40 };

  const harness = createRpgTestDb([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 150_000_000n,
      rpgState: serializeRpgState(initState),
    },
  ]);

  const service = new RpgInfiniteService(
    harness,
    harness.txRepo,
    { intBetween: (min) => min, chance: () => true },
    harness.db,
  );

  // 1. Multi-item shop buy + combined crate quota guard
  await assert.rejects(
    () =>
      service.shopBuyBatch("120@g.us", "6281@s.whatsapp.net", [
        { itemId: "common", quantity: 3 },
        { itemId: "uncommon", quantity: 3 },
      ]),
    new RegExp(String(MAX_DAILY_SHOP_CRATE_BUY)),
  );

  const buyRes = await service.shopBuyBatch("120@g.us", "6281@s.whatsapp.net", [
    { itemId: "kayu", quantity: 4 },
    { itemId: "besi", quantity: 2 },
    { itemId: "common", quantity: 2 },
  ]);
  assert.equal(buyRes.items.length, 3);
  assert.equal(buyRes.totalMoney, 22_000n * 4n + 50_000n * 2n + 250_000n * 2n);

  // 2. .shop sellall (default food) sells apel + steak while keeping potion, pet items, materials & crates intact
  const sellFoodRes = await service.shopSellAll("120@g.us", "6281@s.whatsapp.net", "food");
  assert.equal(sellFoodRes.totalQuantity, 5);
  assert.equal(sellFoodRes.totalMoney, 4_000n * 3n + 75_000n * 2n);

  const afterFoodState = parseRpgState(
    (await harness.findByGroupAndUser("120@g.us", "6281@s.whatsapp.net"))?.rpgState,
  );
  assert.equal(afterFoodState.items.apel ?? 0, 0);
  assert.equal(afterFoodState.items.steak ?? 0, 0);
  assert.equal(afterFoodState.items.potion, 5);
  assert.equal(afterFoodState.items.makananpet, 10);
  assert.equal(afterFoodState.items.ramuanpet, 4);
  assert.equal(afterFoodState.crates.common, 4);

  // 3. .craft all crafts the 3 missing tools (armor, pickaxe, fishingrod) without touching existing sword
  const craftAllRes = await service.craftToolsBatch("120@g.us", "6281@s.whatsapp.net", "all");
  assert.equal(craftAllRes.crafted.length, 3);
  assert.deepEqual(
    craftAllRes.crafted.map((c) => c.toolId),
    ["armor", "pickaxe", "fishingrod"],
  );
  assert.equal(craftAllRes.xpGained, 360);

  // 4. .upgrade sword 3 upgrades Lv.1 -> Lv.4 atomically (V3 base 18k/lv -> (2+3+4)*18k)
  const upBatch = await service.upgradeToolBatch("120@g.us", "6281@s.whatsapp.net", "sword", 3);
  assert.equal(upBatch.oldLevel, 1);
  assert.equal(upBatch.newLevel, 4);
  assert.equal(upBatch.levelsGained, 3);
  assert.equal(upBatch.totalMoneySpent, (2n + 3n + 4n) * 18_000n);
  assert.equal(upBatch.durability, 100);

  // 5. .upgrade sword max climbs further as far as remaining money/materials allow (up to Lv.50 max)
  const upMax = await service.upgradeToolBatch("120@g.us", "6281@s.whatsapp.net", "sword", "max");
  assert.equal(upMax.oldLevel, 4);
  assert.ok(upMax.newLevel > 4 && upMax.newLevel <= 50);
});

void test("Batch Gacha Kartu (.gachakartu [1-10]) & Asuransi All (.beliasuransi all)", async () => {
  const harness = createRpgTestDb([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 250_000_000n,
    },
  ]);

  const expansion = new RpgExpansionService(
    harness,
    harness.txRepo,
    {
      findByGroupAndCode: () => Promise.resolve(null),
      listByGroup: () => Promise.resolve([]),
      updateClaimedBy: async () => { throw Error("Kode redeem di luar skenario uji"); },
      create: (data) => Promise.resolve(data as unknown as GroupRedeemCode),
    },
    new CryptoMarketService(),
    harness.db,
  );

  // 1. Pull 3 fresh cards (UR, SR, R): picks highest rarity (UR) as featuredPull
  const pulls = await expansion.pullGachaCardBatch(
    "120@g.us",
    "6281@s.whatsapp.net",
    3,
    [0.001, 0.2, 0.7],
  );
  assert.equal(pulls.count, 3);
  assert.equal(pulls.totalCost, GACHA_PULL_PRICE * 3n);
  assert.equal(pulls.xpAwarded, 240);
  assert.equal(pulls.featuredPull.card.rarity, "UR");
  assert.equal(
    pulls.pulls.every((p) => p.isNew),
    true,
  );

  // 2. Pre-seed all UR cards so subsequent 0.001 pulls deterministically trigger duplicate cashback
  const urIds = GACHA_CARDS.filter((c) => c.rarity === "UR").map((c) => c.id);
  const seededState = createDefaultRpgState();
  for (const id of urIds) seededState.cards[id] = 1;
  const dupHarness = createRpgTestDb([
    {
      groupJid: "120@g.us",
      userJid: "6282@s.whatsapp.net",
      moneyBalance: 100_000_000n,
      rpgState: serializeRpgState(seededState),
    },
  ]);
  const dupExpansion = new RpgExpansionService(
    dupHarness,
    dupHarness.txRepo,
    {
      findByGroupAndCode: () => Promise.resolve(null),
      listByGroup: () => Promise.resolve([]),
      updateClaimedBy: async () => { throw Error("Kode redeem di luar skenario uji"); },
      create: (data) => Promise.resolve(data as unknown as GroupRedeemCode),
    },
    new CryptoMarketService(),
    dupHarness.db,
  );
  const dupPulls = await dupExpansion.pullGachaCardBatch(
    "120@g.us",
    "6282@s.whatsapp.net",
    2,
    [0.001, 0.001],
  );
  assert.equal(
    dupPulls.pulls.every((p) => !p.isNew),
    true,
  );
  assert.ok(dupPulls.totalCashback > 0n);

  await assert.rejects(
    () => expansion.pullGachaCardBatch("120@g.us", "6281@s.whatsapp.net", 11),
    /1 sampai 10/,
  );

  const career = new CareerPrestigeService(
    {
      findOrCreate: harness.findOrCreate,
      getPositionByWealth: () => Promise.resolve(1),
    },
    harness.txRepo,
    expansion,
    harness.db,
  );

  const now = new Date(1_700_000_000_000);
  const insAll = await career.buyAllInsurances("120@g.us", "6281@s.whatsapp.net", now);
  const expectedInsCost = INSURANCE_CATALOG.reduce((sum, s) => sum + s.price, 0n);
  assert.equal(insAll.specs.length, 3);
  assert.equal(insAll.totalCost, expectedInsCost);
  for (const spec of INSURANCE_CATALOG) {
    assert.equal(insAll.expiresAtByType[spec.id], now.getTime() + spec.durationMs);
  }
});
