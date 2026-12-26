import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile } from "@prisma/client";
import { commandRouter } from "../src/commands";
import { LeaderboardService } from "../src/services/member/leaderboard.service";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import { AUTO_WEALTH_TAX_THRESHOLD, computeAutoWealthTax, resolveAutoWealthTaxBps } from "../src/services/rpg/autoWealthTax";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { createDefaultRpgState, getPendingWealthTax, parseRpgState, serializeRpgState, withDeposito, withPropertyDelta, withPropertyHarvestAt, withStartup } from "../src/services/rpg/rpgState";
import { computeMemberNetWorthBreakdown, rankProfilesByNetWorth, selectNonTop10NetWorthCandidates } from "../src/services/rpg/netWorth";
import { PROPERTY_MAP } from "../src/services/rpg/rpgExpansionCatalog";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { PoliticsClanAnalyticsService } from "../src/services/rpg/politicsClanAnalytics.service";
import { GROUP_JID, must, buildProfile, createUnifiedEconomyHarness } from "./helpers/economyRebalance.fixture";

void test("Fase 1: Net Worth leaderboard & .topnetworth/.top networth commands rank full assets accurately", async () => {
  assert.equal(commandRouter.has("topnetworth"), true);
  assert.equal(commandRouter.has("topaset"), true);
  assert.equal(commandRouter.has("top"), true);

  let stateA = createDefaultRpgState();
  stateA = withPropertyDelta(stateA, "pulau", 1);
  const stateB = createDefaultRpgState();

  const pA = buildProfile({
    userJid: "628111@s.whatsapp.net",
    moneyBalance: 5_000_000n,
    bankBalance: 0n,
    rpgState: serializeRpgState(stateA) as GroupMemberProfile["rpgState"],
  });
  const pB = buildProfile({
    userJid: "628222@s.whatsapp.net",
    moneyBalance: 100_000_000n,
    bankBalance: 0n,
    rpgState: serializeRpgState(stateB) as GroupMemberProfile["rpgState"],
  });

  const lb = new LeaderboardService({
    listTopByExperience: () => Promise.resolve([]),
    listTopByPoints: () => Promise.resolve([]),
    getPositionByExperience: () => Promise.resolve(1),
    getPositionByPoints: () => Promise.resolve(1),
    listAllByGroup: () => Promise.resolve([pB, pA]),
  });

  const res = await lb.getTopNetWorth(GROUP_JID, "628222@s.whatsapp.net");
  const top1 = must(res.entries[0]);
  const top2 = must(res.entries[1]);
  assert.equal(top1.userJid, "628111@s.whatsapp.net");
  assert.equal(top2.userJid, "628222@s.whatsapp.net");
  const pulauPrice = PROPERTY_MAP.get("pulau")?.price ?? 0n;
  assert.equal(top1.value, 5_000_000n + (pulauPrice * 65n) / 100n);
});

void test("Fase 1: Reworked .sedekah distributes randomly to Non-Top-10 Net Worth only and keeps treasury unchanged", async () => {
  const list: GroupMemberProfile[] = [];
  for (let i = 1; i <= 14; i += 1) {
    const jid = `6280000${String(i).padStart(3, "0")}@s.whatsapp.net`;
    const isTop10 = i <= 10;
    list.push(
      buildProfile({
        userJid: jid,
        moneyBalance: isTop10 ? BigInt(20 - i) * 1_000_000_000n : BigInt(15 - i) * 500_000n,
        messageCount: 25,
      }),
    );
  }

  const h = createUnifiedEconomyHarness(list, 20_000_000_000_000n);
  const arena = new ArenaGiveawayShopService(
    h.profileRepo,
    h.txRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );

  const donorJid = must(list[0]).userJid;
  const sedekah = await arena.donateToTreasury(GROUP_JID, donorJid, 5_000_000n, Date.parse("2026-11-28T06:00:00Z"));
  assert.equal(sedekah.amountDonated, 5_000_000n);
  assert.equal(sedekah.distributedTotal, 5_000_000n);
  assert.equal(sedekah.usedSmallGroupFallback, true);
  assert.equal(h.getTenant().treasuryBalance, 20_000_000_000_000n);

  const eligibleSmall = new Set(list.slice(4).map((p) => p.userJid));
  assert.ok(sedekah.recipients.length >= 1);
  for (const r of sedekah.recipients) {
    assert.equal(eligibleSmall.has(r.userJid), true);
  }

  const smallList = list.slice(0, 8);
  const sel = selectNonTop10NetWorthCandidates(smallList, [donorJid]);
  assert.equal(sel.usedSmallGroupFallback, true);
  assert.ok(sel.candidates.length > 0);
  assert.ok(sel.candidates.every((c) => c.rank > 2 && c.profile.userJid !== donorJid));

  // Sedekah 200 juta dibatasi batas giveaway harian penerima Rp 5 Jt/hari/orang (maks 50 Jt ke 10 org, sisanya di-refund ke donatur).
  const bigList: GroupMemberProfile[] = [];
  for (let i = 1; i <= 22; i += 1) {
    const jid = `6285550${String(i).padStart(3, "0")}@s.whatsapp.net`;
    const isTop10 = i <= 10;
    bigList.push(
      buildProfile({
        userJid: jid,
        moneyBalance: isTop10 ? BigInt(30 - i) * 1_000_000_000n : 500_000n,
        messageCount: i === 11 ? 50 : isTop10 ? 100 : 0, // hanya 1 non-Top-10 yang aktif chat
      }),
    );
  }
  const hBig = createUnifiedEconomyHarness(bigList, 20_000_000_000_000n);
  const arenaBig = new ArenaGiveawayShopService(
    hBig.profileRepo,
    hBig.txRepo,
    { intBetween: (min) => min, chance: () => false },
    hBig.db,
  );
  const donorBig = must(bigList[0]).userJid;
  const bigSedekah = await arenaBig.donateToTreasury(GROUP_JID, donorBig, 200_000_000n, Date.parse("2026-11-28T06:00:00Z"));
  assert.ok(bigSedekah.distributedTotal > 0n && bigSedekah.distributedTotal <= 50_000_000n);
  assert.equal(bigSedekah.amountDonated, bigSedekah.distributedTotal);
  assert.equal(bigSedekah.recipients.length, 10);
});

void test("Fase 1: .bansos & .danarakyat drain Treasury daily WIB only for Non-Top-10 Net Worth (anti-spam)", async () => {
  assert.equal(commandRouter.has("danarakyat"), true);

  const list: GroupMemberProfile[] = [];
  for (let i = 1; i <= 14; i += 1) {
    const jid = `6281110${String(i).padStart(3, "0")}@s.whatsapp.net`;
    list.push(
      buildProfile({
        userJid: jid,
        level: 20,
        experience: 5_000,
        moneyBalance: i <= 10 ? BigInt(20 - i) * 500_000_000n : 500_000n,
        messageCount: 15,
      }),
    );
  }

  const treasuryInit = 20_000_000_000_000n;
  const h = createUnifiedEconomyHarness(list, treasuryInit);
  const economy = new RpgEconomyService(
    h.profileRepo,
    h.txRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );
  const politics = new PoliticsClanAnalyticsService(
    h.profileRepo,
    h.txRepo,
    {} as never,
    {} as never,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );

  const day1Morning = new Date("2026-11-29T01:00:00.000Z"); // 08:00 WIB
  const day1Night = new Date("2026-11-29T16:30:00.000Z"); // 23:30 WIB (same WIB day!)
  const day2Morning = new Date("2026-11-29T17:30:00.000Z"); // 00:30 WIB next day

  const presJid = must(list[0]).userJid;
  const voterJid = must(list[1]).userJid;
  const poorJid = must(list[11]).userJid;

  await assert.rejects(() => economy.claimBansos(GROUP_JID, presJid, day1Morning), /Top 4 Sultan/i);

  const b1 = await economy.claimBansos(GROUP_JID, poorJid, day1Morning);
  assert.equal(b1.povertyBonus, true);
  assert.equal(b1.moneyGained, 100_000n);
  assert.equal(h.getTenant().treasuryBalance, treasuryInit - 100_000n);

  await assert.rejects(
    () => economy.claimBansos(GROUP_JID, poorJid, day1Night),
    /sudah mengambil bansos hari ini/i,
  );

  await politics.inspectOrStartElection(GROUP_JID, presJid, day1Morning);
  await politics.registerCandidate(GROUP_JID, presJid, "Bantu Rakyat", day1Morning);
  await politics.castVote(GROUP_JID, voterJid, presJid, day1Morning);
  for (const i of [12, 13]) {
    await politics.castVote(GROUP_JID, `6281110${String(i).padStart(3, "0")}@s.whatsapp.net`, presJid, day1Morning);
  }
  const day1After6h = new Date(day1Morning.getTime() + 6 * 3_600_000 + 1_000);
  await politics.finalizeElection(GROUP_JID, true, day1After6h);

  const treasuryBeforeDana = h.getTenant().treasuryBalance;
  const dr = await politics.distributePeopleSubsidy(GROUP_JID, presJid, 10_000_000n, day1Morning);
  assert.equal(dr.recipients.length, 10);
  assert.equal(dr.perMember, 500_000n);
  assert.equal(dr.distributedTotal, 5_000_000n);
  // 6 dari 10 penerima (rank 5-10, Net Worth >= Rp 5 M) memicu auto daily wealth tax (6 x Rp 30 jt = +Rp 180 jt) ke Kas Negara via applyIncomePolicyInTx
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforeDana - 5_000_000n + 180_000_000n);

  await assert.rejects(
    () => politics.distributePeopleSubsidy(GROUP_JID, presJid, 5_000_000n, day1Night),
    /sudah dicairkan/i,
  );
  const dr2 = await politics.distributePeopleSubsidy(GROUP_JID, presJid, 5_000_000n, day2Morning);
  assert.equal(dr2.distributedTotal, 5_000_000n);
});

void test("Fase 1 + V3.5: Net Worth progressive tax (0.35%-1.35%, maks Rp 30 jt/hari) debits Bank -> Dompet -> pendingWealthTax (Deposito kebal) settled on .panen/.dividen", async () => {
  assert.equal(resolveAutoWealthTaxBps(AUTO_WEALTH_TAX_THRESHOLD), 0n);
  assert.equal(resolveAutoWealthTaxBps(400_000_000n), 35n);
  assert.equal(resolveAutoWealthTaxBps(650_000_000n), 75n);
  assert.equal(resolveAutoWealthTaxBps(650_000_001n), 135n);
  assert.equal(computeAutoWealthTax(300_000_000n), 350_000n);
  assert.equal(computeAutoWealthTax(500_000_000n), 1_450_000n);
  assert.equal(computeAutoWealthTax(1_000_000_000n), 7_300_000n);
  assert.equal(computeAutoWealthTax(4_000_000_000n), 30_000_000n);
  assert.equal(computeAutoWealthTax(500_000_000_000n), 30_000_000n);

  const day1 = new Date("2026-11-29T03:00:00.000Z"); // 10:00 WIB
  const day1Plus6h = new Date(day1.getTime() + 6 * 60 * 60 * 1000); // 16:00 WIB (masih hari WIB sama)

  let stateSultan = createDefaultRpgState();
  stateSultan = withPropertyDelta(stateSultan, "warung", 2);
  stateSultan = withPropertyHarvestAt(stateSultan, day1.getTime());
  stateSultan = {
    ...stateSultan,
    crypto: { ...stateSultan.crypto, BTC: 1_500 },
  };
  stateSultan = withDeposito(stateSultan, {
    principal: "5000000",
    depositedAt: day1.getTime(),
    ratePercent: 0.5,
  });
  stateSultan = withStartup(stateSultan, {
    name: "PT Sultan",
    level: 10,
    employees: 50,
    lastDividendAt: 0,
  });

  const sultanProfile = buildProfile({
    userJid: "6281999@s.whatsapp.net",
    level: 70,
    moneyBalance: 0n,
    bankBalance: 10_000_000n,
    rpgState: serializeRpgState(stateSultan) as GroupMemberProfile["rpgState"],
  });
  const list: GroupMemberProfile[] = [sultanProfile];
  for (let i = 2; i <= 12; i += 1) {
    list.push(
      buildProfile({
        userJid: `628100${String(i)}@s.whatsapp.net`,
        level: 20,
        moneyBalance: i === 12 ? 150_000_000n : 3_000_000_000n - BigInt(i) * 100_000_000n,
      }),
    );
  }
  const belowThresholdJid = must(list[11]).userJid;

  const h = createUnifiedEconomyHarness(list, 1_000_000_000n);
  const dailySvc = new DailyClaimService(
    undefined,
    h.profileRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );
  const expSvc = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    {} as never,
    {} as never,
    h.db,
  );
  const careerSvc = new CareerPrestigeService(h.profileRepo, h.txRepo, expSvc, h.db);

  const dailyBelowThreshold = await dailySvc.claimDaily(GROUP_JID, belowThresholdJid, day1);
  assert.equal(dailyBelowThreshold.autoWealthTaxPaid, 0n);

  const breakdown = computeMemberNetWorthBreakdown(sultanProfile, day1);
  assert.ok(breakdown.netWorth > 2_000_000_000n);
  const treasuryBefore = h.getTenant().treasuryBalance;

  const dailySultan = await dailySvc.claimDaily(GROUP_JID, sultanProfile.userJid, day1);
  const savedAfterDaily = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const parsedAfterDaily = parseRpgState(savedAfterDaily.rpgState);

  assert.equal(savedAfterDaily.bankBalance, 0n);
  assert.equal(savedAfterDaily.moneyBalance, 0n);
  assert.equal(parsedAfterDaily.deposito?.principal, "5000000");
  const pendingBeforeHarvest = getPendingWealthTax(parsedAfterDaily);
  assert.ok(pendingBeforeHarvest > 0n);
  assert.equal(dailySultan.autoWealthTaxPaid, 10_000_000n + dailySultan.moneyGained);
  assert.equal(h.getTenant().treasuryBalance, treasuryBefore + dailySultan.autoWealthTaxPaid);

  const treasuryBeforeHarvest = h.getTenant().treasuryBalance;
  const harvest = await expSvc.harvestProperties(GROUP_JID, sultanProfile.userJid, day1Plus6h);
  const savedAfterHarvest = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const pendingAfterHarvest = getPendingWealthTax(parseRpgState(savedAfterHarvest.rpgState));
  assert.ok(pendingAfterHarvest < pendingBeforeHarvest);
  assert.ok(h.getTenant().treasuryBalance > treasuryBeforeHarvest + harvest.operationalTax);

  await careerSvc.claimDividend(GROUP_JID, sultanProfile.userJid, day1Plus6h);
  const savedAfterDiv = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const pendingAfterDiv = getPendingWealthTax(parseRpgState(savedAfterDiv.rpgState));
  assert.ok(pendingAfterDiv < pendingAfterHarvest);

  const ranked = rankProfilesByNetWorth(Array.from(h.profiles.values()), day1Plus6h);
  assert.equal(ranked[0]?.profile.userJid, "6281999@s.whatsapp.net");
});

void test("Fase 1: .pajaktop targets Top 10 by Net Worth and includes Deposito principal", async () => {
  const list: GroupMemberProfile[] = [];
  let s1 = createDefaultRpgState();
  s1 = withPropertyDelta(s1, "pulau", 1);
  s1 = withDeposito(s1, {
    principal: "50000000",
    depositedAt: Date.now() - 86_400_000,
    ratePercent: 0.5,
  });
  list.push(
    buildProfile({
      userJid: "62820001@s.whatsapp.net",
      moneyBalance: 10_000_000n,
      bankBalance: 20_000_000n,
      rpgState: serializeRpgState(s1) as GroupMemberProfile["rpgState"],
    }),
  );
  for (let i = 2; i <= 12; i += 1) {
    list.push(
      buildProfile({
        userJid: `628200${String(i).padStart(2, "0")}@s.whatsapp.net`,
        moneyBalance: BigInt(15 - i) * 10_000_000n,
        bankBalance: 0n,
      }),
    );
  }

  const h = createUnifiedEconomyHarness(list, 1_000_000_000n);
  const econ = new RpgEconomyService(h.profileRepo, h.txRepo, undefined, h.db);

  const taxRes = await econ.collectTopWealthTax(GROUP_JID, 45, "6289999@s.whatsapp.net");
  assert.equal(taxRes.taxedMembers.length, 10);
  const first = must(taxRes.taxedMembers[0]);
  assert.equal(first.userJid, "62820001@s.whatsapp.net");
  assert.equal(first.walletTax, 10_000_000n);
  assert.equal(first.bankTax, 20_000_000n);
  assert.equal(first.depositoTax, 50_000_000n);
  assert.equal(first.totalTax, 80_000_000n);

  const savedFirst = must(h.profiles.get(`${GROUP_JID}:62820001@s.whatsapp.net`));
  const stateAfterTax = parseRpgState(savedFirst.rpgState);
  assert.equal(stateAfterTax.deposito, null);
  assert.ok(BigInt(stateAfterTax.pendingWealthTax) > 0n);
  assert.equal(h.profiles.get(`${GROUP_JID}:62820011@s.whatsapp.net`)?.moneyBalance, 40_000_000n);
});
