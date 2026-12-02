import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { FLASH_WEATHER_MANUAL_COST, FLASH_WEATHER_MANUAL_DURATION_MS, FLASH_WEATHER_MAX_INTERVAL_MS, FLASH_WEATHER_MIN_INTERVAL_MS, FlashWeatherService, flashWeatherService } from "../src/services/group/flashWeather.service";
import { clearFlashWeatherCacheForTests, isFlashWeatherActive, setCachedFlashWeatherSection, type ActiveFlashWeather } from "../src/services/group/groupFlashEvent.cache";
import { menuService } from "../src/services/menu/menu.service";
import { BLACK_MARKET_CATALOG, RaidFarmBuffBountyService } from "../src/services/rpg/raidFarmBuffBounty.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { SHOP_ITEM_MAP } from "../src/services/rpg/rpgCatalog";
import { RpgInfiniteService, rpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withFarm, withHp, withItemsDelta, withPetState, withToolState, withUgdUntil, withUpdatedCooldown } from "../src/services/rpg/rpgState";
import { buildCommandContext } from "./helpers/factories";
import { GROUP_JID, USER_A, createFase3Harness } from "./helpers/alchemyWeather.fixture";

void test("Fase 3 Lab Alkemis (.racik & .pakai): craft eksklusif, sellall guard, elixir/kapsulpet/jampasir, dan Batu Tempa .enchant", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-02T05:00:00Z") });
  clearFlashWeatherCacheForTests();
  try {
    // 1. Item alkemis hasil racik tidak dijual di .shop (kecuali batutempa dibatasi katup 1/hr)
    for (const id of ["elixir", "kapsulpet", "jampasir"] as const) {
      const spec = SHOP_ITEM_MAP.get(id);
      assert.ok(spec);
      assert.equal(spec.category, "alchemy");
      assert.equal(spec.buyPrice, null);
    }
    assert.equal(SHOP_ITEM_MAP.get("batutempa")?.buyPrice, 1_500_000n);

    const nowMs = 1_760_500_000_000;
    let initState = withToolState(createDefaultRpgState(), "sword", { level: 22, durability: 100 });
    initState = withPetState(initState, "phonix", { level: 5, exp: 0, hunger: 50, stage: 0 });
    initState = withHp(initState, 40);
    initState = withUgdUntil(initState, nowMs + 600_000);
    initState = withUpdatedCooldown(initState, "kerja", nowMs - 10_000);
    initState = withItemsDelta(initState, {
      apel: 20,
      daging: 20,
      ikan: 20,
      pisang: 20,
      kayu: 50,
      batu: 50,
      besi: 50,
      emas: 80,
      berlian: 30,
    });

    const h = createFase3Harness(
      [{ userJid: USER_A, moneyBalance: 2_000_000_000n, rpgState: serializeRpgState(initState) as never }],
      { intValue: (_min, max) => Math.min(max, 50), chanceValue: true },
    );
    const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

    // 2. Racik keempat resep secara atomik
    const craftElixir = await rpg.craftAlchemyBatch(GROUP_JID, USER_A, "elixir", 2);
    assert.equal(craftElixir.totalOwned, 2);
    assert.equal(craftElixir.xpGained, 240);

    const craftKapsul = await rpg.craftAlchemyBatch(GROUP_JID, USER_A, "kapsulpet", 2);
    assert.equal(craftKapsul.totalOwned, 2);

    const craftBatu = await rpg.craftAlchemyBatch(GROUP_JID, USER_A, "batutempa", 1);
    assert.equal(craftBatu.totalOwned, 1);

    const craftJam = await rpg.craftAlchemyBatch(GROUP_JID, USER_A, "jampasir", 2);
    assert.equal(craftJam.totalOwned, 2);

    // .shop sellall all tidak menjual item kategori alchemy
    const sellAllRes = await rpg.shopSellAll(GROUP_JID, USER_A, "all");
    assert.ok(sellAllRes.totalQuantity > 0);
    const afterSellProf = await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
    assert.ok(afterSellProf);
    const stAfterSell = parseRpgState(afterSellProf.rpgState);
    assert.equal(stAfterSell.items.elixir, 2);
    assert.equal(stAfterSell.items.kapsulpet, 2);
    assert.equal(stAfterSell.items.batutempa, 1);
    assert.equal(stAfterSell.items.jampasir, 2);

    // 3. .pakai elixir -> HP penuh & bebas UGD
    const useElixir = await rpg.useAlchemyItem(GROUP_JID, USER_A, "elixir", undefined, 1, new Date(nowMs));
    assert.equal(useElixir.hpAfter, 100);
    assert.equal(useElixir.clearedUgd, true);
    assert.equal(useElixir.remainingOwned, 1);

    // 4. .pakai kapsulpet phonix 2 -> +6.000 EXP langsung (Fase 4: @3.000 EXP)
    const useKapsul = await rpg.useAlchemyItem(GROUP_JID, USER_A, "kapsulpet", "phonix", 2, new Date(nowMs));
    assert.equal(useKapsul.petExpGained, 6_000);
    assert.ok((useKapsul.petNewLevel ?? 0) > (useKapsul.petOldLevel ?? 0));

    // 5. .pakai jampasir kerja -> reset cooldown kerja & terapkan CD pakai 18 jam
    const useJam = await rpg.useAlchemyItem(GROUP_JID, USER_A, "jampasir", "kerja", 1, new Date(nowMs));
    assert.equal(useJam.resetActionLabel, ".kerja");
    const afterJam = parseRpgState((await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A))?.rpgState);
    assert.equal(afterJam.cooldowns.kerja, undefined);
    assert.ok((afterJam.cooldowns.jampasir_use ?? 0) === nowMs);

    // Menolak pemakaian ulang sebelum 18 jam
    await assert.rejects(
      () => rpg.useAlchemyItem(GROUP_JID, USER_A, "jampasir", "kerja", 1, new Date(nowMs + 60_000)),
      /mengisi ulang daya/i,
    );

    // 6. .enchant sword batu dengan tierRoll=50 -> dapat Epic (karena 28..72 = Epic saat pakai batutempa!)
    // Seed ulang emas & berlian secukupnya untuk enchant
    const pNow = await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
    assert.ok(pNow);
    pNow.rpgState = serializeRpgState(
      withItemsDelta(parseRpgState(pNow.rpgState), { emas: 20, berlian: 10 }),
    ) as never;

    const enchantWithStone = await rpg.enchantTool(GROUP_JID, USER_A, "sword", true);
    assert.equal(enchantWithStone.usedForgeStone, true);
    assert.equal(enchantWithStone.tier, "epic");
    assert.equal(enchantWithStone.materialsSpent.batutempa, 1);
  } finally {
    clearFlashWeatherCacheForTests();
  }
});

void test("Fase 3 Flash Event / Cuaca Global: jadwal otomatis 12:00 & 20:00 WIB, manual global Super Owner, dan 5 efek cuaca aktif", async () => {
  clearFlashWeatherCacheForTests();
  try {
    assert.equal(FLASH_WEATHER_MIN_INTERVAL_MS, 24 * 60 * 60 * 1000);
    assert.equal(FLASH_WEATHER_MAX_INTERVAL_MS, 48 * 60 * 60 * 1000);
    assert.equal(FLASH_WEATHER_MANUAL_COST, 0n);

    // 10:00 WIB (outside 12:00 & 20:00 WIB windows)
    const t0 = Date.parse("2026-12-01T03:00:00.000Z");
    const tNoonWib = Date.parse("2026-12-01T05:10:00.000Z"); // 12:10 WIB
    let farmState = withFarm(createDefaultRpgState(), {
      plots: [{ cropId: "padi", plantedAt: t0 - 1_000_000, readyAt: t0 - 1_000, watered: true }],
      harvest: {},
    });
    farmState = withToolState(farmState, "pickaxe", { level: 10, durability: 100 });
    farmState = withToolState(farmState, "sword", { level: 10, durability: 100 });
    farmState = withPetState(farmState, "naga", { level: 15, exp: 0, hunger: 100, stage: 1 });
    farmState = withItemsDelta(farmState, { makananpet: 5 });

    const h = createFase3Harness(
      [{ userJid: USER_A, moneyBalance: 500_000_000n, rpgState: serializeRpgState(farmState) as never }],
      { treasury: 20_000_000_000_000n, intValue: (min) => min, chanceValue: true },
    );

    let storedGlobalState: unknown = null;
    const globalDb = {
      seasonState: {
        findUnique: async () => ({ globalEventState: storedGlobalState as never }),
        upsert: async (args: { update: { globalEventState?: unknown } }) => {
          storedGlobalState = args.update.globalEventState ?? null;
          return { globalEventState: storedGlobalState };
        },
      },
    };
    const fwSvc = new FlashWeatherService(h.random, globalDb);

    // 1. Di luar jam 12:00 & 20:00 WIB -> cerah normal dan tampil jadwal berikutnya
    const st1 = await fwSvc.getStatus(GROUP_JID, t0);
    assert.equal(st1.active, null);
    assert.equal(st1.nextScheduled.hourWib, 12);

    // 2. Saat 12:10 WIB -> jadwal global otomatis aktif serentak di semua grup (durasi 45 menit)
    const stNoon = await fwSvc.getStatus(GROUP_JID, tNoonWib);
    assert.ok(stNoon.active !== null);
    assert.equal(stNoon.active.triggeredBy, "auto");
    assert.equal(stNoon.active.endsAt - stNoon.active.startedAt, 45 * 60 * 1000);
    const stOtherGroup = await fwSvc.getStatus("other@g.us", tNoonWib);
    assert.equal(stOtherGroup.active?.type, stNoon.active.type);

    // 3. Super Owner dapat memicu manual global tanpa potong Kas Negara grup
    const manualRes = await fwSvc.triggerGlobalManual(USER_A, "diskon_bm", FLASH_WEATHER_MANUAL_DURATION_MS, t0);
    assert.equal(manualRes.event.endsAt - manualRes.event.startedAt, FLASH_WEATHER_MANUAL_DURATION_MS);
    assert.equal(isFlashWeatherActive(GROUP_JID, "diskon_bm", t0 + 5_000), true);
    assert.equal(isFlashWeatherActive("other@g.us", "diskon_bm", t0 + 5_000), true);
    assert.equal(h.getTenant().treasuryBalance, 20_000_000_000_000n);
    await fwSvc.stopGlobalManual(t0 + 10_000);
    assert.equal(isFlashWeatherActive(GROUP_JID, "diskon_bm", t0 + 10_000), false);

    // 4. Verifikasi 5 efek cuaca ke service RPG:
    const raidSvc = new RaidFarmBuffBountyService(h.profileRepo, h.txRepo, h.random, h.db);
    const econSvc = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db);
    const infSvc = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

    const setWeather = (type: ActiveFlashWeather["type"], atMs: number) => {
      setCachedFlashWeatherSection(GROUP_JID, {
        active: {
          groupJid: GROUP_JID,
          type,
          label: type,
          emoji: "",
          effectDesc: "test",
          triggeredBy: "manual",
          actorJid: USER_A,
          startedAt: atMs,
          endsAt: atMs + 600_000,
        },
        nextAutoEligibleAt: atMs + 86_400_000,
        lastManualTriggerAt: atMs,
      });
    };

    // a) diskon_bm -> harga Black Market turun 25%
    setWeather("diskon_bm", Date.now());
    const buff = BLACK_MARKET_CATALOG[0];
    assert.ok(buff);
    const normalPrice = buff.price;
    const bmBuy = await raidSvc.buyBlackMarketBuffBatch(GROUP_JID, USER_A, [
      { buffId: buff.id, quantity: 1 },
    ]);
    assert.equal(bmBuy.totalCost, (normalPrice * 75n) / 100n);

    // b) hujan_subur -> hasil panen .ladang naik +50%
    setWeather("hujan_subur", t0);
    const harvestRes = await raidSvc.harvestFarm(GROUP_JID, USER_A, t0);
    assert.ok((harvestRes.yielded.padi ?? 0) >= Math.ceil(3 * 1.5));

    // c) demam_emas -> .nambang drop +2 emas & .nebang material 2x
    setWeather("demam_emas", t0 + 100_000);
    const nambangRes = await econSvc.runJob(GROUP_JID, USER_A, "nambang", new Date(t0 + 100_000));
    assert.match(nambangRes.story, /Demam Emas/);
    const nebangRes = await infSvc.runGathering(GROUP_JID, USER_A, "nebang", new Date(t0 + 100_000));
    assert.ok((nebangRes.itemsGained.emas ?? 0) >= 1);
    assert.match(nebangRes.enchantNote ?? "", /Demam Emas/);

    // d) berkah_pet -> feed EXP naik 30% (60 -> 78)
    setWeather("berkah_pet", Date.now());
    const feedRes = await infSvc.careForPet(GROUP_JID, USER_A, "naga", "feed", 1);
    assert.equal(feedRes.expGained, 78);

    // e) boss_frenzy -> World Boss XP +35% & Boss hit +30%
    setWeather("boss_frenzy", t0 + 300_000);
    const wbRes = await raidSvc.attackWorldBoss(GROUP_JID, USER_A, t0 + 300_000);
    assert.ok(wbRes.participationXp >= 60);

    // 5. Registrasi command, menu, search, dan eksekusi CLI .racik & .flashevent
    for (const cmd of ["racik", "alkemis", "pakai", "flashevent", "cuacagrup"]) {
      assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar`);
    }
    const catalog = menuService.getSearchableCatalog();
    assert.equal(catalog.some((e) => e.primaryCommand === "racik"), true);
    assert.equal(catalog.some((e) => e.primaryCommand === "flashevent"), true);

    const origListAlchemy = rpgInfiniteService.listAlchemyRecipes.bind(rpgInfiniteService);
    const origGetStatus = flashWeatherService.getStatus.bind(flashWeatherService);
    rpgInfiniteService.listAlchemyRecipes = () => infSvc.listAlchemyRecipes();
    flashWeatherService.getStatus = () => fwSvc.getStatus(GROUP_JID, t0);
    try {
      const ctxRacik = buildCommandContext({ commandName: "racik", args: [] });
      await commandRouter.handle(ctxRacik);
      assert.match(ctxRacik.replies[0] ?? "", /LAB ALKEMIS/);

      const ctxCuaca = buildCommandContext({ commandName: "flashevent", args: [] });
      await commandRouter.handle(ctxCuaca);
      assert.match(ctxCuaca.replies[0] ?? "", /CUACA EVENT GLOBAL/);

      const ctxDenied = buildCommandContext({
        commandName: "cuacagrup",
        args: ["picu", "demam_emas"],
        role: "TENANT_OWNER",
      });
      await commandRouter.handle(ctxDenied);
      assert.match(ctxDenied.replies[0] ?? "", /Super Owner/i);
    } finally {
      rpgInfiniteService.listAlchemyRecipes = origListAlchemy;
      flashWeatherService.getStatus = origGetStatus;
    }
  } finally {
    clearFlashWeatherCacheForTests();
  }
});
