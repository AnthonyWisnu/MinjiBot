import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, GroupRedeemCode, TenantGroup } from "@prisma/client";

import { commandRouter } from "../src/commands";
import {
  CareerPrestigeService,
  careerPrestigeService,
} from "../src/services/rpg/careerPrestige.service";
import { INSURANCE_CATALOG } from "../src/services/rpg/careerPrestigeCatalog";
import { CryptoMarketService } from "../src/services/rpg/cryptoMarket.service";
import {
  BLACK_MARKET_CATALOG,
  BUFF_DURATION_MS,
  BUFF_MAX_STACK_MS,
  RaidFarmBuffBountyService,
  raidFarmBuffBountyService,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import { RpgExpansionService, rpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { GACHA_CARDS, GACHA_PULL_PRICE } from "../src/services/rpg/rpgExpansionCatalog";
import {
  MAX_DAILY_SHOP_CRATE_BUY,
  RpgInfiniteService,
  rpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  type MemberRpgState,
} from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

function createRpgTestDb(initialProfiles: Partial<GroupMemberProfile>[] = []) {
  const profiles = new Map<string, GroupMemberProfile>();
  const txNotes: string[] = [];
  let seq = 1;
  let treasuryBalance = 20_000_000_000_000n;

  for (const item of initialProfiles) {
    const built = buildMemberProfile({
      id: item.id ?? `prof_${String(seq++)}`,
      groupJid: item.groupJid ?? "120@g.us",
      userJid: item.userJid ?? "6281@s.whatsapp.net",
      moneyBalance: item.moneyBalance ?? 500_000_000n,
      bankBalance: item.bankBalance ?? 0n,
      totalMoneyEarned: item.totalMoneyEarned ?? 500_000_000n,
      level: item.level ?? 25,
      experience: item.experience ?? 20_000,
      ...item,
    });
    profiles.set(built.id, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    const built = buildMemberProfile({
      id: `prof_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 500_000_000n,
      totalMoneyEarned: 500_000_000n,
    });
    profiles.set(built.id, built);
    return Promise.resolve(built);
  };

  const findByGroupAndUser = (
    groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    return Promise.resolve(null);
  };

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    for (const k of ["experience", "pointsBalance", "limitBalance", "level"] as const) {
      const val = data[k] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.id, next);
    return next;
  };

  const tx = {
    groupMemberProfile: {
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) return Promise.resolve({ count: 0 });
        const cond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (cond?.gte !== undefined && found.moneyBalance < cond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(found);
      },
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(applyData(found, args.data));
      },
    },
    tenantGroup: {
      findUnique: () =>
        Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
        } as unknown as TenantGroup),
      update: (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          treasuryBalance = args.data.treasuryBalance;
        }
        return Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
        } as unknown as TenantGroup);
      },
    },
  };

  const txRepo = {
    create: (data: { note?: string }) => {
      if (data.note) txNotes.push(data.note);
      return Promise.resolve({});
    },
  };

  const db = {
    $transaction: async <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return { profiles, txNotes, findOrCreate, findByGroupAndUser, txRepo, db };
}

void test("Batch Black Market: .belibuff multi-item & .gunakan batch/all menghormati batas stack 6 jam", async () => {
  const harness = createRpgTestDb([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 200_000_000n,
    },
  ]);

  const service = new RaidFarmBuffBountyService(
    { findOrCreate: harness.findOrCreate, findByGroupAndUser: harness.findByGroupAndUser },
    harness.txRepo,
    { intBetween: (min) => min, chance: () => true },
    harness.db,
  );

  // Multi-item purchase merges duplicate keys cleanly
  const bought = await service.buyBlackMarketBuffBatch("120@g.us", "6281@s.whatsapp.net", [
    { buffId: "jamukuat", quantity: 8 },
    { buffId: "perisaibaja", quantity: 2 },
    { buffId: "jimatcuan", quantity: 2 },
  ]);
  assert.equal(bought.items.length, 3);
  const expectedCost = 4_500_000n * 8n + 5_000_000n * 2n + 6_000_000n * 2n;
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
    { findOrCreate: harness.findOrCreate, findByGroupAndUser: harness.findByGroupAndUser },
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
  assert.equal(buyRes.totalMoney, 220_000n * 4n + 500_000n * 2n + 2_500_000n * 2n);

  // 2. .shop sellall (default food) sells apel + steak while keeping potion, pet items, materials & crates intact
  const sellFoodRes = await service.shopSellAll("120@g.us", "6281@s.whatsapp.net", "food");
  assert.equal(sellFoodRes.totalQuantity, 5);
  assert.equal(sellFoodRes.totalMoney, 40_000n * 3n + 750_000n * 2n);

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

  // 4. .upgrade sword 3 upgrades Lv.1 -> Lv.4 atomically (materials 2+3+4 = 9x, money = (2+3+4)*3.5M)
  const upBatch = await service.upgradeToolBatch("120@g.us", "6281@s.whatsapp.net", "sword", 3);
  assert.equal(upBatch.oldLevel, 1);
  assert.equal(upBatch.newLevel, 4);
  assert.equal(upBatch.levelsGained, 3);
  assert.equal(upBatch.totalMoneySpent, (2n + 3n + 4n) * 3_500_000n);
  assert.equal(upBatch.durability, 100);

  // 5. .upgrade sword max climbs further as far as remaining money/materials allow (up to Lv.30 max)
  const upMax = await service.upgradeToolBatch("120@g.us", "6281@s.whatsapp.net", "sword", "max");
  assert.equal(upMax.oldLevel, 4);
  assert.ok(upMax.newLevel > 4 && upMax.newLevel <= 30);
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
    { findOrCreate: harness.findOrCreate, findByGroupAndUser: harness.findByGroupAndUser },
    harness.txRepo,
    {
      findByGroupAndCode: () => Promise.resolve(null),
      listByGroup: () => Promise.resolve([]),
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
    { findOrCreate: dupHarness.findOrCreate, findByGroupAndUser: dupHarness.findByGroupAndUser },
    dupHarness.txRepo,
    {
      findByGroupAndCode: () => Promise.resolve(null),
      listByGroup: () => Promise.resolve([]),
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

void test("Batch commands di commandRouter mem-parsing argumen multi-item dan batch dengan benar", async () => {
  const replies: string[] = [];
  const origBuyBuffBatch =
    raidFarmBuffBountyService.buyBlackMarketBuffBatch.bind(raidFarmBuffBountyService);
  const origUseBuffBatch =
    raidFarmBuffBountyService.useBlackMarketBuffBatch.bind(raidFarmBuffBountyService);
  const origShopBuyBatch = rpgInfiniteService.shopBuyBatch.bind(rpgInfiniteService);
  const origShopSellAll = rpgInfiniteService.shopSellAll.bind(rpgInfiniteService);
  const origCraftBatch = rpgInfiniteService.craftToolsBatch.bind(rpgInfiniteService);
  const origUpgradeBatch = rpgInfiniteService.upgradeToolBatch.bind(rpgInfiniteService);
  const origGachaBatch = rpgExpansionService.pullGachaCardBatch.bind(rpgExpansionService);
  const origBuyAllIns = careerPrestigeService.buyAllInsurances.bind(careerPrestigeService);

  let recordedBuffBuy: unknown[] = [];
  let recordedUseArgs: unknown[] = [];
  let recordedShopBuy: unknown[] = [];
  let recordedSellAllScope: unknown = null;
  let recordedCraftTarget: unknown = null;
  let recordedUpgradeArgs: unknown[] = [];
  let recordedGachaCount = 0;
  let calledAllIns = false;

  raidFarmBuffBountyService.buyBlackMarketBuffBatch = (_g, _u, reqs) => {
    recordedBuffBuy = [...reqs];
    return Promise.resolve({
      items: reqs.map((r) => ({
        spec: BLACK_MARKET_CATALOG.find((b) => b.id === r.buffId) ?? BLACK_MARKET_CATALOG[0],
        quantity: r.quantity,
        subtotalCost: 5_000_000n,
        ownedAfter: r.quantity,
      })),
      totalCost: 20_000_000n,
      currentMoney: 80_000_000n,
    });
  };
  raidFarmBuffBountyService.useBlackMarketBuffBatch = (_g, _u, target, count) => {
    recordedUseArgs = [target, count];
    return Promise.resolve({
      activated: [
        {
          spec: BLACK_MARKET_CATALOG[0],
          usedCount: 2,
          remainingOwned: 0,
          activeRemainingMs: 7_200_000,
          reachedCap: false,
        },
      ],
      skippedMaxed: [],
    });
  };
  rpgInfiniteService.shopBuyBatch = (_g, _u, reqs) => {
    recordedShopBuy = [...reqs];
    return Promise.resolve({
      items: reqs.map((r) => ({
        itemId: r.itemId,
        itemLabel: r.itemId,
        quantity: r.quantity,
        subtotalMoney: 500_000n,
        remainingQty: r.quantity,
      })),
      totalMoney: 2_000_000n,
      currentMoney: 98_000_000n,
    });
  };
  rpgInfiniteService.shopSellAll = (_g, _u, scope) => {
    recordedSellAllScope = scope;
    return Promise.resolve({
      scope: scope ?? "food",
      itemsSold: [
        { itemId: "steak", itemLabel: "Steak Wagyu A5", quantity: 2, subtotalMoney: 1_500_000n },
      ],
      totalQuantity: 2,
      totalMoney: 1_500_000n,
      currentMoney: 99_500_000n,
    });
  };
  rpgInfiniteService.craftToolsBatch = (_g, _u, target) => {
    recordedCraftTarget = target;
    return Promise.resolve({
      crafted: [{ toolId: "armor", toolLabel: "Armor Zirah", newLevel: 1, moneySpent: 3_500_000n }],
      totalMoneySpent: 3_500_000n,
      materialsUsed: { batu: 4, besi: 4 },
      xpGained: 120,
      currentMoney: 96_000_000n,
    });
  };
  rpgInfiniteService.upgradeToolBatch = (_g, _u, tool, steps) => {
    recordedUpgradeArgs = [tool, steps];
    return Promise.resolve({
      toolId: tool,
      toolLabel: "Pedang",
      oldLevel: 4,
      newLevel: 10,
      levelsGained: 6,
      durability: 100,
      totalMoneySpent: 50_000_000n,
      materialsUsed: { besi: 20, emas: 10 },
      xpGained: 1_500,
      stoppedReason: "max_level",
      currentMoney: 46_000_000n,
    });
  };
  rpgExpansionService.pullGachaCardBatch = (_g, _u, count) => {
    recordedGachaCount = count ?? 1;
    const firstCard = GACHA_CARDS[0];
    if (!firstCard) throw new Error("Missing card catalog");
    const pull = {
      card: firstCard,
      isNew: true,
      ownedCopies: 1,
      cashback: 0n,
    };
    return Promise.resolve({
      pulls: [pull],
      featuredPull: pull,
      count: recordedGachaCount,
      totalCost: 30_000_000n,
      totalCashback: 0n,
      netDelta: -30_000_000n,
      xpAwarded: 240,
      uniqueOwned: 1,
      totalCatalog: GACHA_CARDS.length,
      currentMoney: 70_000_000n,
    });
  };
  careerPrestigeService.buyAllInsurances = () => {
    calledAllIns = true;
    const nowMs = Date.now() + 86_400_000;
    return Promise.resolve({
      specs: [...INSURANCE_CATALOG],
      totalCost: 50_000_000n,
      expiresAtByType: { brankas: nowMs, bpjs: nowMs, pengacara: nowMs },
      currentMoney: 50_000_000n,
    });
  };

  try {
    const run = (commandName: string, args: string[]) =>
      commandRouter.handle(
        buildCommandContext({
          commandName,
          args,
          argsText: args.join(" "),
          isGroup: true,
          tenantGroup: buildTenantGroup({ groupJid: "120@g.us" }),
          reply: (text) => {
            replies.push(text);
            return Promise.resolve();
          },
        }),
      );

    await run("belibuff", ["all", "2"]);
    assert.equal(recordedBuffBuy.length, 4);

    await run("belibuff", ["jamukuat", "3", "perisaibaja", "2"]);
    assert.deepEqual(recordedBuffBuy, [
      { buffId: "jamukuat", quantity: 3 },
      { buffId: "perisaibaja", quantity: 2 },
    ]);

    await run("gunakan", ["all", "all"]);
    assert.deepEqual(recordedUseArgs, ["all", "all"]);

    await run("shop", ["buy", "kayu", "10", "besi", "5"]);
    assert.deepEqual(recordedShopBuy, [
      { itemId: "kayu", quantity: 10 },
      { itemId: "besi", quantity: 5 },
    ]);

    await run("shop", ["sellall"]);
    assert.equal(recordedSellAllScope, "food");

    await run("craft", ["all"]);
    assert.equal(recordedCraftTarget, "all");

    await run("upgrade", ["sword", "max"]);
    assert.deepEqual(recordedUpgradeArgs, ["sword", "max"]);

    await run("gachakartu", ["3"]);
    assert.equal(recordedGachaCount, 3);

    await run("beliasuransi", ["all"]);
    assert.equal(calledAllIns, true);
    assert.ok(
      replies.some(
        (r) => r.includes("BELI PAKET BLACK MARKET") || r.includes("SEMUA POLIS ASURANSI AKTIF"),
      ),
    );
  } finally {
    raidFarmBuffBountyService.buyBlackMarketBuffBatch = origBuyBuffBatch;
    raidFarmBuffBountyService.useBlackMarketBuffBatch = origUseBuffBatch;
    rpgInfiniteService.shopBuyBatch = origShopBuyBatch;
    rpgInfiniteService.shopSellAll = origShopSellAll;
    rpgInfiniteService.craftToolsBatch = origCraftBatch;
    rpgInfiniteService.upgradeToolBatch = origUpgradeBatch;
    rpgExpansionService.pullGachaCardBatch = origGachaBatch;
    careerPrestigeService.buyAllInsurances = origBuyAllIns;
  }
});
