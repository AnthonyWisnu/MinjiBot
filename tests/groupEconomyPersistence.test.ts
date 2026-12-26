import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clearGroupXpEventCacheForTests, getActiveGroupXpMultiplier } from "../src/services/group/groupXpEvent.cache";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import { GroupEconomyControlService } from "../src/services/rpg/groupEconomyControl.service";
import { PoliticsClanAnalyticsService } from "../src/services/rpg/politicsClanAnalytics.service";
import { RaidFarmBuffBountyService } from "../src/services/rpg/raidFarmBuffBounty.service";
import { GROUP_JID, USER_A, USER_B, USER_C, createSharedPersistenceHarness } from "./helpers/groupEconomyPersistence.fixture";

void describe("Prioritas 1: Persistensi Event Jangka Panjang (Pemilu/Presiden, Lotere, Bounty, XP Event)", () => {
  void it("Pemilu, Presiden, Lotere, Bounty, dan Event XP bertahan setelah restart & tidak saling menimpa", async () => {
    clearGroupXpEventCacheForTests();
    const h = createSharedPersistenceHarness();
    const userD = "6281111111114@s.whatsapp.net";
    h.seedProfile(USER_A, { level: 30, messageCount: 60 });
    h.seedProfile(USER_B, { level: 30, messageCount: 60 });
    h.seedProfile(USER_C, { level: 30, messageCount: 60 });
    h.seedProfile(userD, { level: 30, messageCount: 60 });
    const now = new Date("2026-11-27T10:00:00Z");

    // 1. Politics: start election, register candidate, cast vote, finalize -> President
    const politics1 = new PoliticsClanAnalyticsService(
      h.profileRepo,
      h.txRepo,
      h.clanRepo,
      { listTopPrestige: () => Promise.resolve([]) },
      h.deterministicRandom,
      h.db,
    );
    await politics1.inspectOrStartElection(GROUP_JID, USER_A, now);
    await politics1.registerCandidate(GROUP_JID, USER_A, "Anti Inflasi!", now);
    await politics1.castVote(GROUP_JID, USER_B, USER_A, now);
    await politics1.castVote(GROUP_JID, userD, USER_A, now);
    await politics1.castVote(GROUP_JID, USER_C, USER_A, now);
    const after6h = new Date(now.getTime() + 6 * 3_600_000 + 1_000);
    await politics1.finalizeElection(GROUP_JID, true, after6h);
    await politics1.distributeBudget(GROUP_JID, USER_A, 5_000_000n, after6h);

    // 2. Lottery: buy 2 tickets
    const arena1 = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    await arena1.buyLotteryTicket(GROUP_JID, USER_A, 42);
    await arena1.buyLotteryTicket(GROUP_JID, USER_B, 77);

    // 3. Bounty: post bounty on USER_C
    const raid1 = new RaidFarmBuffBountyService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    await raid1.postBounty(GROUP_JID, USER_A, USER_C, 3_000_000n, now.getTime());

    // 4. XP Event: activate 2x XP
    const econ1 = new GroupEconomyControlService(
      h.profileRepo,
      h.txRepo,
      h.tenantRepo,
      h.clanRepo,
      h.db,
    );
    await econ1.startXpEvent(GROUP_JID, USER_A, 60 * 60 * 1000, 2, now);

    // ---- SIMULASI RESTART BOT (instansiasi baru semua service!) ----
    clearGroupXpEventCacheForTests();

    const politics2 = new PoliticsClanAnalyticsService(
      h.profileRepo,
      h.txRepo,
      h.clanRepo,
      { listTopPrestige: () => Promise.resolve([]) },
      h.deterministicRandom,
      h.db,
    );
    const presAfterRestart = await politics2.getPresidentStatus(GROUP_JID, after6h);
    assert.ok(presAfterRestart.president);
    assert.equal(presAfterRestart.president.presidentJid, USER_A);
    assert.equal(presAfterRestart.president.slogan, "Anti Inflasi!");
    assert.equal(presAfterRestart.president.totalDistributed, 1_050_000n);
    assert.ok(presAfterRestart.budgetCooldownMs > 0);

    const arena2 = new ArenaGiveawayShopService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    const lotteryAfterRestart = await arena2.loadLotteryOverview(GROUP_JID);
    assert.equal(lotteryAfterRestart.tickets.length, 2);
    assert.equal(lotteryAfterRestart.tickets[0]?.number, 42);
    assert.equal(lotteryAfterRestart.tickets[1]?.number, 77);
    // Subsidi Kas Negara hanya ditambahkan saat undian valid (>= 5 peserta unik), sehingga pool 2 tiket = 2 x 45.000
    assert.equal(lotteryAfterRestart.jackpotPool, 90_000n);

    const raid2 = new RaidFarmBuffBountyService(
      h.profileRepo,
      h.txRepo,
      h.deterministicRandom,
      h.db,
    );
    const bountiesAfterRestart = await raid2.loadBounties(GROUP_JID, now.getTime() + 1_000);
    assert.equal(bountiesAfterRestart.length, 1);
    assert.equal(bountiesAfterRestart[0]?.targetJid, USER_C);
    assert.equal(bountiesAfterRestart[0]?.amount, 3_000_000n);

    const econ2 = new GroupEconomyControlService(
      h.profileRepo,
      h.txRepo,
      h.tenantRepo,
      h.clanRepo,
      h.db,
    );
    const xpAfterRestart = await econ2.getXpEventStatus(GROUP_JID, now);
    assert.ok(xpAfterRestart);
    assert.equal(xpAfterRestart.multiplier, 2);
    assert.equal(getActiveGroupXpMultiplier(GROUP_JID, now.getTime()), 2);

    clearGroupXpEventCacheForTests();
  });
});
