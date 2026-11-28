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
import { getPetDisplayName, getPetEvolutionSpec } from "../src/services/rpg/rpgCatalog";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import {
  calculatePlayerCombatPower,
  MAX_PET_LEVEL,
  RpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  withToolState,
} from "../src/services/rpg/rpgState";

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
  assert.equal(getPetDisplayName("phonix", 0), "Phonix");
  assert.equal(getPetDisplayName("phonix", 1), "Blue Phonix");
  assert.equal(getPetDisplayName("phonix", 2), "Gold Phonix");
  assert.equal(getPetDisplayName("phonix", 3), "Ancient Phonix");
  assert.equal(getPetEvolutionSpec("phonix", 1).minPetLevel, 10);
  assert.equal(getPetEvolutionSpec("phonix", 2).minPetLevel, 20);
  assert.equal(getPetEvolutionSpec("phonix", 3).minPetLevel, 30);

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

  // Ramuan at Lv.10+ is balanced: adds EXP (450 EXP vs 1000 needed), NOT instant +1 level!
  const ramuanBalanced = await rpg.careForPet(GROUP_JID, USER_A, "phonix", "ramuan");
  assert.equal(ramuanBalanced.newLevel, 10);
  assert.equal(ramuanBalanced.exp, 450);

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
