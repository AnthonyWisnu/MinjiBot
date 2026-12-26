import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { LeaderboardService } from "../src/services/member/leaderboard.service";
import { ArenaGiveawayShopService, LOTTERY_BASE_SEED_POOL, LOTTERY_TICKET_PRICE, POINT_SHOP_CRATE_PRICES } from "../src/services/rpg/arenaGiveawayShop.service";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withPetState } from "../src/services/rpg/rpgState";
import { buildMemberProfile } from "./helpers/factories";
import { createArenaHarness } from "./helpers/arenaGiveaways.fixture";

void test("Pendapatan arena melunasi pinjol yang jatuh tempo", async () => {
  const now = new Date("2026-11-27T05:00:00Z").getTime();
  const state = createDefaultRpgState();
  state.loan = {
    principal: "2000000",
    interest: "0",
    borrowedAt: now - 86_400_000,
    dueAt: now - 1,
  };
  const h = createArenaHarness([
    {
      id: "arena-debtor",
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      level: 20,
      moneyBalance: 10_000_000n,
      rpgState: serializeRpgState(state) as never,
    },
  ]);
  const ledger: { note?: string }[] = [];
  const service = new ArenaGiveawayShopService(
    h.profileRepo,
    {
      create: (entry) => {
        ledger.push(entry);
        return Promise.resolve({});
      },
    },
    { intBetween: (min) => min, chance: () => true },
    h.db,
  );

  const result = await service.playCockfight(
    "120@g.us",
    "6281@s.whatsapp.net",
    "merah",
    1_000_000n,
    now,
  );
  assert.equal(result.netDelta, 900_000n);
  assert.equal(result.currentMoney, 10_450_000n);
  assert.equal(
    parseRpgState(h.profiles.get("arena-debtor")?.rpgState).loan?.principal,
    "1550000",
  );
  assert.ok(ledger.some((entry) => entry.note === "pinjol_pelunasan_otomatis"));
});

void test("Tahap 13: all 25 new commands & aliases are registered in commandRouter", () => {
  const expected = [
    "danakaget",
    "daget",
    "angpao",
    "ambilkaget",
    "klaimkaget",
    "poinkaget",
    "droppoin",
    "ambilpoin",
    "traktir",
    "lotere",
    "togelgrup",
    "belitiket",
    "undilotere",
    "jackpot",
    "balapkuda",
    "kuda",
    "balapsiput",
    "siput",
    "aduayam",
    "sabungayam",
    "tebakwarna",
    "twarna",
    "duelpoin",
    "terimaduelpoin",
    "tolakduelpoin",
    "sabungpet",
    "adupet",
    "pointshop",
    "belikotak",
    "belicrate",
    "sedekah",
    "donasi",
    "amal",
    "topdermawan",
    "topdonatur",
    "toplevel",
    "toplvl",
    "topstreak",
    "topdaily",
    "topmenang",
    "topwin",
  ];
  for (const cmd of expected) {
    assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar`);
  }
});

void test("Tahap 13: Dana Kaget, Poin Kaget, and Traktir split balances atomically and track totalDonated", async () => {
  const h = createArenaHarness([
    { userJid: "6281@s.whatsapp.net", moneyBalance: 50_000_000n, pointsBalance: 500 },
    { userJid: "6282@s.whatsapp.net", moneyBalance: 1_000_000n, pointsBalance: 10 },
    { userJid: "6283@s.whatsapp.net", moneyBalance: 1_000_000n, pointsBalance: 10 },
  ]);
  const service = new ArenaGiveawayShopService(
    h.profileRepo,
    { create: () => Promise.resolve({}) },
    { intBetween: (min) => min, chance: () => true },
    h.db,
  );

  // 1. Dana Kaget Rp 6jt for 2 recipients (di bawah batas penerimaan giveaway 5 Jt/hari/orang)
  await service.createDanaKaget("120@g.us", "6281@s.whatsapp.net", 6_000_000n, 2, 1_000);
  await assert.rejects(
    () => service.claimDanaKaget("120@g.us", "6281@s.whatsapp.net", 2_000),
    /Pembuat Dana Kaget/,
  );

  const c1 = await service.claimDanaKaget("120@g.us", "6282@s.whatsapp.net", 2_000);
  assert.equal(c1.finished, false);
  await assert.rejects(
    () => service.claimDanaKaget("120@g.us", "6282@s.whatsapp.net", 3_000),
    /sudah kebagian/,
  );

  const c2 = await service.claimDanaKaget("120@g.us", "6283@s.whatsapp.net", 3_000);
  assert.equal(c2.finished, true);
  assert.equal(c1.amountWon + c2.amountWon, 6_000_000n);

  // 2. Poin Kaget 200 pts for 2 recipients
  await service.createPoinKaget("120@g.us", "6281@s.whatsapp.net", 200, 2, 4_000);
  const p1 = await service.claimPoinKaget("120@g.us", "6282@s.whatsapp.net", 5_000);
  const p2 = await service.claimPoinKaget("120@g.us", "6283@s.whatsapp.net", 6_000);
  assert.equal(p2.finished, true);
  assert.equal(p1.pointsWon + p2.pointsWon, 200);

  // 3. Traktir Rp 6jt split to 2 active members = Rp 3jt each
  const tr = await service.treatActiveMembers("120@g.us", "6281@s.whatsapp.net", 6_000_000n);
  assert.equal(tr.recipients.length, 2);
  assert.equal(tr.shareEach, 3_000_000n);

  const donor = Array.from(h.profiles.values()).find((p) => p.userJid === "6281@s.whatsapp.net");
  assert.ok(donor);
  assert.equal(BigInt(parseRpgState(donor.rpgState).totalDonated), 12_000_000n);
});

void test("Tahap 13: Lottery Jackpot win and Rollover mechanics work atomically", async () => {
  const h = createArenaHarness([
    { userJid: "6281@s.whatsapp.net", moneyBalance: 30_000_000n },
    { userJid: "6282@s.whatsapp.net", moneyBalance: 30_000_000n },
    { userJid: "6283@s.whatsapp.net", moneyBalance: 30_000_000n },
    { userJid: "6284@s.whatsapp.net", moneyBalance: 30_000_000n },
    { userJid: "6285@s.whatsapp.net", moneyBalance: 30_000_000n },
  ]);
  // Deterministic winning number = 42
  const service = new ArenaGiveawayShopService(
    h.profileRepo,
    { create: () => Promise.resolve({}) },
    { intBetween: () => 42, chance: () => true },
    h.db,
  );

  const b1 = await service.buyLotteryTicket("120@g.us", "6281@s.whatsapp.net", 42);
  await service.buyLotteryTicket("120@g.us", "6282@s.whatsapp.net", 10);
  await assert.rejects(
    () => service.drawLottery("120@g.us", "6281@s.whatsapp.net", false),
    /Minimal harus ada 5 peserta berbeda/,
  );
  await service.buyLotteryTicket("120@g.us", "6283@s.whatsapp.net", 77);
  await service.buyLotteryTicket("120@g.us", "6284@s.whatsapp.net", 88);
  const b5 = await service.buyLotteryTicket("120@g.us", "6285@s.whatsapp.net", 99);
  const netTicketPool = (LOTTERY_TICKET_PRICE * 9n) / 10n;
  const ticketSubtotal = netTicketPool * 5n;
  const expectedSeed = ticketSubtotal / 4n < LOTTERY_BASE_SEED_POOL ? ticketSubtotal / 4n : LOTTERY_BASE_SEED_POOL;
  assert.equal(b1.pricePaid, LOTTERY_TICKET_PRICE);
  assert.equal(b5.jackpotPool, ticketSubtotal);

  const draw = await service.drawLottery("120@g.us", "6281@s.whatsapp.net", false);
  assert.equal(draw.outcome, "jackpot");
  assert.equal(draw.winningNumber, 42);
  assert.equal(draw.winners.length, 1);
  assert.equal(draw.winners[0]?.userJid, "6281@s.whatsapp.net");
  assert.equal(draw.totalPaid, ticketSubtotal + expectedSeed);
  assert.equal(draw.nextJackpotPool, 0n);
});

void test("Tahap 13: Race, Cockfight, Color Wheel, Point Duel, Pet Arena, Point Shop & Sedekah", async () => {
  const petA = withPetState(createDefaultRpgState(), "naga", { level: 5, exp: 50, hunger: 100 });
  const petB = withPetState(createDefaultRpgState(), "kucing", { level: 2, exp: 0, hunger: 100 });

  const h = createArenaHarness([
    {
      userJid: "6281@s.whatsapp.net",
      level: 20,
      moneyBalance: 100_000_000n,
      pointsBalance: 500,
      rpgState: serializeRpgState(petA) as never,
    },
    {
      userJid: "6282@s.whatsapp.net",
      level: 20,
      moneyBalance: 100_000_000n,
      pointsBalance: 500,
      rpgState: serializeRpgState(petB) as never,
    },
  ]);

  let rollStep = 0;
  const service = new ArenaGiveawayShopService(
    h.profileRepo,
    { create: () => Promise.resolve({}) },
    {
      intBetween: (min, max) => {
        if (min === 1 && max === 5) return 3; // lane 3 wins race
        if (min === 1 && max === 100) {
          rollStep += 1;
          return rollStep === 1 ? 95 : 20; // emas color wheel & challenger wins duelpoin
        }
        return min;
      },
      chance: () => true,
    },
    h.db,
  );

  // 1. Horse race win (+3.75x profit, 5% House Edge)
  const race = await service.playRace("120@g.us", "6281@s.whatsapp.net", "kuda", 3, 1_000_000n, 1_000);
  assert.equal(race.won, true);
  assert.equal(race.netDelta, 3_750_000n);

  // 2. Cockfight win (+0.9x profit after 10% even-odds rake, lewat 15s cooldown meja kasino)
  const cock = await service.playCockfight("120@g.us", "6281@s.whatsapp.net", "merah", 1_000_000n, 17_000);
  assert.equal(cock.won, true);
  assert.equal(cock.netDelta, 900_000n);

  // 3. Color wheel EMAS jackpot (+10.875x profit, 5% House Edge, lewat 15s cooldown meja kasino)
  const wheel = await service.playColorWheel("120@g.us", "6281@s.whatsapp.net", "emas", 1_000_000n, 33_000);
  assert.equal(wheel.isJackpotGold, true);
  assert.equal(wheel.netDelta, 10_875_000n);

  // 4. Duel Poin (5% fee -> net +95 poin bagi pemenang)
  rollStep = 0;
  await service.createPointDuel("120@g.us", "6281@s.whatsapp.net", "6282@s.whatsapp.net", 100, 4_000);
  const duelRes = await service.acceptPointDuel("120@g.us", "6282@s.whatsapp.net", 5_000);
  assert.equal(duelRes.winnerJid, "6281@s.whatsapp.net");
  assert.equal(duelRes.winnerPoints, 595);
  assert.equal(duelRes.loserPoints, 400);

  // 5. Sabung Pet (Naga Lv.5 beats Kucing Lv.2)
  const petFight = await service.fightPetArena(
    "120@g.us",
    "6281@s.whatsapp.net",
    "6282@s.whatsapp.net",
    2_000_000n,
    6_000,
  );
  assert.equal(petFight.winnerJid, "6281@s.whatsapp.net");
  assert.equal(petFight.winnerPetExpGained, 90);

  // 6. Toko Poin: .belixp dinonaktifkan (anti pay-to-level), .belikotak aktif
  await assert.rejects(
    () => service.buyXpWithPoints("120@g.us", "6281@s.whatsapp.net", 50),
    /tidak tersedia/,
  );

  const crateBuy = await service.buyCrateWithPoints("120@g.us", "6281@s.whatsapp.net", "common", 2);
  assert.equal(crateBuy.pointsSpent, POINT_SHOP_CRATE_PRICES.common * 2);
  assert.equal(crateBuy.ownedCrates, 2);

  // 7. Sedekah distributes directly to random non-Top-10 member(s) instead of Treasury, & records totalDonated
  const treasuryBeforeSedekah = h.getTenant().treasuryBalance;
  const sedekah = await service.donateToTreasury("120@g.us", "6281@s.whatsapp.net", 5_000_000n, 7_000);
  assert.equal(sedekah.amountDonated, 5_000_000n);
  assert.equal(sedekah.distributedTotal, 5_000_000n);
  assert.equal(sedekah.recipients.length, 1);
  assert.ok(sedekah.recipients[0]);
  assert.equal(sedekah.recipients[0].userJid, "6282@s.whatsapp.net");
  assert.equal(sedekah.recipients[0].amount, 5_000_000n);
  assert.equal(treasuryBeforeSedekah, 50_100_000n); // 50M + 100k rake 10% aduayam
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforeSedekah);
});

void test("Tahap 13: LeaderboardService supports top level, top streak, top games won, and top dermawan", async () => {
  const p1 = buildMemberProfile({
    userJid: "6281@s.whatsapp.net",
    level: 12,
    longestStreak: 14,
    totalGamesWon: 50,
    experience: 1_200,
  });
  const p2 = buildMemberProfile({
    userJid: "6282@s.whatsapp.net",
    level: 5,
    longestStreak: 3,
    totalGamesWon: 10,
    experience: 2_000,
  });

  const lb = new LeaderboardService({
    listTopByExperience: () => Promise.resolve([p1, p2]),
    listTopByPoints: () => Promise.resolve([p1, p2]),
    getPositionByExperience: () => Promise.resolve(1),
    getPositionByPoints: () => Promise.resolve(1),
    listTopByLevel: () => Promise.resolve([p1, p2]),
    getPositionByLevel: () => Promise.resolve(1),
    listTopByStreak: () => Promise.resolve([p1, p2]),
    getPositionByStreak: () => Promise.resolve(1),
    listTopByGamesWon: () => Promise.resolve([p1, p2]),
    getPositionByGamesWon: () => Promise.resolve(1),
    listTopByDonated: () => Promise.resolve([{ profile: p1, totalDonated: 25_000_000n }]),
    getPositionByDonated: () => Promise.resolve(1),
  });

  const topLvl = await lb.getTopLevel("120@g.us", "6281@s.whatsapp.net");
  assert.equal(topLvl.entries[0]?.value, 12);

  const topStreak = await lb.getTopStreak("120@g.us", "6281@s.whatsapp.net");
  assert.equal(topStreak.entries[0]?.value, 14);

  const topWins = await lb.getTopGamesWon("120@g.us", "6281@s.whatsapp.net");
  assert.equal(topWins.entries[0]?.value, 50);

  const topDonated = await lb.getTopDonated("120@g.us", "6281@s.whatsapp.net");
  assert.equal(topDonated.entries[0]?.value, 25_000_000n);
});
