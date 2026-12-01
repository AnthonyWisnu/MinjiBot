import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OpenRouterService } from "../src/services/ai/openRouter.service";
import { SocialEconomyService } from "../src/services/fun/socialEconomy.service";
import { GroupToolsService } from "../src/services/group/groupTools.service";
import {
  ArenaGiveawayShopService,
  DANA_KAGET_TTL_MS,
} from "../src/services/rpg/arenaGiveawayShop.service";
import { PoliticsClanAnalyticsService } from "../src/services/rpg/politicsClanAnalytics.service";
import { parseRpgState } from "../src/services/rpg/rpgState";
import { MAX_SAFE_MONEY_BIGINT } from "../src/utils/currency";
import {
  GROUP_JID,
  USER_A,
  USER_B,
  USER_C,
  createZeroLossHarness,
} from "./helpers/zeroLossPersistence.fixture";

void describe("Zero-Loss Persistence Hardening (Anti Hilang Data Saat Restart)", () => {
  void it("menyimpan refund sampai saldo pembuat memiliki ruang yang cukup", async () => {
    const h = createZeroLossHarness();
    h.seedProfile(USER_A, { moneyBalance: 100_000_000n });
    const arena = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    const t0 = 1_795_830_000_000;
    await arena.createDanaKaget(GROUP_JID, USER_A, 10_000_000n, 2, t0);
    const creator = h.profiles.get(USER_A);
    assert.ok(creator);
    creator.moneyBalance = MAX_SAFE_MONEY_BIGINT;

    await assert.rejects(
      () => arena.refundExpiredDropsForGroup(GROUP_JID, t0 + DANA_KAGET_TTL_MS + 1),
      /terlalu penuh/,
    );
    assert.equal(BigInt(parseRpgState(creator.rpgState).totalDonated), 10_000_000n);

    creator.moneyBalance = MAX_SAFE_MONEY_BIGINT - 10_000_000n;
    const refund = await arena.refundExpiredDropsForGroup(GROUP_JID, t0 + DANA_KAGET_TTL_MS + 2);
    assert.equal(refund.moneyRefunded, 10_000_000n);
    assert.equal(BigInt(parseRpgState(h.profiles.get(USER_A)?.rpgState).totalDonated), 0n);
  });

  void it("Dana Kaget & Poin Kaget bertahan setelah restart, bisa diklaim, dan auto-refund sisa secara idempoten saat kedaluwarsa", async () => {
    const h = createZeroLossHarness();
    h.seedProfile(USER_A, { moneyBalance: 100_000_000n, pointsBalance: 500 });
    h.seedProfile(USER_B, { moneyBalance: 10_000_000n, pointsBalance: 100 });
    h.seedProfile(USER_C, { moneyBalance: 10_000_000n, pointsBalance: 100 });

    const t0 = 1_795_830_000_000;
    const arena1 = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );

    // USER_A buat Dana Kaget 10jt untuk 3 orang & Poin Kaget 300 poin untuk 3 orang
    await arena1.createDanaKaget(GROUP_JID, USER_A, 10_000_000n, 3, t0);
    await arena1.createPoinKaget(GROUP_JID, USER_A, 300, 3, t0);

    assert.equal(h.profiles.get(USER_A)?.moneyBalance, 90_000_000n);
    assert.equal(h.profiles.get(USER_A)?.pointsBalance, 200);

    // ---- SIMULASI RESTART BOT ----
    const arena2 = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );

    // USER_B klaim setelah restart -> tetap bisa ambil sisa drop yang tersimpan di PostgreSQL!
    const claimedDana = await arena2.claimDanaKaget(GROUP_JID, USER_B, t0 + 60_000);
    const claimedPoin = await arena2.claimPoinKaget(GROUP_JID, USER_B, t0 + 60_000);
    assert.equal(claimedDana.remainingQuota, 2);
    assert.equal(claimedPoin.remainingQuota, 2);
    assert.ok(claimedDana.amountWon > 0n);
    assert.ok(claimedPoin.pointsWon > 0);
    const expectedMoneyRefund = claimedDana.remainingAmount;
    const expectedPointsRefund = claimedPoin.remainingPoints;
    assert.ok(expectedMoneyRefund > 0n);
    assert.ok(expectedPointsRefund > 0);

    // ---- SIMULASI RESTART LAGI SETELAH 30 MENIT (EXPIRED) ----
    const arena3 = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    const expiredAt = t0 + DANA_KAGET_TTL_MS + 1_000;

    // Sweeper startup/periodik otomatis mengembalikan sisa ke pembuat!
    const sweep1 = await arena3.reconcileExpiredDropsAcrossGroups(expiredAt);
    assert.equal(sweep1.groupsChecked, 1);
    assert.equal(sweep1.refundedDrops, 2);
    assert.equal(h.profiles.get(USER_A)?.moneyBalance, 90_000_000n + expectedMoneyRefund);
    assert.equal(h.profiles.get(USER_A)?.pointsBalance, 200 + expectedPointsRefund);
    assert.equal(
      BigInt(parseRpgState(h.profiles.get(USER_A)?.rpgState).totalDonated),
      claimedDana.amountWon,
    );

    // Pastikan total uang konservasi 100% (tidak ada uang hilang):
    // USER_A awal 100jt + USER_B awal 10jt = 110jt
    const totalMoneyAfter =
      (h.profiles.get(USER_A)?.moneyBalance ?? 0n) + (h.profiles.get(USER_B)?.moneyBalance ?? 0n);
    assert.equal(totalMoneyAfter, 110_000_000n);
    const totalPointsAfter =
      (h.profiles.get(USER_A)?.pointsBalance ?? 0) + (h.profiles.get(USER_B)?.pointsBalance ?? 0);
    assert.equal(totalPointsAfter, 600);

    // Panggil sweeper ulang (atau jika crash sebelum hapus state) -> IDEMPOTEN, tidak double refund!
    const sweep2 = await arena3.reconcileExpiredDropsAcrossGroups(expiredAt + 10_000);
    assert.equal(sweep2.refundedDrops, 0);
    assert.equal(h.profiles.get(USER_A)?.moneyBalance, 90_000_000n + expectedMoneyRefund);
    assert.equal(h.profiles.get(USER_A)?.pointsBalance, 200 + expectedPointsRefund);
  });

  void it("Absen (.mulaiabsen/.absen) dan Voting (.mulaivote/.upvote) bertahan setelah restart", async () => {
    const h = createZeroLossHarness();
    const now = new Date("2026-11-28T09:00:00Z");

    const tools1 = new GroupToolsService(undefined, h.tenantGroupMock);
    await tools1.startAttendancePersisted(GROUP_JID, USER_A, "Rapat Malam", now.getTime());
    await tools1.markAttendancePersisted(GROUP_JID, USER_A, now);
    await tools1.startVotePersisted(GROUP_JID, USER_A, "Nobar Akhir Pekan?", now.getTime());
    await tools1.castVotePersisted(GROUP_JID, USER_A, "up", now.getTime());

    // ---- SIMULASI RESTART ----
    const tools2 = new GroupToolsService(undefined, h.tenantGroupMock);
    const markB = await tools2.markAttendancePersisted(GROUP_JID, USER_B, now);
    assert.equal(markB.alreadyPresent, false);
    assert.equal(markB.session.title, "Rapat Malam");
    assert.equal(markB.session.entries.length, 2);

    const voteAfter = await tools2.castVotePersisted(
      GROUP_JID,
      USER_B,
      "down",
      now.getTime() + 1_000,
    );
    assert.equal(voteAfter.topic, "Nobar Akhir Pekan?");
    assert.equal(voteAfter.upvoters.size, 1);
    assert.equal(voteAfter.downvoters.size, 1);
  });

  void it("Sesi Lelang (.lelang + .bid) bertahan setelah restart sampai diselesaikan (.lelang selesai)", async () => {
    const h = createZeroLossHarness();
    h.seedProfile(USER_A, { moneyBalance: 50_000_000n });
    h.seedProfile(USER_B, { moneyBalance: 50_000_000n });
    const t0 = 1_795_830_000_000;

    const social1 = new SocialEconomyService(h.profileRepo, h.txRepo, h.clanRepo, h.db);
    await social1.openAuctionPersisted(GROUP_JID, USER_A, "Pedang Naga Emas", 5_000_000n, t0);
    await social1.placeBid(GROUP_JID, USER_B, 10_000_000n, t0 + 10_000);

    // ---- SIMULASI RESTART ----
    const social2 = new SocialEconomyService(h.profileRepo, h.txRepo, h.clanRepo, h.db);
    const loaded = await social2.loadAuction(GROUP_JID, t0 + 20_000);
    assert.ok(loaded);
    assert.equal(loaded.itemName, "Pedang Naga Emas");
    assert.equal(loaded.currentBid, 10_000_000n);
    assert.equal(loaded.highestBidderJid, USER_B);

    const closed = await social2.closeAuction(GROUP_JID, USER_A, false, t0 + 30_000);
    assert.equal(closed.settled, true);
    assert.equal(closed.session.highestBidderJid, USER_B);
    assert.equal(closed.session.currentBid, 10_000_000n);
    assert.equal(h.profiles.get(USER_A)?.moneyBalance, 59_500_000n);
    assert.equal(h.profiles.get(USER_B)?.moneyBalance, 40_000_000n);

    // Setelah selesai, tidak muncul lagi pada restart berikutnya
    const social3 = new SocialEconomyService(h.profileRepo, h.txRepo, h.clanRepo, h.db);
    assert.equal(await social3.loadAuction(GROUP_JID, t0 + 40_000), null);
  });

  void it("Cooldown Perang Geng (.gengwar 30 menit) tetap ditegakkan setelah restart", async () => {
    const h = createZeroLossHarness();
    h.seedProfile(USER_A);
    h.seedProfile(USER_B);
    for (const member of [
      USER_C,
      "6284444401@s.whatsapp.net",
      "6284444402@s.whatsapp.net",
      "6284444403@s.whatsapp.net",
    ])
      h.seedProfile(member);
    await h.clanRepo.create({
      groupJid: GROUP_JID,
      name: "Elang",
      slug: "elang",
      leaderJid: USER_A,
      memberJids: [USER_A, USER_C, "6284444401@s.whatsapp.net"],
    });
    await h.clanRepo.create({
      groupJid: GROUP_JID,
      name: "Harimau",
      slug: "harimau",
      leaderJid: USER_B,
      memberJids: [USER_B, "6284444402@s.whatsapp.net", "6284444403@s.whatsapp.net"],
    });

    const t0 = new Date("2026-11-28T10:00:00Z");
    const pol1 = new PoliticsClanAnalyticsService(
      h.profileRepo,
      h.txRepo,
      h.clanRepo,
      { listTopPrestige: () => Promise.resolve([]) },
      h.deterministicRandom,
      h.db,
    );
    await pol1.startClanWar(GROUP_JID, USER_A, "Harimau", t0);

    // ---- SIMULASI RESTART ----
    const pol2 = new PoliticsClanAnalyticsService(
      h.profileRepo,
      h.txRepo,
      h.clanRepo,
      { listTopPrestige: () => Promise.resolve([]) },
      h.deterministicRandom,
      h.db,
    );
    await assert.rejects(
      () => pol2.startClanWar(GROUP_JID, USER_A, "Harimau", new Date(t0.getTime() + 5 * 60_000)),
      /memulihkan stamina/i,
    );
  });

  void it("Kuota harian AI per grup (OpenRouterService) bertahan setelah restart dan tersinkronisasi dari TenantGroup", async () => {
    const h = createZeroLossHarness();
    const fakeFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Halo dari Minji AI!" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const now = new Date("2026-11-28T10:00:00Z");
    const ai1 = new OpenRouterService({
      apiKey: "test-key",
      model: "test/model",
      dailyQuotaPerGroup: 2,
      fetchFn: fakeFetch,
      tenantClient: h.tenantGroupMock,
    });

    const res1 = await ai1.ask({
      groupJid: GROUP_JID,
      userJid: USER_A,
      prompt: "Halo",
      persona: "assistant",
      bypassCooldown: true,
      now,
    });
    assert.equal(res1.remainingGroupQuota, 1);

    // ---- SIMULASI RESTART (instance baru) ----
    const ai2 = new OpenRouterService({
      apiKey: "test-key",
      model: "test/model",
      dailyQuotaPerGroup: 2,
      fetchFn: fakeFetch,
      tenantClient: h.tenantGroupMock,
    });

    // Sync via tenantGroup.groupEventState (seperti di messageHandler.ts)
    ai2.syncDailyUsageFromTenantState(GROUP_JID, h.getTenant().groupEventState, now);
    assert.equal(ai2.getRemainingGroupQuota(GROUP_JID, now), 1);

    const res2 = await ai2.ask({
      groupJid: GROUP_JID,
      userJid: USER_B,
      prompt: "Tanya kedua",
      persona: "assistant",
      bypassCooldown: true,
      now,
    });
    assert.equal(res2.remainingGroupQuota, 0);

    // Restart lagi -> kuota sudah 2/2 -> ditolak meski RAM kosong!
    const ai3 = new OpenRouterService({
      apiKey: "test-key",
      model: "test/model",
      dailyQuotaPerGroup: 2,
      fetchFn: fakeFetch,
      tenantClient: h.tenantGroupMock,
    });
    await assert.rejects(
      () =>
        ai3.ask({
          groupJid: GROUP_JID,
          userJid: USER_C,
          prompt: "Tanya ketiga",
          persona: "assistant",
          bypassCooldown: true,
          now,
        }),
      /Kuota AI harian grup ini sudah habis/i,
    );
  });
});
