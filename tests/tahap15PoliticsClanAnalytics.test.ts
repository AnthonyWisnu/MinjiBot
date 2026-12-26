import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberTransaction,
} from "@prisma/client";
import { commandRouter } from "../src/commands/index";
import { menuService } from "../src/services/menu/menu.service";
import {
  BUDGET_COOLDOWN_MS,
  CANDIDATE_REGISTRATION_FEE,
  CLAN_WAR_WIN_BONUS_MONEY,
  CLAN_WAR_WIN_BONUS_XP,
  COUP_COST,
  COUP_GROUP_COOLDOWN_MS,
  COUP_SUCCESS_XP,
  ELECTION_DURATION_MS,
  getClanUpgradeCost,
  PRESIDENCY_INAUGURATION_XP,
  VOTE_PARTICIPATION_XP,
} from "../src/services/rpg/politicsClanAnalytics.service";
import { parseRpgState } from "../src/services/rpg/rpgState";
import {
  GROUP_JID,
  USER_A,
  USER_B,
  USER_C,
  USER_D,
  makeProfile,
  makeClan,
} from "./helpers/politicsProfile.fixture";
import { createHarness } from "./helpers/politicsAnalytics.fixture";

describe("Tahap 15: Politik Grup, Geng War & Analisis Progres", () => {
  it("mendaftarkan seluruh 14 command utama & alias di CommandRouter serta katalog Menu", () => {
    const primaryCommands = [
      "pemilu",
      "daftarcalon",
      "coblos",
      "presiden",
      "bagianggaran",
      "kudeta",
      "gengupgrade",
      "gengbuff",
      "gengwar",
      "bandingkan",
      "targetrank",
      "riwayat",
      "statistik",
      "halloffame",
    ];
    const sampleAliases = [
      "pilpres",
      "capres",
      "votecapres",
      "istana",
      "subsidi",
      "gulingkan",
      "upgradegeng",
      "buffgeng",
      "peranggeng",
      "compare",
      "vs",
      "cekrank",
      "mutasi",
      "statku",
      "hof",
      "kehormatan",
    ];

    for (const cmd of [...primaryCommands, ...sampleAliases]) {
      assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar`);
    }

    const catalog = menuService.getSearchableCatalog();
    for (const cmd of primaryCommands) {
      assert.equal(
        catalog.some((entry) => entry.primaryCommand === cmd),
        true,
        `Command .${cmd} harus muncul di katalog menu`,
      );
    }
  });

  it("menjalankan siklus Pemilu lengkap: mulai -> daftar calon -> coblos (+50 XP) -> lantik -> bagianggaran", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-02T05:00:00Z") });
    const voterE = "628555555551@s.whatsapp.net";
    const h = createHarness({
      profiles: [
        makeProfile(USER_A, { moneyBalance: 100_000_000n, level: 16, experience: 3_000 }),
        makeProfile(USER_B, { moneyBalance: 50_000_000n, level: 15, experience: 2_600 }),
        makeProfile(USER_C, { moneyBalance: 10_000_000n, level: 10, experience: 1_400 }),
        makeProfile(USER_D, { moneyBalance: 10_000_000n, level: 12, experience: 1_800 }),
        makeProfile(voterE, { moneyBalance: 10_000_000n, level: 12, experience: 1_800 }),
      ],
      treasury: 1_000_000_000n,
    });
    const t0 = new Date("2026-11-28T05:00:00Z");

    const started = await h.service.inspectOrStartElection(GROUP_JID, USER_A, t0);
    assert.equal(started.mode, "started");

    const regA = await h.service.registerCandidate(
      GROUP_JID,
      USER_A,
      "Subsidi rata untuk semua!",
      t0,
    );
    assert.equal(regA.candidateNumber, 1);
    assert.equal(regA.feePaid, CANDIDATE_REGISTRATION_FEE);
    assert.equal(h.profileMap.get(USER_A)?.moneyBalance, 100_000_000n - CANDIDATE_REGISTRATION_FEE);
    assert.equal(h.getTreasury(), 1_000_000_000n + CANDIDATE_REGISTRATION_FEE);

    await h.service.registerCandidate(GROUP_JID, USER_B, "Anti pajak tinggi", t0);

    const voteC = await h.service.castVote(GROUP_JID, USER_C, 1, t0);
    assert.equal(voteC.candidateJid, USER_A);
    assert.equal(voteC.xpGained, VOTE_PARTICIPATION_XP);
    assert.equal(h.profileMap.get(USER_C)?.experience, 1_400 + VOTE_PARTICIPATION_XP);

    await assert.rejects(
      () => h.service.castVote(GROUP_JID, USER_C, USER_B, t0),
      /sudah menggunakan hak suara/i,
    );

    await assert.rejects(
      () => h.service.finalizeElection(GROUP_JID, true, t0),
      /minimal 6 jam/,
    );
    const tAfter6h = new Date(t0.getTime() + 6 * 3_600_000 + 1_000);
    await assert.rejects(
      () => h.service.finalizeElection(GROUP_JID, true, tAfter6h),
      /minimal 3 pemilih/,
    );
    await h.service.castVote(GROUP_JID, USER_D, USER_A, t0);
    await h.service.castVote(GROUP_JID, voterE, USER_B, t0);
    const fin = await h.service.finalizeElection(GROUP_JID, true, tAfter6h);
    assert.equal(fin.winnerJid, USER_A);
    assert.equal(fin.winnerVotes, 2);
    assert.equal(fin.xpAwarded, PRESIDENCY_INAUGURATION_XP);
    assert.equal(
      h.profileMap.get(USER_A)?.experience,
      3_000 + PRESIDENCY_INAUGURATION_XP,
    );

    // Non-president tidak boleh bagianggaran
    await assert.rejects(
      () => h.service.distributeBudget(GROUP_JID, USER_B, 20_000_000n, t0),
      /Hanya Presiden Grup/i,
    );

    const budget = await h.service.distributeBudget(GROUP_JID, USER_A, 5_000_000n, t0);
    assert.equal(budget.recipients.length, 4);
    assert.equal(budget.perMember, 350_000n);
    assert.equal(h.profileMap.get(USER_C)?.moneyBalance, 10_350_000n);

    // Cooldown 12 jam
    await assert.rejects(
      () =>
        h.service.distributeBudget(GROUP_JID, USER_A, 5_000_000n, new Date(t0.getTime() + 60_000)),
      /Tunggu/i,
    );
    const budget2 = await h.service.distributeBudget(
      GROUP_JID,
      USER_A,
      5_000_000n,
      new Date(t0.getTime() + BUDGET_COOLDOWN_MS + 1000),
    );
    assert.equal(budget2.distributedTotal, 1_400_000n);
  });

  it("menangani kudeta gagal (masuk penjara 15 menit) dan kudeta berhasil (ganti presiden)", async () => {
    const h = createHarness({
      profiles: [
        makeProfile(USER_A, { moneyBalance: 200_000_000n, level: 30, experience: 7_500 }),
        makeProfile(USER_B, { moneyBalance: 200_000_000n, level: 30, experience: 7_300 }),
        makeProfile(USER_C, { level: 15 }),
        makeProfile(USER_D, { level: 15 }),
      ],
      treasury: 500_000_000n,
      fixedRandom: 0.9, // fail (> 0.35)
    });
    const t0 = new Date("2026-11-28T06:00:00Z");

    await h.service.inspectOrStartElection(GROUP_JID, USER_A, t0);
    await h.service.registerCandidate(GROUP_JID, USER_A, "Maju terus", t0);
    for (const voter of [USER_B, USER_C, USER_D]) {
      await h.service.castVote(GROUP_JID, voter, USER_A, t0);
    }
    await h.service.finalizeElection(
      GROUP_JID,
      true,
      new Date(t0.getTime() + ELECTION_DURATION_MS + 1000),
    );

    const tFail = new Date(t0.getTime() + ELECTION_DURATION_MS + 5_000);
    const failed = await h.service.attemptCoup(GROUP_JID, USER_B, tFail);
    assert.equal(failed.success, false);
    assert.equal(failed.jailMinutes, 15);
    assert.equal(failed.coupsRepelled, 1);
    assert.equal(h.profileMap.get(USER_B)?.moneyBalance, 200_000_000n - COUP_COST);
    const stateB = parseRpgState(h.profileMap.get(USER_B)?.rpgState);
    assert.ok(stateB.jailedUntil > tFail.getTime());

    // Setelah cooldown kudeta & bebas penjara -> roll < 0.35 berhasil!
    h.setRandom(0.1);
    const tSuccess = new Date(tFail.getTime() + COUP_GROUP_COOLDOWN_MS + 60_000);
    const beforeCoup = new Date(tSuccess.getTime() - 1_000);
    await h.service.distributeBudget(GROUP_JID, USER_A, 5_000_000n, beforeCoup);
    await h.service.distributePeopleSubsidy(GROUP_JID, USER_A, 5_000_000n, beforeCoup);
    const succeeded = await h.service.attemptCoup(GROUP_JID, USER_B, tSuccess);
    assert.equal(succeeded.success, true);
    assert.equal(succeeded.xpGained, COUP_SUCCESS_XP);
    assert.equal(h.service.getActivePresident(GROUP_JID, tSuccess)?.presidentJid, USER_B);
    assert.equal(h.service.getActivePresident(GROUP_JID, tSuccess)?.viaCoup, true);
    await assert.rejects(
      () => h.service.distributeBudget(GROUP_JID, USER_B, 5_000_000n, tSuccess),
      /Tunggu/i,
    );
    await assert.rejects(
      () => h.service.distributePeopleSubsidy(GROUP_JID, USER_B, 10_000_000n, tSuccess),
      /hari ini/i,
    );
  });

  it("menjalankan Upgrade Geng, Buff Geng, dan Perang Geng dengan rampasan kas & bonus member", async () => {
    const clanA = makeClan({
      id: "clan-a",
      name: "Garuda Merah",
      slug: "garuda-merah",
      leaderJid: USER_A,
      memberJids: [USER_A, USER_B, "628555555555@s.whatsapp.net"],
      treasuryBalance: 400_000_000n,
      level: 1,
      warWins: 0,
    });
    const clanB = makeClan({
      id: "clan-b",
      name: "Elang Biru",
      slug: "elang-biru",
      leaderJid: USER_C,
      memberJids: [USER_C, USER_D, "628666666666@s.whatsapp.net"],
      treasuryBalance: 200_000_000n,
      level: 1,
      warWins: 0,
    });

    const h = createHarness({
      profiles: [
        makeProfile(
          USER_A,
          { level: 25, moneyBalance: 50_000_000n, experience: 5_000 },
          {
            hp: 40,
            tools: {
              sword: { level: 5, durability: 100 },
              armor: { level: 3, durability: 100 },
              pickaxe: { level: 0, durability: 0 },
              fishingrod: { level: 0, durability: 0 },
            },
          },
        ),
        makeProfile(USER_B, { level: 20, moneyBalance: 50_000_000n, experience: 4_000 }),
        makeProfile(USER_C, { level: 15, moneyBalance: 50_000_000n, experience: 500 }),
        makeProfile(USER_D, { level: 15 }),
        makeProfile("628555555555@s.whatsapp.net", { level: 15 }),
        makeProfile("628666666666@s.whatsapp.net", { level: 15 }),
      ],
      clans: [clanA, clanB],
      fixedRandom: 0.5,
    });

    const t0 = new Date("2026-11-28T07:00:00Z");
    const upgradeCost = getClanUpgradeCost(1);
    const up = await h.service.upgradeClan(GROUP_JID, USER_A);
    assert.equal(up.oldLevel, 1);
    assert.equal(up.newLevel, 2);
    assert.equal(up.costPaid, upgradeCost);
    assert.equal(h.clanMap.get("clan-a")?.level, 2);
    assert.equal(h.clanMap.get("clan-a")?.treasuryBalance, 400_000_000n - upgradeCost);

    const buff = await h.service.claimClanBuff(GROUP_JID, USER_A, t0);
    assert.equal(buff.hpAfter, 100);
    assert.equal(buff.buffMinutesAdded, 25); // 15 + 2*5
    assert.equal(buff.xpGained, 70); // 40 + 2*15
    assert.ok(parseRpgState(h.profileMap.get(USER_A)?.rpgState).buffs.jamukuat > t0.getTime());

    const war = await h.service.startClanWar(GROUP_JID, USER_A, "Elang Biru", t0);
    assert.equal(war.attackerWon, true);
    assert.equal(war.winnerClanName, "Garuda Merah");
    assert.equal(war.winnerWarWins, 1);
    assert.equal(war.treasuryLoot, 15_000_000n); // 12% of 200jt capped at CLAN_WAR_MAX_LOOT (15jt)
    assert.equal(war.rewardedMemberJids.length, 3);
    assert.equal(h.profileMap.get(USER_B)?.moneyBalance, 50_000_000n + CLAN_WAR_WIN_BONUS_MONEY);
    assert.equal(h.profileMap.get(USER_B)?.experience, 4_000 + CLAN_WAR_WIN_BONUS_XP);
    assert.equal(h.clanMap.get("clan-b")?.treasuryBalance, 200_000_000n - war.treasuryLoot);
    assert.equal(war.warTax, 1_500_000n); // 10% war tax to Kas Negara
    assert.equal(
      h.clanMap.get("clan-a")?.treasuryBalance,
      400_000_000n - upgradeCost + war.treasuryLoot - (war.warTax ?? 0n) - 3n * CLAN_WAR_WIN_BONUS_MONEY,
    );
  });

  it("menyediakan analisis Head-to-Head (.bandingkan), Target Rank, Riwayat Mutasi, Statistik, & Hall of Fame", async () => {
    const clanTop = makeClan({
      id: "clan-top",
      name: "Naga Emas",
      slug: "naga-emas",
      leaderJid: USER_A,
      memberJids: [USER_A, USER_D],
      treasuryBalance: 900_000_000n,
      level: 4,
      warWins: 5,
    });
    const profA = makeProfile(
      USER_A,
      {
        level: 16,
        experience: 16_000,
        moneyBalance: 1_000_000_000n,
        bankBalance: 500_000_000n,
        totalGamesWon: 40,
        totalGamesPlayed: 50,
        longestStreak: 14,
      },
      {
        prestige: 2,
        totalDonated: "250000000",
        career: { jobId: "programmer", level: 3, shiftsDone: 15 },
      },
    );
    const profB = makeProfile(
      USER_B,
      {
        level: 4,
        experience: 300,
        moneyBalance: 20_000_000n,
        bankBalance: 10_000_000n,
        totalGamesWon: 2,
        totalGamesPlayed: 10,
        longestStreak: 2,
      },
      { prestige: 0, totalDonated: "0" },
    );
    const sampleTx: GroupMemberTransaction = {
      id: "tx-seed-1",
      profileId: profA.id,
      groupJid: GROUP_JID,
      userJid: USER_A,
      actorJid: null,
      targetUserJid: null,
      asset: MemberTransactionAsset.MONEY,
      type: MemberTransactionType.RPG_EARN,
      amount: 3_000_000n,
      balanceBefore: 997_000_000n,
      balanceAfter: 1_000_000_000n,
      feature: null,
      correlationId: "corr-1",
      idempotencyKey: null,
      metadata: null,
      note: "kerja",
      createdAt: new Date("2026-11-28T03:30:00Z"),
    };

    const h = createHarness({
      profiles: [profA, profB],
      clans: [clanTop],
      transactions: [sampleTx],
    });

    const cmp = await h.service.comparePlayers(GROUP_JID, USER_A, USER_B);
    assert.equal(cmp.overallWinnerJid, USER_A);
    assert.equal(cmp.leftWins, 7);
    assert.equal(cmp.rightWins, 0);

    const target = await h.service.getTargetRank(GROUP_JID, USER_B);
    assert.equal(target.currentRank, "Warrior");
    assert.equal(target.nextRank, "Elite");
    assert.equal(target.xpToNextRank, 200);
    assert.ok(target.upcomingMilestones.length > 0);
    assert.equal(
      target.upcomingMilestones.some((m) => m.requiredLevel === 30),
      true,
    ); // Startup Lv.30

    const hist = await h.service.getTransactionHistory(GROUP_JID, USER_A, 5);
    assert.equal(hist.entries.length, 1);
    assert.equal(hist.entries[0]?.label, "Penghasilan RPG");
    assert.equal(hist.entries[0]?.amount, 3_000_000n);

    const stat = await h.service.getPlayerStatistics(GROUP_JID, USER_A);
    assert.equal(stat.rank, "Grandmaster");
    assert.equal(stat.winRatePercent, 80);
    assert.equal(stat.wealthRank, 1);
    assert.match(stat.clanLabel, /Naga Emas/);

    const hof = await h.service.getHallOfFame(GROUP_JID);
    assert.equal(hof.richest?.userJid, USER_A);
    assert.equal(hof.topPrestige?.prestige, 2);
    assert.equal(hof.topClan?.name, "Naga Emas");
    assert.equal(hof.topClan?.warWins, 5);
  });
});
