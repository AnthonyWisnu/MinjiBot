import assert from "node:assert/strict";
import test from "node:test";
import { PeriodicRewardService, PERIODIC_RANK_MULTIPLIERS } from "../src/services/member/periodicReward.service";
import { WalletBankService } from "../src/services/member/walletBank.service";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { getStartupDividendPayout, getStartupUpgradeCost, getStartupValuation, STARTUP_CREATE_COST, STARTUP_MAX_LEVEL } from "../src/services/rpg/careerPrestigeCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withDeposito, withLoan, withPrestige, withPropertyDelta, withPropertyHarvestAt, withStartup, withStockHolding } from "../src/services/rpg/rpgState";
import { toWibDateKey } from "../src/utils/wibDate";
import { GID, U1, U2, createPhaseBHarness } from "./helpers/phaseBRebalance.fixture";

void test("Phase B1: property auto-harvest during .beliproperti/.jualproperti is taxed 10% and triggers daily wealth tax", async () => {
  const t0 = new Date("2026-11-29T12:00:00+07:00");
  const t0Ms = t0.getTime();
  let state = createDefaultRpgState();
  state = withPropertyDelta(state, "warung", 1); // 45_000n/hour
  state = withPropertyHarvestAt(state, t0Ms - 10 * 3_600_000); // 10 hours -> 450_000n gross

  const h = createPhaseBHarness([
    {
      userJid: U1,
      moneyBalance: 2_000_000_000n,
      bankBalance: 5_000_000_000n, // Net worth lebih dari ambang Rp 200 juta
      rpgState: serializeRpgState(state) as never,
    },
  ]);

  const service = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );

  const buyRes = await service.buyProperty(GID, U1, "warung", 1, t0);
  // Gross harvest = 56_000n (5_600n/j * 10j), 5% upkeep = 2_800n -> net autoHarvested = 53_200n
  assert.equal(buyRes.autoHarvested, 53_200n);
  // Daily wealth tax must also trigger and mark autoWealthTaxDay = today WIB
  const afterBuyState = parseRpgState(h.profiles.get(U1)?.rpgState);
  assert.equal(afterBuyState.autoWealthTaxDay, toWibDateKey(t0));
  assert.ok(h.txLogs.some((l) => l.note?.startsWith("auto_wealth_tax")));
  assert.ok(h.getTenant().treasuryBalance > 100_000_000n + 2_800n);

  // Move forward 6 hours then sell 1 warung: auto-harvest inside sellProperty also applies 5% warung upkeep
  const tSell = new Date(t0Ms + 6 * 3_600_000);
  const treasuryBeforeSell = h.getTenant().treasuryBalance;
  const sellRes = await service.sellProperty(GID, U1, "warung", 1, tSell);
  assert.equal(sellRes.autoHarvested, 63_840n); // 2 units * 5_600n * 6h = 67_200n gross -> 63_840n net
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforeSell + 3_360n);
});

void test("Phase B1: .cairdeposito and .jualsaham and .dividen apply daily auto wealth tax for Top 10 net worth", async () => {
  const t0 = new Date("2026-11-29T13:00:00+07:00");
  const t0Ms = t0.getTime();
  let depState = createDefaultRpgState();
  depState = withDeposito(depState, {
    principal: "100000000",
    depositedAt: t0Ms - 10 * 3_600_000,
    ratePercent: 4,
  });

  let stockState = createDefaultRpgState();
  stockState = withStockHolding(stockState, "BBCA", { lots: 2, avgPrice: "1000000" });

  let divState = createDefaultRpgState();
  divState = withStartup(divState, {
    level: 2,
    employees: 2,
    name: "PT Uji",
    lastDividendAt: t0Ms - 20 * 3_600_000,
  });

  const h = createPhaseBHarness([
    {
      userJid: U1,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(depState) as never,
    },
    {
      userJid: U2,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(stockState) as never,
    },
    {
      id: "pb_3",
      userJid: "6282220003@s.whatsapp.net",
      level: 50,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(divState) as never,
    },
  ]);

  const expansion = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );
  const career = new CareerPrestigeService(
    h.profileRepo,
    h.txRepo,
    expansion,
    h.db as never,
  );

  await expansion.withdrawDeposito(GID, U1, t0);
  assert.equal(parseRpgState(h.profiles.get(U1)?.rpgState).autoWealthTaxDay, toWibDateKey(t0));

  await expansion.sellStock(GID, U2, "BBCA", 1, t0);
  assert.equal(parseRpgState(h.profiles.get(U2)?.rpgState).autoWealthTaxDay, toWibDateKey(t0));

  await career.claimDividend(GID, "6282220003@s.whatsapp.net", t0);
  assert.equal(
    parseRpgState(h.profiles.get("6282220003@s.whatsapp.net")?.rpgState).autoWealthTaxDay,
    toWibDateKey(t0),
  );
});

void test("Phase B2: Startup ROI & valuation curve and Global Prestige +2% XP/star boost", async () => {
  // 1. Verify Startup cost & valuation & max dividend
  assert.equal(getStartupUpgradeCost(0), STARTUP_CREATE_COST);
  assert.equal(getStartupUpgradeCost(STARTUP_MAX_LEVEL - 1), 15_000_000n);
  assert.equal(getStartupValuation(STARTUP_MAX_LEVEL, 30), 67_000_000n);
  assert.equal(getStartupDividendPayout(STARTUP_MAX_LEVEL, 30), 3_500_000n);

  // 2. Compare Prestige 0 vs Prestige 3 (+6% XP, 0% money) on runJob("mulung")
  let st0 = createDefaultRpgState();
  st0 = withPrestige(st0, 0);
  let st3 = createDefaultRpgState();
  st3 = withPrestige(st3, 3);

  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 10_000_000n, rpgState: serializeRpgState(st0) as never },
      { userJid: U2, moneyBalance: 10_000_000n, rpgState: serializeRpgState(st3) as never },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  const rpgEco = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db as never);
  const job0 = await rpgEco.runJob(GID, U1, "mulung", new Date("2026-11-29T10:00:00+07:00"));
  const job3 = await rpgEco.runJob(GID, U2, "mulung", new Date("2026-11-29T10:00:00+07:00"));

  assert.equal(job3.moneyGained, job0.moneyGained);
  assert.equal(Math.round(job0.xpGained * 1.06), job3.xpGained);
});

void test("Phase B2: Rank-scaled .weekly and .monthly reward multipliers benefit Endgame ranks", async () => {
  const h = createPhaseBHarness(
    [
      { userJid: U1, experience: 0, limitBalance: 0, moneyBalance: 0n }, // Warrior (1x)
      { userJid: U2, experience: 26_000_000, limitBalance: 0, moneyBalance: 0n }, // Immortal [MAX] (5x)
    ],
    { fixedInt: (min) => min },
  );

  const periodic = new PeriodicRewardService(h.profileRepo, h.random, h.db as never);
  const tNow = new Date("2026-11-29T10:00:00+07:00");

  const wkWarrior = await periodic.claimWeekly(GID, U1, tNow);
  const wkImmortal = await periodic.claimWeekly(GID, U2, tNow);

  assert.equal(wkWarrior.rank, "Warrior");
  assert.equal(wkImmortal.rank, "Immortal [MAX]");
  assert.equal(
    wkImmortal.moneyGained,
    (wkWarrior.moneyGained * BigInt(PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].moneyMultPct)) /
      100n,
  );
  assert.equal(
    wkImmortal.xpGained,
    Math.min(800 * 2, Math.round((wkWarrior.xpGained * PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].xpMultPct) / 100)),
  );
  assert.equal(
    wkImmortal.limitGained - wkWarrior.limitGained,
    Math.min(4, PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].extraLimit),
  );

  // Keep U1 at 0 XP so monthly compares pure Warrior (1x) vs Immortal [MAX] (5x)
  const u1Prof = h.profiles.get(U1);
  if (u1Prof) u1Prof.experience = 0;

  const moWarrior = await periodic.claimMonthly(GID, U1, tNow);
  const moImmortal = await periodic.claimMonthly(GID, U2, tNow);
  assert.equal(
    moImmortal.moneyGained,
    (moWarrior.moneyGained * BigInt(PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].moneyMultPct)) /
      100n,
  );
});

void test("Phase B3: overdue .pinjol blocks .transfer and seizes 50% of .panenproperti income", async () => {
  const t0 = new Date("2026-11-29T14:00:00+07:00");
  const t0Ms = t0.getTime();
  let state = createDefaultRpgState();
  state = withLoan(state, {
    principal: "10000000",
    interest: "2000000",
    borrowedAt: t0Ms - 5 * 24 * 3_600_000,
    dueAt: t0Ms - 3_600_000, // overdue 1h! (total due = 12M)
  });
  state = withPropertyDelta(state, "warung", 10); // 45_000n/h
  state = withPropertyHarvestAt(state, t0Ms - 10 * 3_600_000); // 450_000n gross

  const h = createPhaseBHarness([
    { userJid: U1, moneyBalance: 50_000_000n, rpgState: serializeRpgState(state) as never },
    { userJid: U2, moneyBalance: 5_000_000n },
  ]);

  const walletBank = new WalletBankService(h.profileRepo, h.txRepo, h.db as never);
  await assert.rejects(
    () => walletBank.transferMoney(GID, U1, U2, 1_000_000n, t0, { recipientIsMember: true }),
    /Tagihan pinjol aktif/i,
  );

  const expansion = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );
  const harvest = await expansion.harvestProperties(GID, U1, t0);
  // Gross 560rb (10 * 5_600n * 10h) -> 5% tax = 28rb -> net before seizure = 532_000n -> 50% seized = 266_000n -> harvestedMoney = 266_000n
  assert.equal(harvest.operationalTax, 28_000n);
  assert.equal(harvest.harvestedMoney, 266_000n);
  const loanAfter = parseRpgState(h.profiles.get(U1)?.rpgState).loan;
  const totalDueAfter = BigInt(loanAfter?.principal ?? "0") + BigInt(loanAfter?.interest ?? "0");
  assert.equal(totalDueAfter < 12_000_000n, true);
});
