import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, TenantGroup } from "@prisma/client";

import { commandRouter } from "../src/commands";
import {
  FLASH_WEATHER_DURATION_MS,
  FLASH_WEATHER_MANUAL_COOLDOWN_MS,
  FLASH_WEATHER_MANUAL_COST,
  FLASH_WEATHER_MANUAL_DURATION_MS,
  FLASH_WEATHER_MAX_INTERVAL_MS,
  FLASH_WEATHER_MIN_INTERVAL_MS,
  FlashWeatherService,
  flashWeatherService,
} from "../src/services/group/flashWeather.service";
import {
  clearFlashWeatherCacheForTests,
  isFlashWeatherActive,
  setCachedFlashWeatherSection,
  type ActiveFlashWeather,
} from "../src/services/group/groupFlashEvent.cache";
import { menuService } from "../src/services/menu/menu.service";
import {
  BLACK_MARKET_CATALOG,
  RaidFarmBuffBountyService,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { SHOP_ITEM_MAP } from "../src/services/rpg/rpgCatalog";
import { RpgInfiniteService, rpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withFarm,
  withHp,
  withItemsDelta,
  withPetState,
  withToolState,
  withUgdUntil,
  withUpdatedCooldown,
} from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GROUP_JID = "120363999000333333@g.us";
const USER_A = "628111000444@s.whatsapp.net";

function createFase3Harness(
  seeds: Partial<GroupMemberProfile>[],
  opts: {
    treasury?: bigint;
    intValue?: (min: number, max: number) => number;
    chanceValue?: boolean;
  } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: opts.treasury ?? 20_000_000_000_000n,
    groupEventState: null,
  });
  let seq = 1;

  for (const seed of seeds) {
    const built = buildMemberProfile({
      id: seed.id ?? `p3_${String(seq++)}`,
      groupJid: seed.groupJid ?? GROUP_JID,
      userJid: seed.userJid ?? USER_A,
      level: seed.level ?? 30,
      experience: seed.experience ?? 20_000,
      moneyBalance: seed.moneyBalance ?? 1_000_000_000n,
      totalMoneyEarned: seed.totalMoneyEarned ?? 1_000_000_000n,
      ...seed,
    });
    profiles.set(built.userJid, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    const created = buildMemberProfile({
      id: `p3_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      totalMoneyEarned: 100_000_000n,
    });
    profiles.set(userJid, created);
    return Promise.resolve(created);
  };

  const findByGroupAndUser = (
    _groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => Promise.resolve(profiles.get(userJid) ?? null);

  const applyProfileData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    const xpVal = data.experience as { increment?: number } | number | undefined;
    if (typeof xpVal === "number") next.experience = xpVal;
    else if (xpVal && typeof xpVal === "object" && xpVal.increment !== undefined) {
      next.experience += xpVal.increment;
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return next;
  };

  const tenantGroupStore = {
    findUnique: () => Promise.resolve(tenant),
    update: (args: { data: Record<string, unknown> }) => {
      const bal = args.data.treasuryBalance as { decrement?: bigint } | bigint | undefined;
      if (typeof bal === "bigint") {
        tenant = { ...tenant, treasuryBalance: bal };
      } else if (bal && typeof bal === "object" && bal.decrement !== undefined) {
        tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - bal.decrement };
      }
      if ("groupEventState" in args.data) {
        tenant = { ...tenant, groupEventState: args.data.groupEventState as TenantGroup["groupEventState"] };
      }
      if ("worldBossState" in args.data) {
        tenant = { ...tenant, worldBossState: args.data.worldBossState as TenantGroup["worldBossState"] };
      }
      return Promise.resolve(tenant);
    },
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const cond = args.where.treasuryBalance as { gte?: bigint } | undefined;
      if (cond?.gte !== undefined && tenant.treasuryBalance < cond.gte) {
        return Promise.resolve({ count: 0 });
      }
      const bal = args.data.treasuryBalance as { decrement?: bigint } | bigint | undefined;
      if (typeof bal === "bigint") {
        tenant = { ...tenant, treasuryBalance: bal };
      } else if (bal && typeof bal === "object" && bal.decrement !== undefined) {
        tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - bal.decrement };
      }
      return Promise.resolve({ count: 1 });
    },
  };

  const tx = {
    groupMemberProfile: {
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(applyProfileData(found, args.data));
      },
      updateMany: (args: {
        where: { id: string; moneyBalance?: { gte?: bigint } };
        data: Record<string, unknown>;
      }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) return Promise.resolve({ count: 0 });
        if (args.where.moneyBalance?.gte && found.moneyBalance < args.where.moneyBalance.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyProfileData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(found);
      },
    },
    tenantGroup: tenantGroupStore,
  };

  const random = {
    intBetween: (min: number, max: number) => (opts.intValue ? opts.intValue(min, max) : min),
    chance: () => opts.chanceValue ?? true,
  };

  const db = {
    tenantGroup: tenantGroupStore,
    $transaction: <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return {
    profiles,
    getTenant: () => tenant,
    profileRepo: { findOrCreate, findByGroupAndUser },
    txRepo: { create: () => Promise.resolve({}) },
    random,
    db,
  };
}

void test("Fase 3 Lab Alkemis (.racik & .pakai): craft eksklusif, sellall guard, elixir/kapsulpet/jampasir, dan Batu Tempa .enchant", async () => {
  clearFlashWeatherCacheForTests();
  try {
    // 1. Item alkemis tidak dijual di .shop
    for (const id of ["elixir", "kapsulpet", "batutempa", "jampasir"] as const) {
      const spec = SHOP_ITEM_MAP.get(id);
      assert.ok(spec);
      assert.equal(spec.category, "alchemy");
      assert.equal(spec.buyPrice, null);
    }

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

void test("Fase 3 Flash Event / Cuaca Grup: interval auto 1-2 hari, pemicu Kas Negara Rp 100 Juta, dan 5 efek cuaca aktif", async () => {
  clearFlashWeatherCacheForTests();
  try {
    assert.equal(FLASH_WEATHER_MIN_INTERVAL_MS, 24 * 60 * 60 * 1000);
    assert.equal(FLASH_WEATHER_MAX_INTERVAL_MS, 48 * 60 * 60 * 1000);
    assert.equal(FLASH_WEATHER_MANUAL_COST, 100_000_000n);

    const t0 = 1_760_600_000_000;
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

    const fwSvc = new FlashWeatherService(h.random, h.db);

    // 1. Pertama kali grup aktif hanya menjadwalkan window 24-48 jam (tidak spam saat start)
    const initAuto = await fwSvc.maybeAutoTrigger(GROUP_JID, h.getTenant().groupEventState, t0);
    assert.equal(initAuto, null);
    const st1 = await fwSvc.getStatus(GROUP_JID, t0);
    assert.equal(st1.active, null);
    assert.ok(st1.nextAutoEligibleAt >= t0 + FLASH_WEATHER_MIN_INTERVAL_MS);

    // 2. Sebelum 24 jam lewat -> tidak akan memicu auto event
    const tooEarly = await fwSvc.maybeAutoTrigger(
      GROUP_JID,
      h.getTenant().groupEventState,
      t0 + 12 * 60 * 60 * 1000,
    );
    assert.equal(tooEarly, null);

    // 3. Setelah window 24-48 jam tercapai -> memicu event 35 menit & menjadwalkan 1-2 hari lagi
    const tEligible = st1.nextAutoEligibleAt + 1_000;
    const autoPopped = await fwSvc.maybeAutoTrigger(
      GROUP_JID,
      h.getTenant().groupEventState,
      tEligible,
    );
    assert.ok(autoPopped !== null);
    assert.equal(autoPopped.triggeredBy, "auto");
    assert.equal(autoPopped.endsAt - autoPopped.startedAt, FLASH_WEATHER_DURATION_MS);

    // 4. Setelah auto event selesai -> Presiden/Admin dapat memicu manual pakai Kas Negara Rp 100 Juta (45m, CD 24h)
    const tAfterAuto = autoPopped.endsAt + 10_000;
    const manualRes = await fwSvc.triggerManual(GROUP_JID, USER_A, "diskon_bm", tAfterAuto);
    assert.equal(manualRes.costPaid, 100_000_000n);
    assert.equal(h.getTenant().treasuryBalance, 20_000_000_000_000n - 100_000_000n);
    assert.equal(manualRes.event.endsAt - manualRes.event.startedAt, FLASH_WEATHER_MANUAL_DURATION_MS);
    assert.equal(isFlashWeatherActive(GROUP_JID, "diskon_bm", tAfterAuto + 5_000), true);

    // Ditolak sebelum 24 jam cooldown manual berakhir (walau cuaca selesai)
    await assert.rejects(
      () => fwSvc.triggerManual(GROUP_JID, USER_A, "demam_emas", tAfterAuto + FLASH_WEATHER_MANUAL_COOLDOWN_MS - 60_000),
      /24 jam/i,
    );

    // 5. Verifikasi 5 efek cuaca ke service RPG:
    const raidSvc = new RaidFarmBuffBountyService(h.profileRepo, h.txRepo, h.random, h.db);
    const econSvc = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db);
    const infSvc = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

    const setWeather = (type: ActiveFlashWeather["type"], atMs: number) => {
      setCachedFlashWeatherSection(GROUP_JID, {
        active: {
          groupJid: GROUP_JID,
          type,
          label: type,
          emoji: "✨",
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
    const normalPrice = BLACK_MARKET_CATALOG[0].price;
    const bmBuy = await raidSvc.buyBlackMarketBuffBatch(GROUP_JID, USER_A, [
      { buffId: BLACK_MARKET_CATALOG[0].id, quantity: 1 },
    ]);
    assert.equal(bmBuy.totalCost, (normalPrice * 75n) / 100n);

    // b) hujan_subur -> hasil panen .ladang naik +50% (padi minYield 3 -> ceil(3*1.5) = 5, plus bonus luck = 6)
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
    assert.ok(wbRes.participationXp >= 60); // 45 * 1.35 = 61

    // 6. Registrasi command, menu, search, dan eksekusi CLI .racik & .flashevent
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
      assert.match(ctxCuaca.replies[0] ?? "", /FLASH EVENT \/ CUACA GRUP/);
    } finally {
      rpgInfiniteService.listAlchemyRecipes = origListAlchemy;
      flashWeatherService.getStatus = origGetStatus;
    }
  } finally {
    clearFlashWeatherCacheForTests();
  }
});
