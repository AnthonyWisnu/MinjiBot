import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, GroupRedeemCode, TenantGroup } from "@prisma/client";

import { arenaGiveawayShopCommands } from "../src/commands/rpg/arenaGiveawayShop.command";
import { teamWarCommands } from "../src/commands/game/teamWar.command";
import { CasinoPackService } from "../src/services/game/casinoPack.service";
import { TeamWarService, WAR_VICTORY_BONUS_PER_WINNER, WAR_WIN_XP } from "../src/services/game/teamWar.service";
import {
  clearGroupXpEventCacheForTests,
  setCachedGroupXpEvent,
} from "../src/services/group/groupXpEvent.cache";
import { LIMIT_PRICE_POINTS } from "../src/services/member/limitPurchase.service";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { DuelService } from "../src/services/rpg/duel.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { ACHIEVEMENT_SPECS } from "../src/services/rpg/rpgExpansionCatalog";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import { RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withDeposito,
  withJailUntil,
  withPetState,
  withStartup,
  withToolState,
} from "../src/services/rpg/rpgState";
import type { CommandContext } from "../src/types/command";
import { buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GID = "1203630777@g.us";
const U1 = "6283330001@s.whatsapp.net";
const U2 = "6283330002@s.whatsapp.net";
const U3 = "6283330003@s.whatsapp.net";

function applyNumeric(cur: bigint | number, op: unknown): bigint | number {
  if (typeof op === "bigint" || typeof op === "number") return op;
  if (op && typeof op === "object") {
    const rec = op as Record<string, unknown>;
    if ("increment" in rec && rec.increment !== undefined) {
      return typeof cur === "bigint"
        ? cur + BigInt(rec.increment as bigint)
        : cur + Number(rec.increment);
    }
    if ("decrement" in rec && rec.decrement !== undefined) {
      return typeof cur === "bigint"
        ? cur - BigInt(rec.decrement as bigint)
        : cur - Number(rec.decrement);
    }
  }
  return cur;
}

function createPhaseCHarness(
  seeds: Partial<GroupMemberProfile>[],
  opts: { fixedInt?: (min: number, max: number) => number; fixedChance?: boolean } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant: TenantGroup = buildTenantGroup({ groupJid: GID, treasuryBalance: 500_000_000n });
  let seq = 1;

  for (const s of seeds) {
    const userJid = s.userJid ?? U1;
    const built = buildMemberProfile({
      id: s.id ?? `pc_${String(seq++)}`,
      groupJid: GID,
      userJid,
      moneyBalance: s.moneyBalance ?? 100_000_000n,
      bankBalance: s.bankBalance ?? 0n,
      pointsBalance: s.pointsBalance ?? 500,
      limitBalance: s.limitBalance ?? 100,
      level: s.level ?? 30,
      experience: s.experience ?? 0,
      ...s,
    });
    profiles.set(userJid, built);
  }

  const updateProfile = ({
    where,
    data,
  }: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const target = [...profiles.values()].find((p) => p.id === where.id);
    if (!target) throw new Error("Profile missing");
    const next: GroupMemberProfile = { ...target };
    for (const k of [
      "moneyBalance",
      "bankBalance",
      "totalMoneyEarned",
      "experience",
      "pointsBalance",
      "totalPointsEarned",
      "limitBalance",
      "totalLimitsEarned",
    ] as const) {
      if (k in data) {
        (next as Record<string, unknown>)[k] = applyNumeric(target[k], data[k]);
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return Promise.resolve({ ...next });
  };

  const tx = {
    groupMemberProfile: {
      update: updateProfile,
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const target = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!target) return { count: 0 };
        const minMoney = (args.where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (minMoney !== undefined && target.moneyBalance < minMoney) return { count: 0 };
        const minBank = (args.where.bankBalance as { gte?: bigint } | undefined)?.gte;
        if (minBank !== undefined && target.bankBalance < minBank) return { count: 0 };
        const minPts = (args.where.pointsBalance as { gte?: number } | undefined)?.gte;
        if (minPts !== undefined && target.pointsBalance < minPts) return { count: 0 };
        await updateProfile({ where: { id: target.id }, data: args.data });
        return { count: 1 };
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Missing profile");
        return Promise.resolve({ ...found });
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if ("treasuryBalance" in args.data) {
          tenant = {
            ...tenant,
            treasuryBalance: applyNumeric(tenant.treasuryBalance, args.data.treasuryBalance) as bigint,
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  return {
    profiles,
    profileRepo: {
      findOrCreate: (groupJid: string, userJid: string) => {
        const existing = profiles.get(userJid);
        if (existing) return Promise.resolve({ ...existing });
        const created = buildMemberProfile({
          id: `pc_${String(seq++)}`,
          groupJid,
          userJid,
        });
        profiles.set(userJid, created);
        return Promise.resolve({ ...created });
      },
      findByGroupAndUser: (_groupJid: string, userJid: string) => {
        const existing = profiles.get(userJid);
        return Promise.resolve(existing ? { ...existing } : null);
      },
      listRecentActiveProfiles: (_groupJid: string, excludeJid: string) =>
        Promise.resolve([...profiles.values()].filter((p) => p.userJid !== excludeJid)),
    },
    txRepo: {
      create: () => Promise.resolve({}),
    },
    redeemRepo: {
      findByGroupAndCode: () => Promise.resolve(null as GroupRedeemCode | null),
      tryMarkRedeemed: () => Promise.resolve(false),
      listActiveByGroup: () => Promise.resolve([] as GroupRedeemCode[]),
    },
    random: {
      intBetween: (min: number, max: number) => (opts.fixedInt ? opts.fixedInt(min, max) : min),
      chance: () => opts.fixedChance ?? false,
    },
    db: {
      $transaction: <T>(fn: (argTx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
      tenantGroup: tx.tenantGroup,
    },
  };
}

function makeFakeContext(commandName: string, args: string[], replies: string[]): CommandContext {
  return {
    socket: {} as never,
    message: {} as never,
    chatJid: GID,
    senderJid: U1,
    senderUserJid: U1,
    senderAltJids: [],
    isGroup: true,
    commandName,
    args,
    argsText: args.join(" "),
    text: `.${commandName}`,
    mentionedJids: [],
    role: "MEMBER",
    tenantGroup: buildTenantGroup({ groupJid: GID }),
    reply: (text: string) => {
      replies.push(text);
      return Promise.resolve();
    },
  };
}

void test("Phase C1: .tokopoin and .war guides match actual constants and achievement jutawan includes Deposito at 25M", async () => {
  // 1. .tokopoin shows LIMIT_PRICE_POINTS (100 Poin), NOT 1.000 Poin
  const tokoReplies: string[] = [];
  const tokoCmd = arenaGiveawayShopCommands.find((c) => c.name === "tokopoin");
  assert.ok(tokoCmd);
  await tokoCmd.execute(makeFakeContext("tokopoin", [], tokoReplies));
  assert.equal(tokoReplies.length, 1);
  assert.ok(tokoReplies[0]?.includes(`*${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} Poin* / Limit`));
  assert.equal(tokoReplies[0]?.includes("1.000 Poin"), false);

  // 2. .war guide shows exact WAR_VICTORY_BONUS_PER_WINNER (Rp 500.000), NOT Rp 15.000.000
  const warReplies: string[] = [];
  const warCmd = teamWarCommands.find((c) => c.name === "war");
  assert.ok(warCmd);
  await warCmd.execute(makeFakeContext("war", [], warReplies));
  assert.equal(warReplies.length, 1);
  assert.ok(warReplies[0]?.includes(`Bonus Kemenangan Rp ${WAR_VICTORY_BONUS_PER_WINNER.toLocaleString("id-ID")}/pemain!`));
  assert.equal(warReplies[0]?.includes("Bonus Kemenangan Rp 15.000.000"), false);

  // 3. Achievement jutawan spec & evaluation align on Rp 25 Juta across Dompet + Bank + Deposito
  const jutawanSpec = ACHIEVEMENT_SPECS.find((s) => s.id === "jutawan");
  assert.ok(jutawanSpec);
  assert.ok(jutawanSpec.requirement.includes("25 Juta"));
  assert.ok(jutawanSpec.requirement.includes("Deposito"));

  const stateWithDep = withDeposito(createDefaultRpgState(), {
    principal: "10000000", // 10M deposito
    depositedAt: Date.now() - 3_600_000,
    ratePercent: 4,
  });
  const h = createPhaseCHarness([
    {
      userJid: U1,
      moneyBalance: 10_000_000n,
      bankBalance: 5_000_000n, // Total = 10M + 5M + 10M = 25M exact!
      rpgState: serializeRpgState(stateWithDep) as never,
    },
    {
      userJid: U2,
      moneyBalance: 24_999_999n,
      bankBalance: 0n,
    },
  ]);

  const expService = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );
  const ach1 = await expService.getAchievements(GID, U1);
  assert.ok(ach1.newlyUnlocked.some((a) => a.id === "jutawan"));

  const ach2 = await expService.getAchievements(GID, U2);
  assert.equal(ach2.unlocked.some((a) => a.id === "jutawan"), false);
});

void test("Phase C2: active .eventxp 2x consistently scales XP across daily quests, dividend, casino, war, duel, arena & dungeon", async () => {
  const tNow = new Date();
  const nowMs = tNow.getTime();

  try {
    setCachedGroupXpEvent(GID, {
      groupJid: GID,
      multiplier: 2,
      startedByJid: U1,
      startedAt: nowMs - 60_000,
      endsAt: nowMs + 60 * 60_000,
      label: "Test 2x XP",
    });

    const questState = createDefaultRpgState();
    questState.cooldowns.kerja = nowMs - 30_000;
    questState.cooldowns.nambang = nowMs - 20_000;
    const startupState = withStartup(createDefaultRpgState(), {
      level: 1,
      employees: 0,
      name: "CV Maju",
      lastDividendAt: nowMs - 20 * 3_600_000,
    });
    const petStateA = withPetState(createDefaultRpgState(), "kucing", {
      level: 5,
      exp: 0,
      hunger: 100,
      stage: 0,
    });

    const h = createPhaseCHarness(
      [
        {
          userJid: U1,
          moneyBalance: 50_000_000n,
          experience: 0,
          level: 25,
          lastDailyClaimAt: tNow,
          lastActiveAt: tNow,
          messageCount: 10,
          rpgState: serializeRpgState(questState) as never,
        },
        {
          userJid: U2,
          moneyBalance: 50_000_000n,
          experience: 0,
          level: 50,
          rpgState: serializeRpgState(startupState) as never,
        },
        {
          userJid: U3,
          moneyBalance: 50_000_000n,
          experience: 0,
          level: 25,
          rpgState: serializeRpgState(petStateA) as never,
        },
      ],
      { fixedInt: (min) => min, fixedChance: true },
    );

    const expansion = new RpgExpansionService(
      h.profileRepo,
      h.txRepo,
      h.redeemRepo,
      undefined,
      h.db as never,
    );
    const questRes = await expansion.claimDailyQuests(GID, U1, tNow);
    // Base all 4 daily quests XP = 100 + 150 + 120 + 300 = 670 -> 2x = 1_340
    assert.equal(questRes.totalXp, 1_340);

    const career = new CareerPrestigeService(h.profileRepo, h.txRepo, expansion, h.db as never);
    const divRes = await career.claimDividend(GID, U2, tNow);
    // Base dividen XP level 1 = 80 + 20 = 100 -> 2x = 200
    assert.equal(divRes.xpEarned, 200);

    const casinoPack = new CasinoPackService(h.profileRepo, h.txRepo, h.random, h.db as never);
    const xpBeforeCoin = h.profiles.get(U1)?.experience ?? 0;
    const coinText = await casinoPack.playCoinflip(GID, U1, "gambar", 500_000n);
    const xpAfterCoin = h.profiles.get(U1)?.experience ?? 0;
    // fixedInt returns min (0 = gambar win -> base 45 XP -> 2x = 90 XP)
    assert.equal(xpAfterCoin - xpBeforeCoin, 90);
    assert.ok(coinText.includes("+90 XP"));

    const rpgEco = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db as never);
    const casRes = await rpgEco.playCasino(GID, U1, 500_000n, tNow);
    assert.equal(casRes.xpGained, 20); // tie 2 vs 2 (< 8) draw base 10 XP -> 2x = 20

    const duel = new DuelService(h.profileRepo, h.txRepo, h.random, h.db as never);
    await duel.createChallenge(GID, U1, U2, 500_000n, nowMs);
    const duelRes = await duel.acceptChallenge(GID, U2, nowMs + 1_000);
    assert.equal(duelRes.winnerXpGained, 120); // 60 * 2
    assert.equal(duelRes.loserXpGained, 40); // 20 * 2

    const arena = new ArenaGiveawayShopService(h.profileRepo, h.txRepo, h.random, h.db as never);
    const cockRes = await arena.playCockfight(GID, U3, "merah", 500_000n, nowMs);
    assert.equal(cockRes.xpGained, 36); // fixedChance=true win base 18 -> 2x = 36

    const grp = new RpgGroupInteractionService(h.profileRepo, h.txRepo, h.random, h.db as never);
    const bizRes = await grp.runGroupBusiness(GID, U1, [U2], tNow);
    assert.equal(bizRes.xpGained, 290); // win 120 + 25 = 145 -> 2x = 290

    const teamWar = new TeamWarService(h.profileRepo, h.txRepo, h.random, h.db as never);
    await teamWar.createLobby(GID, U1, 500_000n, nowMs);
    await teamWar.joinTeam(GID, U2, "b", nowMs + 50);
    teamWar.startWar(GID, U1, nowMs + 100);
    // Attack enemy until victory (max HP 100 -> multiple attacks past 5s cd)
    let warOutcome = teamWar.attackEnemy(GID, U1, U2, nowMs + 6_000);
    let step = 1;
    while (!(await warOutcome).winningTeam && step < 10) {
      step += 1;
      warOutcome = teamWar.attackEnemy(GID, U1, U2, nowMs + step * 6_000);
    }
    const finalWar = await warOutcome;
    assert.equal(finalWar.winnerXpGained, WAR_WIN_XP * 2);
  } finally {
    clearGroupXpEventCacheForTests();
  }
});

void test("Phase C2: jailed players cannot bypass prison via jobs, adventure, gathering, or solo bosses; .berburu drops daging and .nebang labels Pickaxe", async () => {
  const tNow = new Date("2026-11-29T16:00:00+07:00");
  const nowMs = tNow.getTime();
  const jailedState = withJailUntil(createDefaultRpgState(), nowMs + 15 * 60_000);

  let freeHunterState = createDefaultRpgState();
  freeHunterState = withToolState(freeHunterState, "pickaxe", { level: 4, durability: 100 });

  const h = createPhaseCHarness(
    [
      { userJid: U1, rpgState: serializeRpgState(jailedState) as never },
      { userJid: U2, level: 25, rpgState: serializeRpgState(freeHunterState) as never },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  const rpgEco = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db as never);
  const rpgInf = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db as never);

  // Jailed U1 rejected on ALL blocked outside actions
  await assert.rejects(() => rpgEco.runJob(GID, U1, "mulung", tNow), /ditahan di penjara/);
  await assert.rejects(() => rpgEco.runJob(GID, U1, "berburu", tNow), /ditahan di penjara/);
  await assert.rejects(() => rpgInf.runAdventure(GID, U1, tNow), /ditahan di penjara/);
  await assert.rejects(() => rpgInf.runGathering(GID, U1, "nebang", tNow), /ditahan di penjara/);
  await assert.rejects(() => rpgInf.runGathering(GID, U1, "berkebon", tNow), /ditahan di penjara/);
  await assert.rejects(() => rpgInf.fightBoss(GID, U1, "kucing", tNow), /ditahan di penjara/);

  // Free U2: .berburu drops >= 1 daging
  const huntRes = await rpgEco.runJob(GID, U2, "berburu", tNow);
  assert.ok(huntRes.story.includes("daging"));
  const u2AfterHunt = parseRpgState(h.profiles.get(U2)?.rpgState);
  assert.ok((u2AfterHunt.items.daging ?? 0) >= 1);

  // Free U2: .nebang clearly returns Pickaxe toolLabel + level
  const gatherRes = await rpgInf.runGathering(GID, U2, "nebang", tNow);
  assert.equal(gatherRes.toolLabel, "Pickaxe");
  assert.equal(gatherRes.toolLevel, 4);
  assert.ok(gatherRes.toolBonusPercent > 0);
});
