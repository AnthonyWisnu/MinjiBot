import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile } from "@prisma/client";

import { commandRouter } from "../src/commands";
import {
  BOM_REWARD,
  CAKLONTONG_REWARD,
  FAMILY100_REWARD,
  KATLA_REWARD,
  KUIS_REWARD,
  MTK_REWARD,
  TEBAKANGKA_REWARD,
  TEBAKEMOJI_REWARD,
  TEBAKKATA_REWARD,
} from "../src/services/game/gameReward.constants";
import { QUICK_QUIZ_REWARD_MONEY } from "../src/services/game/quickQuiz.service";
import {
  SAMBUNG_KATA_COMBO_BONUS,
  SAMBUNG_KATA_COMBO_TARGET,
  SAMBUNG_KATA_REWARD_PER_WORD,
} from "../src/services/game/sambungKata.service";
import {
  getPetDisplayName,
  getPetEvolutionSpec,
  getPetExpToNextLevel,
  getRamuanExpPerBottle,
  SHOP_ITEM_MAP,
} from "../src/services/rpg/rpgCatalog";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import {
  calculatePlayerCombatPower,
  MAX_PET_LEVEL,
  RpgInfiniteService,
  rpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  withToolState,
} from "../src/services/rpg/rpgState";
import { buildCommandContext } from "./helpers/factories";

const GROUP_JID = "120363297786956380@g.us";
const USER_A = "628111000111@s.whatsapp.net";
const USER_B = "628222000222@s.whatsapp.net";

function makeHarness(seeds: { userJid: string; level?: number; money?: bigint; state?: ReturnType<typeof createDefaultRpgState> }[]) {
  const profiles = new Map<string, GroupMemberProfile>();
  for (const s of seeds) {
    const now = new Date("2026-11-28T10:00:00.000Z");
    profiles.set(s.userJid, {
      id: `id-${s.userJid}`,
      groupJid: GROUP_JID,
      userJid: s.userJid,
      pointsBalance: 100,
      limitBalance: 100,
      reservedLimit: 0,
      experience: 1_000,
      level: s.level ?? 10,
      moneyBalance: s.money ?? 50_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: s.money ?? 50_000_000n,
      totalPointsEarned: 100,
      totalLimitsEarned: 100,
      currentStreak: 1,
      longestStreak: 1,
      lastDailyClaimAt: null,
      lastWeeklyClaimAt: null,
      lastMonthlyClaimAt: null,
      rpgState: serializeRpgState(s.state ?? createDefaultRpgState()) as never,
      messageCount: 1,
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  const profileRepo = {
    findOrCreate: async (_g: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return existing;
      throw new Error(`Profile not seeded for ${userJid}`);
    },
  };
  const txRepo = { create: async () => ({}) };
  const db = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        groupMemberProfile: {
          update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) throw new Error("Not found");
            const data = args.data as {
              moneyBalance?: { increment?: bigint; decrement?: bigint };
              totalMoneyEarned?: { increment?: bigint };
              experience?: { increment?: number };
              rpgState?: unknown;
            };
            if (data.moneyBalance?.increment) found.moneyBalance += data.moneyBalance.increment;
            if (data.moneyBalance?.decrement) found.moneyBalance -= data.moneyBalance.decrement;
            if (data.totalMoneyEarned?.increment) {
              found.totalMoneyEarned += data.totalMoneyEarned.increment;
            }
            if (data.experience?.increment) found.experience += data.experience.increment;
            if (data.rpgState !== undefined) found.rpgState = data.rpgState as never;
            return found;
          },
          updateMany: async (args: {
            where: { id: string; moneyBalance?: { gte?: bigint } };
            data: {
              moneyBalance?: { decrement?: bigint };
              experience?: { increment?: number };
              rpgState?: unknown;
            };
          }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) return { count: 0 };
            if (args.where.moneyBalance?.gte && found.moneyBalance < args.where.moneyBalance.gte) {
              return { count: 0 };
            }
            if (args.data.moneyBalance?.decrement) {
              found.moneyBalance -= args.data.moneyBalance.decrement;
            }
            if (args.data.experience?.increment) found.experience += args.data.experience.increment;
            if (args.data.rpgState !== undefined) found.rpgState = args.data.rpgState as never;
            return { count: 1 };
          },
          findUniqueOrThrow: async (args: { where: { id: string } }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) throw new Error("Not found");
            return found;
          },
        },
      };
      return fn(tx);
    },
  };

  return { profiles, profileRepo, txRepo, db };
}

void test("Game rewards sit cleanly in 100k-200k anti-spam range and .mtk is strictly the lowest", () => {
  assert.equal(MTK_REWARD.CORRECT_MONEY, 100_000n);
  const roundRewards: bigint[] = [
    MTK_REWARD.CORRECT_MONEY,
    KUIS_REWARD.CORRECT_MONEY,
    TEBAKEMOJI_REWARD.CORRECT_MONEY,
    TEBAKKATA_REWARD.CORRECT_MONEY,
    CAKLONTONG_REWARD.CORRECT_MONEY,
    QUICK_QUIZ_REWARD_MONEY,
    TEBAKANGKA_REWARD.BAND_8_PLUS.MONEY,
    TEBAKANGKA_REWARD.BAND_4_7.MONEY,
    TEBAKANGKA_REWARD.BAND_1_3.MONEY,
    KATLA_REWARD.WIN_4_6_MONEY,
    KATLA_REWARD.WIN_1_3_MONEY,
  ];
  for (const val of roundRewards) {
    assert.ok(val >= 100_000n && val <= 200_000n, `Expected 100k..200k, got ${String(val)}`);
  }
  for (const val of roundRewards.slice(1)) {
    assert.ok(
      MTK_REWARD.CORRECT_MONEY < val,
      `Expected MTK (${String(MTK_REWARD.CORRECT_MONEY)}) < ${String(val)}`,
    );
  }
  const family100MaxRound = FAMILY100_REWARD.ANSWER_MONEY * 4n + FAMILY100_REWARD.FINAL_BONUS_MONEY;
  assert.equal(family100MaxRound, 200_000n);

  const bomFullSweep =
    BOM_REWARD.STEP_1_3_MONEY * 3n +
    BOM_REWARD.STEP_4_6_MONEY * 3n +
    BOM_REWARD.STEP_7_8_MONEY * 2n +
    BOM_REWARD.CLEAN_SWEEP_BONUS_MONEY;
  assert.ok(bomFullSweep >= 100_000n && bomFullSweep <= 250_000n);

  const sambungKataComboFinish =
    SAMBUNG_KATA_REWARD_PER_WORD * BigInt(SAMBUNG_KATA_COMBO_TARGET) + SAMBUNG_KATA_COMBO_BONUS;
  assert.ok(sambungKataComboFinish >= 100_000n && sambungKataComboFinish <= 400_000n);
});

void test("Boss power consistency: Raja Kucing auto-win with Sword+Armor Lv.3+, Dungeon matches teamPower, and loss always has Boss > Player", async () => {
  // 1. Mid-geared player (Lv.20, Sword Lv.4, Armor Lv.4) auto-wins Raja Kucing Oren
  let midState = createDefaultRpgState();
  midState = withToolState(midState, "sword", { level: 4, durability: 100 });
  midState = withToolState(midState, "armor", { level: 4, durability: 100 });
  const h = makeHarness([{ userJid: USER_A, level: 20, state: midState }]);

  const rpg = new RpgInfiniteService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (_min, max) => max, chance: () => false },
    h.db as never,
  );
  const kucingRes = await rpg.fightBoss(GROUP_JID, USER_A, "kucing");
  assert.equal(kucingRes.won, true);
  assert.equal(kucingRes.autoWon, true);
  assert.ok(kucingRes.playerPower > kucingRes.bossPower);

  // 2. Weak player without armor fighting Kyubi against max roll loses cleanly with bossPower > playerPower
  let weakState = createDefaultRpgState();
  weakState = withToolState(weakState, "sword", { level: 2, durability: 100 });
  const hWeak = makeHarness([{ userJid: USER_A, level: 5, state: weakState }]);
  const rpgWeak = new RpgInfiniteService(
    hWeak.profileRepo as never,
    hWeak.txRepo as never,
    { intBetween: (_min, max) => max, chance: () => false },
    hWeak.db as never,
  );
  const kyubiRes = await rpgWeak.fightBoss(GROUP_JID, USER_A, "kyubi");
  assert.equal(kyubiRes.won, false);
  assert.ok(kyubiRes.bossPower > kyubiRes.playerPower);

  // 3. Co-op Dungeon: bossPower scales against teamPower (never 1847 vs 404 losing!)
  let strongState = createDefaultRpgState();
  strongState = withToolState(strongState, "sword", { level: 8, durability: 100 });
  strongState = withToolState(strongState, "armor", { level: 8, durability: 100 });
  const hDng = makeHarness([
    { userJid: USER_A, level: 30, state: strongState },
    { userJid: USER_B, level: 30, state: strongState },
  ]);
  const groupNormal = new RpgGroupInteractionService(
    hDng.profileRepo as never,
    hDng.txRepo as never,
    { intBetween: (min) => min, chance: () => false }, // no berserk
    hDng.db as never,
  );
  await groupNormal.createOrInspectDungeonLobby(GROUP_JID, USER_A, 10_000);
  await groupNormal.joinDungeonLobby(GROUP_JID, USER_B, 11_000);
  const normalRaid = await groupNormal.startDungeonRaid(GROUP_JID, USER_A, new Date(12_000));
  assert.equal(normalRaid.berserk, false);
  assert.equal(normalRaid.won, true);
  assert.ok(normalRaid.teamPower >= normalRaid.bossPower);
  assert.ok(normalRaid.bossPower >= Math.round(normalRaid.teamPower * 0.6));

  // Dungeon Berserk mode: boss power exceeds teamPower so failure makes total sense
  const hDngBerserk = makeHarness([
    { userJid: USER_A, level: 30, state: strongState },
    { userJid: USER_B, level: 30, state: strongState },
  ]);
  const groupBerserk = new RpgGroupInteractionService(
    hDngBerserk.profileRepo as never,
    hDngBerserk.txRepo as never,
    { intBetween: (_min, max) => max, chance: () => true }, // triggers BERSERK!
    hDngBerserk.db as never,
  );
  await groupBerserk.createOrInspectDungeonLobby(GROUP_JID, USER_A, 50_000);
  await groupBerserk.joinDungeonLobby(GROUP_JID, USER_B, 51_000);
  const berserkRaid = await groupBerserk.startDungeonRaid(GROUP_JID, USER_A, new Date(52_000));
  assert.equal(berserkRaid.berserk, true);
  assert.equal(berserkRaid.won, false);
  assert.ok(berserkRaid.bossPower > berserkRaid.teamPower);
});

void test("Manual pet evolution (Lv.10 -> Blue Phonix, Lv.20 -> Gold Phonix, Lv.30 -> Ancient Phonix), Lv.50 cap, ramuan rebalance & power", async () => {
  assert.equal(MAX_PET_LEVEL, 50);
  assert.equal(SHOP_ITEM_MAP.get("makananpet")?.buyPrice, 700_000n);
  assert.equal(SHOP_ITEM_MAP.get("ramuanpet")?.buyPrice, 3_500_000n);
  assert.equal(getPetDisplayName("phonix", 0), "Phonix");
  assert.equal(getPetDisplayName("phonix", 1), "Blue Phonix");
  assert.equal(getPetDisplayName("phonix", 2), "Gold Phonix");
  assert.equal(getPetDisplayName("phonix", 3), "Ancient Phonix");
  assert.equal(getPetEvolutionSpec("phonix", 1).minPetLevel, 10);
  assert.equal(getPetEvolutionSpec("phonix", 1).costMoney, 24_000_000n);
  assert.equal(getPetEvolutionSpec("phonix", 2).minPetLevel, 20);
  assert.equal(getPetEvolutionSpec("phonix", 2).costMoney, 60_000_000n);
  assert.equal(getPetEvolutionSpec("phonix", 3).minPetLevel, 30);
  assert.equal(getPetEvolutionSpec("phonix", 3).costMoney, 150_000_000n);

  let st = createDefaultRpgState();
  st = withPetState(st, "phonix", { level: 9, exp: 0, hunger: 50, stage: 0 });
  st = withItemsDelta(st, { emas: 200, berlian: 80, ramuanpet: 20, makananpet: 10 });
  const h = makeHarness([{ userJid: USER_A, level: 35, money: 5_000_000_000n, state: st }]);

  const rpg = new RpgInfiniteService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (min) => min, chance: () => false },
    h.db as never,
  );

  // Blocked at Lv.9 (needs Lv.10 for Blue Phonix)
  await assert.rejects(() => rpg.evolvePet(GROUP_JID, USER_A, "phonix"), /minimal Pet Lv\.10/i);

  // Ramuan at Lv.9 (<10) still jumps +1 level cleanly -> reaches Lv.10!
  const ramuanStarter = await rpg.careForPet(GROUP_JID, USER_A, "phonix", "ramuan");
  assert.equal(ramuanStarter.newLevel, 10);
  assert.equal(ramuanStarter.readyEvoName, "Blue Phonix");

  // Evolve Stage 0 -> Stage 1 (Blue Phonix)
  const evo1 = await rpg.evolvePet(GROUP_JID, USER_A, "phonix");
  assert.equal(evo1.oldName, "Phonix");
  assert.equal(evo1.newName, "Blue Phonix");
  assert.equal(evo1.newStage, 1);
  assert.ok(evo1.newPower > evo1.oldPower);

  // Ramuan at Lv.10+ is balanced: adds EXP (1.250 EXP vs 3.000 needed), NOT instant +1 level!
  const ramuanBalanced = await rpg.careForPet(GROUP_JID, USER_A, "phonix", "ramuan");
  assert.equal(ramuanBalanced.newLevel, 10);
  assert.equal(ramuanBalanced.exp, 1_250);

  // Raise phonix level directly to Lv.30 and evolve Blue Phonix -> Gold Phonix -> Ancient Phonix
  const prof = h.profiles.get(USER_A)!;
  prof.rpgState = serializeRpgState(
    withPetState(parseRpgState(prof.rpgState), "phonix", {
      level: 30,
      exp: 0,
      hunger: 100,
      stage: 1,
    }),
  ) as never;

  const evo2 = await rpg.evolvePet(GROUP_JID, USER_A, "phonix");
  assert.equal(evo2.newName, "Gold Phonix");
  assert.equal(evo2.newStage, 2);

  const evo3 = await rpg.evolvePet(GROUP_JID, USER_A, "phonix");
  assert.equal(evo3.newName, "Ancient Phonix");
  assert.equal(evo3.newStage, 3);

  // Power continues scaling all the way to Lv.50
  const powerLv30 = calculatePlayerCombatPower(35, parseRpgState(prof.rpgState), "phonix");
  const stateLv50 = withPetState(parseRpgState(prof.rpgState), "phonix", {
    level: 50,
    exp: 0,
    hunger: 100,
    stage: 3,
  });
  const powerLv50 = calculatePlayerCombatPower(35, stateLv50, "phonix");
  assert.ok(powerLv50 > powerLv30, `Expected Lv.50 power (${String(powerLv50)}) > Lv.30 (${String(powerLv30)})`);

  // Verify commands are registered
  assert.equal(commandRouter.has("evolusi"), true);
  assert.equal(commandRouter.has("evolve"), true);
  assert.equal(commandRouter.has("evo"), true);
  assert.equal(commandRouter.has("fightponix"), true);
});

void test("Batch .ramuan/.feed support (<pet> <qty>, <qty> <pet>, all) & steeper Lv.20+ EXP curve", async () => {
  // Verify exact ramuan bottle requirements across all brackets Lv.10..49 (total 320 botol Lv.1->50)
  assert.equal(getRamuanExpPerBottle(9), null);
  let totalBottlesLv1To50 = 9; // Lv.1..9 instan 1 botol/lv
  for (let lv = 10; lv <= 49; lv += 1) {
    const perBottle = getRamuanExpPerBottle(lv)!;
    const bottles = Math.ceil(getPetExpToNextLevel(lv) / perBottle);
    totalBottlesLv1To50 += bottles;
    if (lv < 20) {
      assert.ok(bottles >= 3 && bottles <= 5, `Lv.${String(lv)} expected 3-5 bottles, got ${String(bottles)}`);
    } else if (lv < 30) {
      assert.ok(bottles >= 5 && bottles <= 8, `Lv.${String(lv)} expected 5-8 bottles, got ${String(bottles)}`);
    } else if (lv < 40) {
      assert.ok(bottles >= 7 && bottles <= 11, `Lv.${String(lv)} expected 7-11 bottles, got ${String(bottles)}`);
    } else {
      assert.ok(bottles >= 9 && bottles <= 14, `Lv.${String(lv)} expected 9-14 bottles, got ${String(bottles)}`);
    }
  }
  assert.equal(totalBottlesLv1To50, 320);
  assert.equal(Math.ceil(getPetExpToNextLevel(10) / getRamuanExpPerBottle(10)!), 3);
  assert.equal(Math.ceil(getPetExpToNextLevel(19) / getRamuanExpPerBottle(19)!), 5);
  assert.equal(Math.ceil(getPetExpToNextLevel(20) / getRamuanExpPerBottle(20)!), 5);
  assert.equal(Math.ceil(getPetExpToNextLevel(29) / getRamuanExpPerBottle(29)!), 8);
  assert.equal(Math.ceil(getPetExpToNextLevel(30) / getRamuanExpPerBottle(30)!), 7);
  assert.equal(Math.ceil(getPetExpToNextLevel(39) / getRamuanExpPerBottle(39)!), 11);
  assert.equal(Math.ceil(getPetExpToNextLevel(40) / getRamuanExpPerBottle(40)!), 9);
  assert.equal(Math.ceil(getPetExpToNextLevel(49) / getRamuanExpPerBottle(49)!), 14);

  let st = createDefaultRpgState();
  st = withPetState(st, "naga", { level: 18, exp: 0, hunger: 40, stage: 1 });
  st = withItemsDelta(st, { ramuanpet: 25, makananpet: 10 });
  const h = makeHarness([{ userJid: USER_A, level: 30, state: st }]);
  const rpg = new RpgInfiniteService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (min) => min, chance: () => false },
    h.db as never,
  );

  // Batch 5 ramuan dari Lv.18 (need 5.400) -> 6.250 EXP = Lv.19 (850/5.700)
  const batchRamuan = await rpg.careForPet(GROUP_JID, USER_A, "naga", "ramuan", 5);
  assert.equal(batchRamuan.usedCount, 5);
  assert.equal(batchRamuan.remainingSupply, 20);
  assert.equal(batchRamuan.newLevel, 19);
  assert.equal(batchRamuan.exp, 850);
  assert.equal(batchRamuan.hunger, 100);

  // Tambah 4 ramuan lagi (5.000 EXP + 850 >= 5.700) -> tembus Lv.20 & notif siap evolusi Imperial Gold Naga!
  const cross20 = await rpg.careForPet(GROUP_JID, USER_A, "naga", "ramuan", 4);
  assert.equal(cross20.newLevel, 20);
  assert.equal(cross20.readyEvoName, "Imperial Gold Naga");

  // Asking more than owned stock fails cleanly
  await assert.rejects(() => rpg.careForPet(GROUP_JID, USER_A, "naga", "ramuan", 99), /kurang/i);

  // Bulk feed 5x pakan sekaligus
  const batchFeed = await rpg.careForPet(GROUP_JID, USER_A, "naga", "feed", 5);
  assert.equal(batchFeed.usedCount, 5);
  assert.equal(batchFeed.expGained, 300);
  assert.equal(batchFeed.remainingSupply, 5);

  // Use .ramuan naga all when almost Lv.50 -> stops automatically at Lv.50 without wasting remaining bottles!
  const prof = h.profiles.get(USER_A)!;
  let nearMax = parseRpgState(prof.rpgState);
  nearMax = withPetState(nearMax, "naga", { level: 49, exp: 29_000, hunger: 100, stage: 3 });
  // Stock had 25 - 5 - 4 = 16; + 40 = 56
  nearMax = withItemsDelta(nearMax, { ramuanpet: 40 });
  prof.rpgState = serializeRpgState(nearMax) as never;

  const stopMaxRes = await rpg.careForPet(GROUP_JID, USER_A, "naga", "ramuan", "all");
  assert.equal(stopMaxRes.newLevel, 50);
  assert.equal(stopMaxRes.stoppedAtMax, true);
  assert.equal(stopMaxRes.usedCount, 2); // 29000 + 2*2400 = 33800 >= 32300 needed at Lv.49!
  assert.equal(stopMaxRes.remainingSupply, 54); // 16 + 40 - 2 = 54

  // CLI parser supports <pet> <qty>, <qty> <pet>, and <pet> all
  const calls: { pet: string; qty: number | "all" | undefined }[] = [];
  const originalCare = rpgInfiniteService.careForPet.bind(rpgInfiniteService);
  rpgInfiniteService.careForPet = async (_g, _u, pet, mode, qty) => {
    calls.push({ pet, qty });
    return {
      mode,
      pet,
      petLabel: "Crimson Wyvern Naga",
      stage: 1,
      oldLevel: 18,
      newLevel: 20,
      exp: 400,
      expGained: 5500,
      neededExp: 2500,
      hunger: 100,
      usedCount: typeof qty === "number" ? qty : 10,
      requestedCount: typeof qty === "number" ? qty : 10,
      stoppedAtMax: false,
      remainingSupply: 5,
      readyEvoName: "Imperial Gold Naga",
    };
  };

  try {
    const ctx1 = buildCommandContext({
      commandName: "ramuan",
      args: ["naga", "5"],
      text: ".ramuan naga 5",
    });
    await commandRouter.handle(ctx1);
    assert.deepEqual(calls[0], { pet: "naga", qty: 5 });
    assert.match(ctx1.replies[0] ?? "", /5x Ramuan Kuat Pet/);

    const ctx2 = buildCommandContext({
      commandName: "ramuan",
      args: ["8", "naga"],
      text: ".ramuan 8 naga",
    });
    await commandRouter.handle(ctx2);
    assert.deepEqual(calls[1], { pet: "naga", qty: 8 });

    const ctx3 = buildCommandContext({
      commandName: "ramuan",
      args: ["naga", "all"],
      text: ".ramuan naga all",
    });
    await commandRouter.handle(ctx3);
    assert.deepEqual(calls[2], { pet: "naga", qty: "all" });

    const ctx4 = buildCommandContext({
      commandName: "feed",
      args: ["naga", "4"],
      text: ".feed naga 4",
    });
    await commandRouter.handle(ctx4);
    assert.deepEqual(calls[3], { pet: "naga", qty: 4 });
  } finally {
    rpgInfiniteService.careForPet = originalCare;
  }
});
