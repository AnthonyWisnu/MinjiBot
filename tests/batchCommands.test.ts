import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { careerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { INSURANCE_CATALOG } from "../src/services/rpg/careerPrestigeCatalog";
import { BLACK_MARKET_CATALOG, raidFarmBuffBountyService } from "../src/services/rpg/raidFarmBuffBounty.service";
import { rpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { GACHA_CARDS } from "../src/services/rpg/rpgExpansionCatalog";
import { rpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { buildCommandContext, buildTenantGroup } from "./helpers/factories";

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

  const defaultBuff = BLACK_MARKET_CATALOG[0];
  assert.ok(defaultBuff);

  raidFarmBuffBountyService.buyBlackMarketBuffBatch = (_g, _u, reqs) => {
    recordedBuffBuy = [...reqs];
    return Promise.resolve({
      items: reqs.map((r) => ({
        spec: BLACK_MARKET_CATALOG.find((b) => b.id === r.buffId) ?? defaultBuff,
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
          spec: defaultBuff,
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
