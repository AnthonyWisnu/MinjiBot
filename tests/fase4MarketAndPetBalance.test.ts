import assert from "node:assert/strict";
import test from "node:test";
import "../src/commands";
import {
  getCryptoMarketOverviewAt,
  CryptoMarketService,
} from "../src/services/rpg/cryptoMarket.service";
import { resetDynamicMarketsForTests } from "../src/services/rpg/dynamicMarket.engine";
import { getCommodityMarketQuotesAt } from "../src/services/rpg/raidFarmBuffBounty.service";
import { resolveCorruptionPetSynergy } from "../src/services/rpg/rpgCatalog";
import {
  getStockMarketOverviewAt,
  resolveStockMarketSession,
} from "../src/services/rpg/rpgExpansionCatalog";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import {
  createDefaultRpgState,
  parseRpgState,
  PET_TYPES,
  serializeRpgState,
  withPetState,
} from "../src/services/rpg/rpgState";
import { GROUP_JID, USER_A, createFase4Harness } from "./helpers/balanceBoss.fixture";

void test("Fase 4+: Multi-pet corruption syndicate boosts rates, jackpot tiers & all 6 species perks", async () => {
  const nowMs = Date.UTC(2026, 10, 29, 12, 0, 0);
  const emptySynergy = resolveCorruptionPetSynergy(createDefaultRpgState());
  assert.equal(emptySynergy.ownedCount, 0);
  assert.equal(emptySynergy.bonusTriggerChance, 0);
  assert.equal(emptySynergy.successRateBonus, 0);

  // 1 pet (Kucing St.2) vs 3 pets vs 6 evolved pets (St.5)
  const onePetState = withPetState(createDefaultRpgState(), "kucing", {
    level: 25,
    exp: 0,
    hunger: 100,
    stage: 2,
  });
  const oneSynergy = resolveCorruptionPetSynergy(onePetState);
  assert.equal(oneSynergy.ownedCount, 1);

  let threePetsState = onePetState;
  threePetsState = withPetState(threePetsState, "centaur", {
    level: 25,
    exp: 0,
    hunger: 100,
    stage: 2,
  });
  threePetsState = withPetState(threePetsState, "griffin", {
    level: 25,
    exp: 0,
    hunger: 100,
    stage: 2,
  });
  const threeSynergy = resolveCorruptionPetSynergy(threePetsState);
  assert.equal(threeSynergy.ownedCount, 3);
  assert.ok(threeSynergy.successRateBonus > oneSynergy.successRateBonus);
  assert.ok(threeSynergy.bonusTriggerChance > oneSynergy.bonusTriggerChance);
  assert.ok(threeSynergy.tier2Chance > oneSynergy.tier2Chance);
  assert.ok(threeSynergy.tier3Chance > oneSynergy.tier3Chance);

  let fullSquadState = createDefaultRpgState();
  for (const petKey of PET_TYPES) {
    fullSquadState = withPetState(fullSquadState, petKey, {
      level: 50,
      exp: 0,
      hunger: 100,
      stage: 5,
    });
  }
  const fullSynergy = resolveCorruptionPetSynergy(fullSquadState);
  assert.equal(fullSynergy.ownedCount, 6);
  assert.equal(fullSynergy.totalStage, 30);
  assert.ok(fullSynergy.bonusTriggerChance > threeSynergy.bonusTriggerChance);
  assert.ok(fullSynergy.tier3Chance > threeSynergy.tier3Chance);
  assert.ok(fullSynergy.successRateBonus > threeSynergy.successRateBonus);
  assert.equal(fullSynergy.successRateBonus, 0.12);
  // Phonix ada di squad, tapi Kyubi (+20%) & Kucing (+30% Crate) tetap aktif berbarengan!
  assert.equal(fullSynergy.kyubiMoneyPct, 20);
  assert.equal(fullSynergy.centaurMoneyPct, 12);
  assert.equal(fullSynergy.nagaMoneyPct, 12);
  assert.equal(fullSynergy.phonixXpPct, 50);
  assert.equal(fullSynergy.kucingCrateBonus, 0.3);

  // Run .megakorupsi WIN dengan full 6 pet St.5 + chanceValue: true -> Jackpot Sindikat (+60%) + Emas & Berlian Naga
  const hWin = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 75, // minimum level V3 untuk .megakorupsi
        moneyBalance: 10_000_000n,
        rpgState: serializeRpgState(fullSquadState),
      },
    ],
    { intValue: (min) => min, chanceValue: true },
  );
  const econWin = new RpgEconomyService(hWin.profileRepo, hWin.txRepo, hWin.random, hWin.db);
  const winRes = await econWin.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(winRes.success, true);
  // Base 20.000.000 * +104% = 40.800.000, scale Lv.75 (1.28x) = 52.224.000
  assert.equal(winRes.amountDelta, 52_224_000n);
  // Happy Hour 19:00 WIB (1.5x) + Phonix (+50%) dari 320 XP dibatasi capXpBoost 2x = 640 XP
  assert.equal(winRes.xpGained, 640);
  assert.equal(winRes.crateGained, "mythic");
  assert.ok(winRes.itemsGained?.some((item) => item.id === "emas" && item.qty >= 1));
  assert.ok(winRes.itemsGained?.some((item) => item.id === "berlian" && item.qty === 1));
  assert.ok(winRes.perkNote?.includes("JACKPOT SINDIKAT"));
  assert.ok(winRes.perkNote?.includes("Kyubi +20%"));
  assert.ok(winRes.perkNote?.includes("Centaur +12%"));
  assert.ok(winRes.perkNote?.includes("Naga +12%"));
  const updatedWinState = parseRpgState(hWin.profiles.get(USER_A)?.rpgState);
  assert.ok((updatedWinState.items.emas ?? 0) >= 1);
  assert.ok((updatedWinState.items.berlian ?? 0) >= 1);

  // Run .megakorupsi OTT dengan full 6 pet St.5 -> Griffin -18% denda, Centaur -4m tahanan (20->16m), Phonix +25 XP
  const hLose = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 75,
        moneyBalance: 100_000_000n,
        rpgState: serializeRpgState(fullSquadState),
      },
    ],
    { intValue: (min) => min, chanceValue: false },
  );
  const econLose = new RpgEconomyService(hLose.profileRepo, hLose.txRepo, hLose.random, hLose.db);
  const loseRes = await econLose.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(loseRes.success, false);
  // Max fine 12M dikurangi Griffin St.5 (-18%) = 9.840.000
  assert.equal(loseRes.amountDelta, -9_840_000n);
  assert.equal(loseRes.jailMinutes, 16);
  assert.equal(loseRes.xpGained, 50);
  assert.ok(loseRes.perkNote?.includes("Griffin -18%"));
  assert.ok(loseRes.perkNote?.includes("Centaur -4m"));
  assert.ok(loseRes.perkNote?.includes("Phonix +25 XP"));
});

void test("Fase 4+: CSPRNG Random-Walk market prices are unpredictable, jittered, stock hours 06-23 WIB & exchange taxes", async () => {
  resetDynamicMarketsForTests();
  const baseTimeMs = Date.UTC(2026, 10, 29, 4, 0, 0); // 11:00 WIB (bursa saham buka)

  // Two fresh runs at identical timestamp diverge (CSPRNG, bukan Math.sin deterministik)
  const c1 = getCryptoMarketOverviewAt(new Date(baseTimeMs));
  const c1SameWindow = getCryptoMarketOverviewAt(new Date(baseTimeMs + 30_000));
  assert.deepEqual(
    c1.quotes.map((q) => q.price),
    c1SameWindow.quotes.map((q) => q.price),
    "Harga dalam window yang sama harus konsisten untuk semua member",
  );
  assert.ok(c1.nextRefreshMs >= 12 * 60_000 && c1.nextRefreshMs <= 20 * 60_000);

  resetDynamicMarketsForTests();
  const c2 = getCryptoMarketOverviewAt(new Date(baseTimeMs));
  const anyInitialDiff = c1.quotes.some((q, idx) => q.price !== c2.quotes[idx]?.price);
  assert.ok(
    anyInitialDiff,
    "Reset CSPRNG pada timestamp sama harus menghasilkan seri harga acak berbeda",
  );

  // Stock & Commodity jitter intervals (di jam buka 11:00 WIB)
  const stockOv = getStockMarketOverviewAt(new Date(baseTimeMs));
  assert.equal(stockOv.session.isOpen, true);
  assert.ok(stockOv.nextRefreshMs >= 25 * 60_000 && stockOv.nextRefreshMs <= 40 * 60_000);
  const stockNext = getStockMarketOverviewAt(new Date(baseTimeMs + stockOv.nextRefreshMs + 5_000));
  assert.ok(
    stockNext.quotes.some((q, idx) => q.lotPrice !== stockOv.quotes[idx]?.lotPrice),
    "Setelah melewati nextRefreshMs saat bursa buka, harga saham harus bergerak acak",
  );

  const commodityOv = getCommodityMarketQuotesAt(baseTimeMs);
  assert.ok(commodityOv.nextRefreshMs >= 12 * 60_000 && commodityOv.nextRefreshMs <= 20 * 60_000);

  // Validasi batas jam operasional Bursa Saham (06:00 - 23:00 WIB; 23:00 - 06:00 WIB tutup)
  const wib0559 = new Date("2026-11-29T05:59:59+07:00");
  const wib0600 = new Date("2026-11-29T06:00:00+07:00");
  const wib2259 = new Date("2026-11-29T22:59:59+07:00");
  const wib2300 = new Date("2026-11-29T23:00:00+07:00");
  const wibNext0200 = new Date("2026-11-30T02:00:00+07:00");
  assert.equal(resolveStockMarketSession(wib0559).isOpen, false);
  assert.equal(resolveStockMarketSession(wib0600).isOpen, true);
  assert.equal(resolveStockMarketSession(wib2259).isOpen, true);
  assert.equal(resolveStockMarketSession(wib2300).isOpen, false);
  assert.equal(resolveStockMarketSession(wibNext0200).isOpen, false);
  assert.equal(resolveStockMarketSession(wibNext0200).nextTransitionMs, 4 * 60 * 60 * 1_000);

  // Verifikasi fee bursa Saham saat buka + penolakan saat tutup + harga saham beku saat tutup (Crypto tetap 24 jam)
  const hEx = createFase4Harness([{ userJid: USER_A, moneyBalance: 500_000_000n, level: 20 }], {
    treasury: 10_000_000n,
  });
  const redeemRepoMock = {
    findByGroupAndCode: () => Promise.resolve(null),
    listByGroup: () => Promise.resolve([]),
    create: () => Promise.reject(new Error("unused")),
    updateClaimedBy: () => Promise.reject(new Error("unused")),
  };
  const cryptoSvc = new CryptoMarketService(hEx.profileRepo, hEx.txRepo, hEx.db);
  const expSvc = new RpgExpansionService(
    hEx.profileRepo,
    hEx.txRepo,
    redeemRepoMock,
    cryptoSvc,
    hEx.db,
  );
  const tradeTime = new Date(baseTimeMs + 10_000);
  const stockBuy = await expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 10, tradeTime);
  assert.equal(stockBuy.feeAmount, stockBuy.grossMoney / 100n);
  assert.equal(stockBuy.totalMoney, stockBuy.grossMoney + stockBuy.feeAmount);

  // Jual sebelum 3 menit atau sebelum T+2 jam ditolak
  await assert.rejects(
    () => expSvc.sellStock(GROUP_JID, USER_A, "BBCA", "all", tradeTime),
    /3 menit/,
  );
  // T+2 jam s/d <6 jam kena pajak scalp 8% (800 bps), sedangkan >=6 jam kembali normal 2% (200 bps)
  const scalpSellTime = new Date(tradeTime.getTime() + 121 * 60_000);
  const scalpSell = await expSvc.sellStock(GROUP_JID, USER_A, "BBCA", 5, scalpSellTime);
  assert.equal(scalpSell.sellTaxBps, 800);
  assert.equal(scalpSell.exchangeFee, (scalpSell.grossMoney * 800n) / 10_000n);
  const sellTime = new Date(tradeTime.getTime() + 361 * 60_000);
  const stockSell = await expSvc.sellStock(GROUP_JID, USER_A, "BBCA", "all", sellTime);
  assert.equal(stockSell.sellTaxBps, 200);
  assert.equal(stockSell.exchangeFee, (stockSell.grossMoney * 200n) / 10_000n);
  assert.equal(stockSell.totalMoney, stockSell.grossMoney - stockSell.feeAmount);
  // Fee bursa beli + jual masuk ke Kas Negara bersama wealth tax harian pada trade pertama
  assert.ok(
    hEx.getTenant().treasuryBalance >=
      10_000_000n + stockBuy.feeAmount + scalpSell.feeAmount + stockSell.feeAmount,
  );

  // Jam 22:59 WIB masih bisa beli saham
  const lateBuy = await expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 1, wib2259);
  assert.equal(lateBuy.remainingLots, 1);

  // Di luar jam bursa (23:00 & 02:00 WIB): .belisaham & .jualsaham ditolak, harga saham beku
  await assert.rejects(
    () => expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 1, wib2300),
    /TUTUP.*06:00 - 23:00/,
  );
  await assert.rejects(
    () => expSvc.sellStock(GROUP_JID, USER_A, "BBCA", 1, wibNext0200),
    /TUTUP.*06:00 - 23:00/,
  );
  const closeSnap = getStockMarketOverviewAt(wib2300);
  const nightSnap = getStockMarketOverviewAt(wibNext0200);
  assert.deepEqual(
    closeSnap.quotes.map((q) => q.lotPrice),
    nightSnap.quotes.map((q) => q.lotPrice),
    "Harga saham harus beku di harga penutupan saat bursa tutup",
  );

  // Crypto tetap buka 24 jam (jam 02:00 WIB dini hari tetap bisa transaksi)
  const nightCryptoBuy = await cryptoSvc.buyCrypto(GROUP_JID, USER_A, "BTC", 1, wibNext0200);
  assert.equal(nightCryptoBuy.units, 1);
  const nightPortfolio = await expSvc.getFullPortfolio(GROUP_JID, USER_A, wibNext0200);
  assert.ok(nightPortfolio.totalCryptoValue > 0n);
});
