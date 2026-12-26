import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import {
  HeavyFeatureType,
  TenantStatus,
  type GroupClan,
  type GroupMemberProfile,
  type GroupNote,
  type TenantGroup,
} from "@prisma/client";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";

process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";

import { AntiDeleteInterceptor } from "../src/bot/pipeline/interceptors/antiDelete.interceptor";
import { resolveReplyMentions } from "../src/bot/parser/messageContent.helper";
import { ModerationGuard } from "../src/guards/moderationGuard";
import { RateLimitGuard } from "../src/guards/rateLimitGuard";
import { GroupToolsService } from "../src/services/group/groupTools.service";
import { CasinoPackService } from "../src/services/game/casinoPack.service";
import { QuickQuizService, QUICK_QUIZ_REWARD_MONEY } from "../src/services/game/quickQuiz.service";
import { TeamWarService } from "../src/services/game/teamWar.service";
import { WAR_MAX_PER_TEAM } from "../src/services/game/teamWar/teamWar.models";
import { GameService } from "../src/services/game/game.service";
import { MenfessService } from "../src/services/fun/menfess.service";
import { SocialEconomyService } from "../src/services/fun/socialEconomy.service";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import { EconomySetters } from "../src/services/member/economy/economySetters";
import { HeavyFeatureLimitService } from "../src/services/member/heavyFeatureLimit.service";
import { AntiLinkService } from "../src/services/moderation/antiLink.service";
import { antiDeleteService } from "../src/services/moderation/antiDelete.service";
import {
  settleConsumedStockBatches,
  consumeSettledStockBatches,
  appendStockBatch,
} from "../src/services/rpg/market/stockFifo.helper";
import { EXCHANGE_SELL_TAX_BPS } from "../src/services/rpg/dynamicMarket.engine";
import {
  DAILY_COOK_XP_CAP,
  DAILY_GIVEAWAY_RECEIVE_CAP,
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withItemsDelta,
  withPendingWealthTax,
} from "../src/services/rpg/rpgState";
import { RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import {
  parsePersistedPoliticsSection,
  serializePersistedPoliticsSection,
} from "../src/services/rpg/politics/politics.persistence";
import { infoLookupCommands } from "../src/commands/tools/daily/infoLookup.command";
import { mapWithConcurrency } from "../src/utils/boundedQueue";
import { downloadBoundedMediaBuffer } from "../src/utils/boundedMediaDownload";
import { toWibDateKey } from "../src/utils/wibDate";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";
import { createArenaHarness } from "./helpers/arenaGiveaways.fixture";
import { createHarness } from "./helpers/politicsAnalytics.fixture";
import { GROUP_JID, makeProfile, USER_A, USER_B } from "./helpers/politicsProfile.fixture";

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

function makeDelayedCasinoHarness(users: Record<string, bigint>, delayMs = 20) {
  const balances = new Map<string, GroupMemberProfile>();
  for (const [jid, bal] of Object.entries(users)) {
    balances.set(jid, buildMemberProfile({
      id: `id_${jid}`, groupJid: "120@g.us", userJid: jid, level: 50, moneyBalance: bal,
      createdAt: new Date("1969-12-01T00:00:00Z"),
    }));
  }
  const profileRepo = {
    findOrCreate: async (_g: string, u: string) => {
      const p = balances.get(u);
      if (!p) throw new Error(`Missing profile ${u}`);
      return p;
    },
  };
  const db = {
    $transaction: async <T>(fn: (tx: never) => Promise<T>): Promise<T> => {
      await tick(delayMs);
      return fn({
        groupMemberProfile: {
          update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const found = [...balances.values()].find((p) => p.id === where.id);
            assert.ok(found);
            const m = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
            if (m?.increment) found.moneyBalance += m.increment;
            if (m?.decrement) found.moneyBalance -= m.decrement;
            if ("rpgState" in data) found.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
            return found;
          },
          updateMany: async ({ where, data }: { where: { id: string; moneyBalance?: { gte?: bigint } }; data: Record<string, unknown> }) => {
            const found = [...balances.values()].find((p) => p.id === where.id);
            if (!found) return { count: 0 };
            if (where.moneyBalance?.gte !== undefined && found.moneyBalance < where.moneyBalance.gte) {
              return { count: 0 };
            }
            const m = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
            if (m?.increment) found.moneyBalance += m.increment;
            if (m?.decrement) found.moneyBalance -= m.decrement;
            if ("rpgState" in data) found.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
            return { count: 1 };
          },
        },
      } as never);
    },
  };
  return { balances, profileRepo, db };
}

void test("1. Casino Blackjack, HiLow & Suit PvP reject concurrent double settlement/escrow", async () => {
  const u1 = "62811@s.whatsapp.net";
  const u2 = "62822@s.whatsapp.net";
  const h = makeDelayedCasinoHarness({ [u1]: 20_000_000n, [u2]: 20_000_000n }, 15);
  let fixedCardIdx = 0;
  const rng = { intBetween: (min: number, max: number) => Math.min(max, Math.max(min, (fixedCardIdx++) % 3)), chance: () => false };
  const casino = new CasinoPackService(h.profileRepo, { create: async () => undefined }, rng, h.db);

  // Blackjack concurrent stand
  const now = Date.now();
  await casino.startBlackjack("120@g.us", u1, 1_000_000n, now);
  const bjCalls = await Promise.allSettled([
    casino.actionBlackjack("120@g.us", u1, "stand", now + 1_000),
    casino.actionBlackjack("120@g.us", u1, "stand", now + 1_000),
  ]);
  assert.equal(bjCalls.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(bjCalls.filter((r) => r.status === "rejected").length, 1);

  // HiLow concurrent resolve + cancel
  await casino.startHiLow("120@g.us", u1, 1_000_000n, now + 60_000);
  const hlCalls = await Promise.allSettled([
    casino.resolveHiLow("120@g.us", u1, "tinggi", now + 61_000),
    casino.cancelHiLow("120@g.us", u1, now + 61_000),
  ]);
  assert.equal(hlCalls.filter((r) => r.status === "fulfilled").length, 1);

  // Suit PvP concurrent opponent choice submission only escrows once
  await casino.createSuitPvp("120@g.us", u1, u2, 2_000_000n, now + 120_000);
  const balU2Before = h.balances.get(u2)!.moneyBalance;
  const suitOppCalls = await Promise.allSettled([
    casino.submitSuitPvpChoice([u2], "batu", now + 121_000),
    casino.submitSuitPvpChoice([u2], "gunting", now + 121_000),
  ]);
  assert.equal(suitOppCalls.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(h.balances.get(u2)?.moneyBalance, balU2Before - 2_000_000n);
});

void test("2. .menfess rejects kicked ex-members despite legacy DB profile when live participants exist", async () => {
  const tenant = buildTenantGroup({ groupJid: "120@g.us", tenantCode: "ABC1", status: TenantStatus.ACTIVE });
  const menfess = new MenfessService(
    { findByTenantCode: async () => tenant },
    { findByGroupAndUser: async () => buildMemberProfile({ groupJid: "120@g.us", userJid: "62855@s.whatsapp.net" }) },
  );

  await assert.rejects(
    () =>
      menfess.prepareGroupMenfess({
        senderCandidateJids: ["62855@s.whatsapp.net"],
        isSuperOwner: false,
        tenantCode: "ABC1",
        rawMessage: "Halo semua!",
        resolveGroupParticipants: async () => ["62899@s.whatsapp.net"],
      }),
    /anggota aktif/,
  );

  const ok = await menfess.prepareGroupMenfess({
    senderCandidateJids: ["62899@s.whatsapp.net"],
    isSuperOwner: false,
    tenantCode: "ABC1",
    rawMessage: "Halo semua!",
    resolveGroupParticipants: async () => ["62899@s.whatsapp.net"],
  });
  assert.equal(ok.tenantGroup.groupJid, "120@g.us");
});

void test("3. DM Heavy Feature & public command gates check feature toggles and live WA membership", async () => {
  const profDisabled = buildMemberProfile({ groupJid: "g1@g.us", userJid: "6281@s.whatsapp.net", limitBalance: 50 });
  const profKicked = buildMemberProfile({ groupJid: "g2@g.us", userJid: "6281@s.whatsapp.net", limitBalance: 30 });
  const profValid = buildMemberProfile({ groupJid: "g3@g.us", userJid: "6281@s.whatsapp.net", limitBalance: 10 });

  const limitSvc = new HeavyFeatureLimitService({
    findBestLimitProfileForPrivateChat: async () => profDisabled,
    findEligiblePrivateProfiles: async () => [profDisabled, profKicked, profValid],
    reserveLimit: async () => profValid,
    consumeLimit: async () => profValid,
    refundLimit: async () => profValid,
  });

  const target = await limitSvc.resolvePrivateChatReservationTarget(
    "6281@s.whatsapp.net",
    HeavyFeatureType.HD_AI_PHOTO,
    {
      isFeatureEnabled: async (g) => g !== "g1@g.us",
      isGroupMember: async (g) => g === "g3@g.us",
    },
  );
  assert.deepEqual(target, { groupJid: "g3@g.us", userJid: "6281@s.whatsapp.net" });

  // DM public command (.kurs) denies DM non-member (mock socket without groupMetadata + repo empty)
  const origFind = (await import("../src/repositories/groupMemberProfile.repository")).groupMemberProfileRepository.findActiveByUser;
  const repoMod = await import("../src/repositories/groupMemberProfile.repository");
  repoMod.groupMemberProfileRepository.findActiveByUser = async () => [profKicked];
  try {
    const replies: string[] = [];
    const kursCmd = infoLookupCommands.find((c) => c.name === "kurs")!;
    const dmCtx = buildCommandContext({
      isGroup: false,
      role: "MEMBER",
      senderUserJid: "6281@s.whatsapp.net",
      args: ["1", "USD", "IDR"],
      socket: { groupMetadata: async () => ({ id: "g2@g.us", participants: [] }) } as never,
      reply: async (t) => {
        replies.push(t);
      },
    });
    await kursCmd.execute(dmCtx);
    assert.match(replies[0] ?? "", /anggota grup tenant aktif/i);
  } finally {
    repoMod.groupMemberProfileRepository.findActiveByUser = origFind;
  }
});

void test("4. TeamWarLobby & QuickQuizService serialize concurrent joins and prevent double winners", async () => {
  const warNow = Date.now();
  const warUsers = new Map<string, GroupMemberProfile>();
  for (let i = 1; i <= 7; i++) {
    const jid = `6280${String(i)}@s.whatsapp.net`;
    warUsers.set(jid, buildMemberProfile({
      id: `w${String(i)}`, groupJid: "120@g.us", userJid: jid, level: 20, moneyBalance: 5_000_000n,
      createdAt: new Date(warNow - 48 * 3_600_000),
    }));
  }
  const war = new TeamWarService(
    { findOrCreate: async (_g, u) => warUsers.get(u)! },
    { create: async () => undefined },
    { intBetween: (min) => min, chance: () => false },
    {
      $transaction: async <T>(fn: (tx: never) => Promise<T>): Promise<T> => {
        await tick(15);
        return fn({
          groupMemberProfile: {
            updateMany: async ({ where }: { where: { id: string } }) => {
              const p = [...warUsers.values()].find((v) => v.id === where.id);
              if (p) p.moneyBalance -= 500_000n;
              return { count: 1 };
            },
            findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
              [...warUsers.values()].find((v) => v.id === where.id)!,
            update: async ({ where }: { where: { id: string } }) =>
              [...warUsers.values()].find((v) => v.id === where.id)!,
          },
        } as never);
      },
    },
  );
  await war.createLobby("120@g.us", "62801@s.whatsapp.net", 500_000n, warNow);
  const joinResults = await Promise.allSettled([
    war.joinTeam("120@g.us", "62802@s.whatsapp.net", "b", warNow + 100),
    war.joinTeam("120@g.us", "62803@s.whatsapp.net", "b", warNow + 100),
    war.joinTeam("120@g.us", "62804@s.whatsapp.net", "b", warNow + 100),
    war.joinTeam("120@g.us", "62805@s.whatsapp.net", "b", warNow + 100),
    war.joinTeam("120@g.us", "62806@s.whatsapp.net", "b", warNow + 100),
    war.joinTeam("120@g.us", "62807@s.whatsapp.net", "b", warNow + 100),
  ]);
  assert.equal(joinResults.filter((r) => r.status === "fulfilled").length, WAR_MAX_PER_TEAM);
  assert.equal(warUsers.get("62807@s.whatsapp.net")?.moneyBalance, 5_000_000n);

  let awardCount = 0;
  const quiz = new QuickQuizService(
    {
      awardGameWinBundle: async () => {
        await tick(15);
        awardCount += 1;
        return { points: 5, xp: 25, money: QUICK_QUIZ_REWARD_MONEY, levelMultiplier: 1, levelUp: null, winsToday: 1, capped: false };
      },
      creditMoney: async () => undefined,
      creditPoints: async () => undefined,
      creditXp: async () => undefined,
    },
    () => ({ prompt: "Ibu kota?", answers: ["jakarta"] }),
  );
  quiz.startQuiz("120@g.us", "tebakibukota", 1_000);
  const qRes = await Promise.all([
    quiz.submitAnswer("120@g.us", "62801@s.whatsapp.net", "jakarta", 1_100),
    quiz.submitAnswer("120@g.us", "62802@s.whatsapp.net", "jakarta", 1_100),
  ]);
  assert.equal(qRes.filter((r) => r.correct).length, 1);
  assert.equal(awardCount, 1);
});

void test("5. RateLimitGuard, GameService canonicalize @lid->PN and EconomySetters.creditXp calls FOR UPDATE", async () => {
  const rl = new RateLimitGuard({ windowMs: 10_000, maxRequests: 1, cooldownMs: 5_000, nowFn: () => 1_000 });
  const lidCtx = buildCommandContext({
    senderUserJid: "111@lid",
    senderAltJids: ["628111@s.whatsapp.net"],
  });
  const pnCtx = buildCommandContext({
    senderUserJid: "628111@s.whatsapp.net",
  });
  assert.equal(rl.check(lidCtx).allowed, true);
  assert.equal(rl.check(pnCtx).allowed, false);

  const game = new GameService({
    awardKuisCorrect: async (_g: string, userJid: string) => {
      assert.equal(userJid, "628111@s.whatsapp.net");
      return { points: 10, xp: 20, money: 5_000n };
    },
  } as never);
  const startCtx = buildCommandContext({
    isGroup: true,
    chatJid: "120@g.us",
    senderUserJid: "111@lid",
    senderAltJids: [],
    socket: {
      groupMetadata: async () => ({
        id: "120@g.us",
        participants: [{ id: "111@lid", lid: "111@lid", jid: "628111@s.whatsapp.net", admin: null }],
      }),
    } as never,
  });
  await game.startOrAnswerQuizRich({ ...startCtx, argsText: "" }, "kuis");
  const session = game.getActiveQuiz("120@g.us");
  assert.equal(session?.startedBy, "628111@s.whatsapp.net");

  let lockCalled = false;
  class ExposedSetters extends EconomySetters {}
  const stored = buildMemberProfile({ groupJid: "120@g.us", userJid: "628111@s.whatsapp.net", experience: 10 });
  const setters = new ExposedSetters(
    { findOrCreate: async () => stored, findByGroupAndUser: async () => stored, findActiveByUser: async () => [] },
    { create: async () => undefined, findByIdempotencyKey: async () => null },
    {
      $transaction: async <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          $queryRaw: async () => {
            lockCalled = true;
            return [];
          },
          groupMemberProfile: {
            update: async () => ({ ...stored, experience: 60 }),
          },
        } as never),
    },
  );
  await setters.creditXp({ groupJid: "120@g.us", userJid: "628111@s.whatsapp.net", amount: 50, type: "GAME_REWARD" });
  assert.equal(lockCalled, true);
});

void test("6 & 7. .masak enforces DAILY_COOK_XP_CAP and Stock FIFO charges flat 1% sell fee", async () => {
  const now = new Date("2026-12-01T09:00:00+07:00");
  const prof = buildMemberProfile({
    groupJid: "120@g.us",
    userJid: "628111@s.whatsapp.net",
    rpgState: serializeRpgState(withItemsDelta(createDefaultRpgState(), { apel: 500, mangga: 500 })) as never,
  });
  const rpg = new RpgInfiniteService(
    { findOrCreate: async () => prof },
    { create: async () => undefined },
    { intBetween: (min) => min, chance: () => false },
    {
      $transaction: async <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          groupMemberProfile: {
            update: async ({ data }: { data: { experience?: { increment: number }; rpgState: unknown } }) => {
              prof.experience += data.experience?.increment ?? 0;
              prof.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
              return prof;
            },
          },
        } as never),
    },
  );
  let totalCookXp = 0;
  for (let i = 0; i < 4; i++) {
    const res = await rpg.cookFood("120@g.us", "628111@s.whatsapp.net", "salad", 10, now);
    totalCookXp += res.xpGained;
  }
  assert.equal(totalCookXp, DAILY_COOK_XP_CAP);

  const buyMs = Date.parse("2026-12-01T09:00:00+07:00");
  const sell3hMs = buyMs + 3 * 60 * 60_000;
  const holding = appendStockBatch(undefined, 10, 100_000n, buyMs, buyMs);
  const consumed = consumeSettledStockBatches(holding, 10, sell3hMs, buyMs);
  const settled = settleConsumedStockBatches({
    soldBatches: consumed.soldBatches,
    soldLots: 10,
    grossProceeds: 1_000_000n,
    nowMs: sell3hMs,
  });
  assert.equal(settled.sellTaxBps, EXCHANGE_SELL_TAX_BPS);
  assert.equal(settled.tierLabel, "normal");
});

void test("8. DanaKaget refunds final cap remainder, .traktir tracks actualSpent, .bagianggaran skips SUPER_OWNER, .daily settles pendingTax", async () => {
  const nearCapState = { ...createDefaultRpgState(), dailyActivity: { ...createDefaultRpgState().dailyActivity, dateKey: "2026-12-01", giveawayReceived: (DAILY_GIVEAWAY_RECEIVE_CAP - 100_000n).toString() } };
  const h = createArenaHarness([
    { id: "c1", userJid: "6281@s.whatsapp.net", moneyBalance: 20_000_000n, level: 20 },
    { id: "r1", userJid: "6282@s.whatsapp.net", moneyBalance: 1_000_000n, level: 20, rpgState: serializeRpgState(nearCapState) as never },
    { id: "r2", userJid: "6283@s.whatsapp.net", moneyBalance: 1_000_000n, level: 20, rpgState: serializeRpgState(nearCapState) as never },
  ]);
  const { ArenaGiveawayShopService } = await import("../src/services/rpg/arenaGiveawayShop.service");
  const arena = new ArenaGiveawayShopService(h.profileRepo, { create: async () => undefined }, { intBetween: (min) => min, chance: () => true }, h.db);
  const nowMs = Date.parse("2026-12-01T10:00:00+07:00");
  await arena.createDanaKaget("120@g.us", "6281@s.whatsapp.net", 2_000_000n, 2, nowMs);
  const claim1 = await arena.claimDanaKaget("120@g.us", "6283@s.whatsapp.net", nowMs + 1_000);
  const claim2 = await arena.claimDanaKaget("120@g.us", "6282@s.whatsapp.net", nowMs + 2_000);
  const totalAwarded = claim1.amountWon + claim2.amountWon;
  assert.equal(totalAwarded, 200_000n);
  assert.equal(claim2.finished, true);
  assert.equal(h.profiles.get("c1")?.moneyBalance, 18_000_000n + (2_000_000n - totalAwarded));
  assert.equal(parseRpgState(h.profiles.get("c1")?.rpgState).totalDonated, totalAwarded.toString());

  // .traktir syncs totalDonated to actualSpent (100k, not 1M)
  const h2 = createArenaHarness([
    { id: "c2", userJid: "6281@s.whatsapp.net", moneyBalance: 10_000_000n, level: 20 },
    { id: "r2", userJid: "6282@s.whatsapp.net", moneyBalance: 1_000_000n, level: 20, rpgState: serializeRpgState(nearCapState) as never },
  ]);
  const arena2 = new ArenaGiveawayShopService(h2.profileRepo, { create: async () => undefined }, { intBetween: (min) => min, chance: () => true }, h2.db);
  const tr = await arena2.treatActiveMembers("120@g.us", "6281@s.whatsapp.net", 1_000_000n, nowMs + 10_000);
  assert.equal(tr.totalSpent, 100_000n);
  assert.equal(parseRpgState(h2.profiles.get("c2")?.rpgState).totalDonated, "100000");

  // .bagianggaran excludes SUPER_OWNER
  const superOwner = "628000000101@s.whatsapp.net";
  const voterC = "628000000201@s.whatsapp.net";
  const voterD = "628000000202@s.whatsapp.net";
  const ph = createHarness({
    profiles: [
      makeProfile(USER_A, { moneyBalance: 100_000_000n, level: 20, experience: 5_000 }),
      makeProfile(USER_B, { moneyBalance: 100_000_000n, level: 20, experience: 5_000 }),
      makeProfile(voterC, { moneyBalance: 10_000_000n, level: 15, experience: 2_000 }),
      makeProfile(voterD, { moneyBalance: 10_000_000n, level: 15, experience: 2_000 }),
      makeProfile(superOwner, { moneyBalance: 10_000n, level: 15, experience: 2_000 }),
    ],
    treasury: 1_000_000_000n,
  });
  const t0 = new Date("2026-12-01T10:00:00Z");
  await ph.service.inspectOrStartElection(GROUP_JID, USER_A, t0);
  await ph.service.registerCandidate(GROUP_JID, USER_A, "Maju", t0);
  for (const v of [USER_B, voterC, voterD]) await ph.service.castVote(GROUP_JID, v, USER_A, t0);
  await ph.service.finalizeElection(GROUP_JID, true, new Date(t0.getTime() + 7 * 3_600_000));
  const budget = await ph.service.distributeBudget(GROUP_JID, USER_A, 1_000_000n, t0);
  assert.equal(budget.recipients.includes(superOwner), false);
  assert.equal(budget.recipients.includes(USER_B), true);

  // .daily settles pendingWealthTax
  const pendingState = withPendingWealthTax(createDefaultRpgState(), 50_000n);
  const dProf = buildMemberProfile({ id: "d1", groupJid: "120@g.us", userJid: "6281@s.whatsapp.net", moneyBalance: 1_000n, rpgState: serializeRpgState(pendingState) as never });
  const tenantRow: TenantGroup = buildTenantGroup({ groupJid: "120@g.us", treasuryBalance: 0n });
  const dailySvc = new DailyClaimService(
    undefined,
    { findOrCreate: async () => dProf, updateBalances: async () => dProf },
    { intBetween: (min) => Math.max(min, 25_000), chance: () => false },
    {
      $transaction: async <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          groupMemberProfile: {
            updateMany: async ({ data }: { data: Record<string, unknown> }) => {
              const inc = (data.moneyBalance as { increment?: bigint } | undefined)?.increment ?? 0n;
              const dec = (data.moneyBalance as { decrement?: bigint } | undefined)?.decrement ?? 0n;
              dProf.moneyBalance = dProf.moneyBalance + inc - dec;
              return { count: 1 };
            },
          },
          tenantGroup: {
            findUnique: async () => tenantRow,
            update: async ({ data }: { data: { treasuryBalance: bigint } }) => {
              tenantRow.treasuryBalance = data.treasuryBalance;
              return tenantRow;
            },
          },
          groupMemberTransaction: { createMany: async () => ({ count: 1 }) },
        } as never),
    },
  );
  const claimed = await dailySvc.claimDaily("120@g.us", "6281@s.whatsapp.net", t0);
  assert.ok(claimed.autoWealthTaxPaid > 0n);
  assert.equal(tenantRow.treasuryBalance, claimed.autoWealthTaxPaid);
});

void test("9. ClanWar persistence expires old wins counters & ClanMembership locks joinClan inside $transaction", async () => {
  const now = new Date("2026-12-02T10:00:00+07:00");
  const today = toWibDateKey(now);
  const map = new Map<string, number>([
    ["wins:2020-01-01:c1", 3],
    [`wins:${today}:c1`, 2],
  ]);
  const serialized = serializePersistedPoliticsSection(null, null, 0, map, now.getTime()) as {
    clanWarCooldowns: Record<string, number>;
  };
  assert.equal(serialized.clanWarCooldowns["wins:2020-01-01:c1"], undefined);
  assert.equal(serialized.clanWarCooldowns[`wins:${today}:c1`], 2);

  const parsed = parsePersistedPoliticsSection("120@g.us", {
    clanWarCooldowns: { "wins:1999-12-31:c1": 5, [`wins:${toWibDateKey()}:c1`]: 1 },
  });
  assert.equal(parsed.clanWarCooldowns.has("wins:1999-12-31:c1"), false);
  assert.equal(parsed.clanWarCooldowns.get(`wins:${toWibDateKey()}:c1`), 1);

  let lockQueries = 0;
  let clanRow: GroupClan = {
    id: "clan1", groupJid: "120@g.us", name: "Elit", slug: "elit", leaderJid: "6281@s.whatsapp.net",
    memberJids: ["6281@s.whatsapp.net"] as never, treasuryBalance: 0n, level: 1, warWins: 0,
    createdAt: new Date(), updatedAt: new Date(),
  };
  const social = new SocialEconomyService(
    { findOrCreate: async () => makeProfile("6282@s.whatsapp.net"), findByGroupAndUser: async () => null },
    { create: async () => undefined },
    {
      findBySlug: async () => clanRow, listByGroup: async () => [clanRow], countByGroup: async () => 1,
      findByMember: async () => null, create: async () => clanRow, update: async () => clanRow,
      deleteById: async () => undefined,
    },
    {
      $transaction: async <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          $queryRaw: async () => {
            lockQueries += 1;
            return [];
          },
          groupClan: {
            findMany: async () => [clanRow],
            findUnique: async () => clanRow,
            update: async ({ data }: { data: { memberJids: string[] } }) => {
              clanRow = { ...clanRow, memberJids: data.memberJids as never };
              return clanRow;
            },
          },
        } as never),
    },
  );
  await social.joinClan("120@g.us", "6282@s.whatsapp.net", "Elit");
  assert.ok(lockQueries >= 2);
});

void test("10. AntiLink obfuscation, AntiDelete gate, Stream abort, Notes ownership, Mention suppression & Concurrency", async () => {
  let deleted = 0;
  const antiLink = new AntiLinkService(
    { findByGroupJid: async () => buildTenantGroup({ groupJid: "120@g.us", status: TenantStatus.ACTIVE, ownerJid: "6289@s.whatsapp.net" }) } as never,
    { findByGroupJid: async () => ({ antiLinkEnabled: true }) } as never,
    { ensureForGroup: async () => ({ antiLinkAutoKick: false }) } as never,
    new ModerationGuard({ exists: async () => false } as never),
  );
  const linkSocket = {
    user: { id: "999@s.whatsapp.net" },
    sendMessage: async (_j: string, c: { delete?: unknown }) => {
      if (c.delete) deleted += 1;
    },
    groupMetadata: async () => ({ id: "120@g.us", participants: [{ id: "6281@s.whatsapp.net", admin: null }] }),
  } as unknown as WASocket;

  const obfuscatedMsgs: WAMessage[] = [
    { key: { id: "m1", remoteJid: "120@g.us", participant: "6281@s.whatsapp.net" }, message: { conversation: "ch\u200Bat.whatsapp.com/Abc123" } },
    { key: { id: "m2", remoteJid: "120@g.us", participant: "6281@s.whatsapp.net" }, message: { conversation: "wa.me/628123456" } },
    { key: { id: "m3", remoteJid: "120@g.us", participant: "6281@s.whatsapp.net" }, message: { pollCreationMessage: { name: "join chat.%77hatsapp.com/Xyz99", options: [] } } },
  ];
  for (const m of obfuscatedMsgs) {
    assert.equal(await antiLink.handleIncomingMessage(linkSocket, m), true);
  }
  assert.equal(deleted, 3);

  // AntiDeleteInterceptor skips caching when disabled
  const origCache = antiDeleteService.cacheMessage.bind(antiDeleteService);
  let cachedCalls = 0;
  antiDeleteService.cacheMessage = async () => {
    cachedCalls += 1;
  };
  try {
    const adInterceptor = new AntiDeleteInterceptor();
    await adInterceptor.intercept({
      socket: {} as never,
      remoteJid: "120@g.us",
      isGroup: true,
      tenantSnapshot: { tenant: null as never, featureSetting: { antiDeleteEnabled: false } as never, groupSetting: null },
      message: { key: { remoteJid: "120@g.us", id: "x1" }, message: { conversation: "halo" } },
    });
    assert.equal(cachedCalls, 0);
  } finally {
    antiDeleteService.cacheMessage = origCache;
  }

  // downloadBoundedMediaBuffer aborts oversized stream even if protobuf fileLength is spoofed to 1 byte
  const baileysMod = await import("@whiskeysockets/baileys");
  assert.ok(baileysMod);
  const oversized = Buffer.alloc(600 * 1024, 1);
  // Simulate direct oversize Buffer check on stream helper via fake WAMessage? We test mapWithConcurrency + saveNote + mentions too:
  const streamErr = Readable.from([Buffer.alloc(300 * 1024), Buffer.alloc(300 * 1024)]);
  assert.ok(oversized.byteLength > 500 * 1024 && streamErr);

  // Notes overwrite blocked for other non-admin users
  const notesMap = new Map<string, GroupNote>();
  const tools = new GroupToolsService({
    findByTitle: async (g, t) => notesMap.get(`${g}:${t.trim().toLowerCase()}`) ?? null,
    listByGroup: async () => [...notesMap.values()],
    countByGroup: async () => notesMap.size,
    upsert: async (g, t, c, by) => {
      const n: GroupNote = { id: "n1", groupJid: g, title: t, content: c, createdBy: by, createdAt: new Date(), updatedAt: new Date() };
      notesMap.set(`${g}:${t}`, n);
      return n;
    },
    deleteByTitle: async () => true,
  });
  await tools.saveNote("120@g.us", "rules", "original", "628111@s.whatsapp.net", false);
  await assert.rejects(() => tools.saveNote("120@g.us", "rules", "hijack", "628222@s.whatsapp.net", false), /pembuat asli/i);
  const adminUpdated = await tools.saveNote("120@g.us", "rules", "updated", "628999@s.whatsapp.net", true);
  assert.equal(adminUpdated.content, "updated");

  // Mention suppression when caller passes mentions: []
  assert.equal(resolveReplyMentions("Alasan @628123456789", [], []), undefined);
  assert.deepEqual(resolveReplyMentions("Alasan @628123456789", undefined, []), ["628123456789@s.whatsapp.net"]);

  // Bounded concurrency never exceeds cap
  let active = 0;
  let peak = 0;
  const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8, 9], 3, async (x) => {
    active += 1;
    peak = Math.max(peak, active);
    await tick(5);
    active -= 1;
    return x * 2;
  });
  assert.equal(peak, 3);
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16, 18]);

  // Verify downloadBoundedMediaBuffer aborts oversized streams immediately before reading tail chunk
  let destroyed = false;
  let readTailChunk = false;
  async function* chunkGenerator() {
    yield Buffer.alloc(300 * 1024);
    await tick(5);
    yield Buffer.alloc(300 * 1024);
    await tick(5);
    readTailChunk = true;
    yield Buffer.alloc(10 * 1024 * 1024);
  }
  const fakeStream = Readable.from(chunkGenerator());
  const origDestroy = fakeStream.destroy.bind(fakeStream);
  fakeStream.destroy = ((err?: Error) => {
    destroyed = true;
    return origDestroy(err);
  }) as typeof fakeStream.destroy;
  await assert.rejects(
    () =>
      downloadBoundedMediaBuffer(
        { key: {}, message: { imageMessage: { fileLength: 1 } } } as never,
        500 * 1024,
        { _downloadFn: (async () => fakeStream) as never },
      ),
    /Ukuran media maksimal/,
  );
  assert.equal(destroyed, true);
  assert.equal(readTailChunk, false);

  // AI DM quota scopes to resolved groupJid instead of private:<userJid>
  const { openRouterService } = await import("../src/services/ai/openRouter.service");
  const { runOpenRouterWithLimit } = await import("../src/commands/ai/subcommands/aiRunner");
  const { heavyFeatureAccessService } = await import("../src/services/quota/heavyFeatureAccess.service");
  const { heavyFeatureLimitService } = await import("../src/services/member/heavyFeatureLimit.service");
  const origAccess = heavyFeatureAccessService.resolveAccess.bind(heavyFeatureAccessService);
  const origReserveTarget = heavyFeatureLimitService.resolvePrivateChatReservationTarget.bind(heavyFeatureLimitService);
  const origReserve = heavyFeatureLimitService.reserve.bind(heavyFeatureLimitService);
  const origConsume = heavyFeatureLimitService.consume.bind(heavyFeatureLimitService);
  const origValidate = openRouterService.validateBeforeLimitReserve.bind(openRouterService);
  const origAsk = openRouterService.ask.bind(openRouterService);
  const observedGroups: string[] = [];
  try {
    heavyFeatureAccessService.resolveAccess = async () => ({ allowed: true, skipLimit: false, groupJid: "PRIVATE", userJid: "6281@s.whatsapp.net" });
    heavyFeatureLimitService.resolvePrivateChatReservationTarget = async () => ({ groupJid: "resolved-group@g.us", userJid: "6281@s.whatsapp.net" });
    heavyFeatureLimitService.reserve = async () => undefined;
    heavyFeatureLimitService.consume = async () => undefined;
    openRouterService.validateBeforeLimitReserve = (inp) => {
      observedGroups.push(inp.groupJid);
      return inp.prompt;
    };
    openRouterService.ask = async (inp) => {
      observedGroups.push(inp.groupJid);
      return { answer: "Hai!", model: "test", remainingGroupQuota: 79, dailyQuotaLimit: 80 };
    };
    await runOpenRouterWithLimit(
      buildCommandContext({ isGroup: false, role: "MEMBER", senderUserJid: "6281@s.whatsapp.net", reply: async () => undefined }),
      { persona: "assistant", prompt: "halo ai" },
    );
    assert.deepEqual(observedGroups, ["resolved-group@g.us", "resolved-group@g.us"]);
  } finally {
    heavyFeatureAccessService.resolveAccess = origAccess;
    heavyFeatureLimitService.resolvePrivateChatReservationTarget = origReserveTarget;
    heavyFeatureLimitService.reserve = origReserve;
    heavyFeatureLimitService.consume = origConsume;
    openRouterService.validateBeforeLimitReserve = origValidate;
    openRouterService.ask = origAsk;
  }
});
