import assert from "node:assert/strict";
import test from "node:test";
import { TenantStatus, type GroupMemberProfile } from "@prisma/client";

import { formatStickerError } from "../src/commands/media/sticker/stickerHelper";
import { formatTopGlobal } from "../src/commands/member/season.formatter";
import { formatMaskedGlobalIdentity } from "../src/utils/displayName";
import { UI_DIVIDER } from "../src/utils/mobileUi";
import { formatUserSafeError } from "../src/utils/userSafeError";
import { formatCooldownSummaryMessage } from "../src/commands/rpg/core/cooldownStatus.formatter";
import { groupEconomyControlCommands } from "../src/commands/rpg/groupEconomyControl.command";
import { clearCacheForSeasonReset as clearFlashCache } from "../src/services/group/groupFlashEvent.cache";
import { clearCacheForSeasonReset as clearXpCache } from "../src/services/group/groupXpEvent.cache";
import { FlashWeatherService } from "../src/services/group/flashWeather.service";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import { resolveEffectiveLevel } from "../src/services/member/level.service";
import { SeasonService } from "../src/services/member/season/season.service";
import { computeDynamicBailCost } from "../src/services/rpg/careerPrestigeCatalog";
import { applyCooldownVisibility } from "../src/services/rpg/economy/actions/cooldownVisibility.helper";
import type { CooldownEntry, CooldownSummary } from "../src/services/rpg/economy/actions/rpgEconomy.types";
import { GroupEconomyControlService } from "../src/services/rpg/groupEconomyControl.service";
import { selectAndScaleWorldBossSpec } from "../src/services/rpg/raid/worldBossScaling.helper";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  DAILY_FARM_XP_CAP,
  DAILY_PAID_SINK_XP_CAP,
  parseRpgState,
  PET_TYPES,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  withToolState,
} from "../src/services/rpg/rpgState";
import { createFase4Harness, GROUP_JID, USER_A, USER_B } from "./helpers/balanceBoss.fixture";
import { buildProfile, createUnifiedEconomyHarness } from "./helpers/economyRebalance.fixture";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";
import { createHarness as createRaidHarness } from "./helpers/raidFarmBounties.fixture";
import { buildSeasonRepositoryMock } from "./helpers/seasonRepositoryMock";

const OWNER = "628010000000@s.whatsapp.net";

function allowOwner(t: import("node:test").TestContext): void {
  const prev = process.env.SUPER_OWNER_JIDS;
  process.env.SUPER_OWNER_JIDS = OWNER;
  t.after(() => {
    if (prev === undefined) delete process.env.SUPER_OWNER_JIDS;
    else process.env.SUPER_OWNER_JIDS = prev;
  });
}

void test("Tahap 7.1 & 7.2: daily post-reset epoch scope prevents P2002 and .season reset beta preserves Season 1 without archives", async (t) => {
  allowOwner(t);
  const now = new Date("2026-12-01T05:00:00Z"); // 12:00 WIB
  const groups = [buildTenantGroup({ groupJid: "100@g.us", status: TenantStatus.ACTIVE, expiresAt: null })];
  const mock = buildSeasonRepositoryMock({ groups });
  const seasonSvc = new SeasonService(mock.repository);

  // Move to Season 1 first
  await seasonSvc.triggerManualReset(OWNER, { now });
  assert.equal((await seasonSvc.getSeasonOverview(now)).currentSeasonNumber, 1);

  mock.memory.profiles = [
    buildMemberProfile({
      id: "p1",
      groupJid: "100@g.us",
      userJid: "628111@s.whatsapp.net",
      level: 10,
      experience: 1000,
      limitBalance: 955,
      messageCount: 800,
      partnerJid: "628999@s.whatsapp.net",
      partnerSince: now,
      rpgState: serializeRpgState({
        ...createDefaultRpgState(),
        legacyStars: 3,
        prestige: 1,
        ownedThemes: ["midnight", "gold"],
        achievements: ["aktif_grup"],
        permanentAlbum: { card1: 2 },
        npcRomance: {
          maxSlots: 2,
          primaryKey: "anilist:1",
          partners: [
            {
              kind: "anime",
              characterKey: "anilist:1",
              name: "Tester",
              gender: "female",
              sourceTitle: "Test",
              imageUrl: null,
              affectionLevel: 3,
              affectionExp: 50,
              relation: "pacar",
              startedAt: 1000,
              lastDateAt: 1000,
              marriedAt: 0,
            },
          ],
          pendingTicket: null,
        },
      }),
    }),
  ];

  // Track daily claim idempotency keys across reset scopes
  const seenKeys = new Set<string>();
  let claimRow = buildMemberProfile({ id: "d1", groupJid: "100@g.us", userJid: "628111@s.whatsapp.net" });
  const makeDailySvc = (scopeDate: Date) =>
    new DailyClaimService(
      undefined,
      { findOrCreate: async () => ({ ...claimRow }) } as never,
      { intBetween: (min) => min, chance: () => false },
      {
        $transaction: async <T>(fn: (tx: never) => Promise<T>) =>
          fn({
            seasonState: {
              findUnique: async () => ({ currentSeasonNumber: 1, lastResetAt: scopeDate }),
            },
            groupMemberProfile: {
              updateMany: async ({ data }: { data: Record<string, unknown> }) => {
                claimRow = { ...claimRow, lastDailyClaimAt: (data.lastDailyClaimAt as Date) ?? claimRow.lastDailyClaimAt };
                return { count: 1 };
              },
            },
            groupMemberTransaction: {
              createMany: async ({ data }: { data: Array<{ idempotencyKey?: string }> }) => {
                for (const row of data) {
                  if (row.idempotencyKey) {
                    if (seenKeys.has(row.idempotencyKey)) throw new Error("P2002 duplicate key");
                    seenKeys.add(row.idempotencyKey);
                  }
                }
              },
            },
          } as never),
      } as never,
    );

  const epoch1 = new Date("2026-12-01T00:00:00Z");
  await makeDailySvc(epoch1).claimDaily("100@g.us", "628111@s.whatsapp.net", now);

  // Beta reset restarts Season 1 cleanly with zero archive & zero badges
  const betaRes = await seasonSvc.triggerManualReset(OWNER, {
    now: new Date(now.getTime() + 60_000),
    betaRestart: true,
    confirm: true,
  });
  assert.ok(betaRes);
  assert.equal(betaRes.betaRestart, true);
  assert.equal(betaRes.archived, false);
  assert.equal(betaRes.season.currentSeasonNumber, 1);
  assert.equal((await seasonSvc.getSeasonHistory()).length, 0);
  const wiped = mock.memory.profiles[0]!;
  assert.equal(wiped.limitBalance, 100);
  assert.equal(wiped.totalLimitsEarned, 100);
  assert.equal(wiped.messageCount, 0);
  assert.equal(wiped.partnerJid, null);
  const wipedRpg = parseRpgState(wiped.rpgState);
  assert.equal(wipedRpg.legacyStars, 0);
  assert.deepEqual(wipedRpg.ownedThemes, createDefaultRpgState().ownedThemes);
  assert.deepEqual(wipedRpg.achievements, []);
  assert.deepEqual(wipedRpg.permanentAlbum, {});
  assert.equal(wipedRpg.npcRomance.maxSlots, 1);
  assert.deepEqual(wipedRpg.npcRomance.partners, []);

  // Beta reset works even if currentSeasonNumber had moved to 2 with archives -> resets back cleanly to Season 1!
  mock.memory.state!.currentSeasonNumber = 2;
  mock.memory.archives.push({
    id: "arch1", seasonNumber: 1, seasonName: "Season 1", startedAt: now, endedAt: now,
    totalGroups: 1, totalPlayers: 1, summaryStats: {}, createdAt: now,
  });
  const betaBackToOne = await seasonSvc.triggerManualReset(OWNER, {
    now: new Date(now.getTime() + 120_000),
    betaRestart: true,
    confirm: true,
  });
  assert.equal(betaBackToOne?.season.currentSeasonNumber, 1);
  assert.equal((await seasonSvc.getSeasonHistory()).length, 0);

  // Simulate post-beta profile cleared + new lastResetAt epoch -> same WIB day claim must NOT collide!
  claimRow = buildMemberProfile({ id: "d1", groupJid: "100@g.us", userJid: "628111@s.whatsapp.net", lastDailyClaimAt: null });
  const epoch2 = new Date("2026-12-01T08:00:00Z");
  await makeDailySvc(epoch2).claimDaily("100@g.us", "628111@s.whatsapp.net", now);
  assert.ok(seenKeys.size >= 6);
});

void test("Tahap 7.3 & 7.2: .topglobal enforces >=5 active players gate, deduplicates multi-group user, & masks cross-group identity", async (t) => {
  allowOwner(t);
  const now = new Date("2026-12-02T05:00:00Z");
  const groups = [
    buildTenantGroup({ groupJid: "big@g.us", name: "Komunitas Besar", tenantCode: "BIG", status: TenantStatus.ACTIVE, expiresAt: null }),
    buildTenantGroup({ groupJid: "tiny@g.us", name: "Grup Mini", tenantCode: "TNY", status: TenantStatus.ACTIVE, expiresAt: null }),
  ];
  const mock = buildSeasonRepositoryMock({ groups });
  const svc = new SeasonService(mock.repository);
  await svc.triggerManualReset(OWNER, { now });

  const multiUser = "628123456789@s.whatsapp.net";
  mock.memory.profiles = [
    // 5 active players in big@g.us
    buildMemberProfile({ id: "b1", groupJid: "big@g.us", userJid: multiUser, displayName: "SultanPro", level: 30, experience: 10_000, moneyBalance: 50_000_000n }),
    buildMemberProfile({ id: "b2", groupJid: "big@g.us", userJid: "628111000002@s.whatsapp.net", level: 20, experience: 3_000, moneyBalance: 10_000_000n }),
    buildMemberProfile({ id: "b3", groupJid: "big@g.us", userJid: "628111000003@s.whatsapp.net", level: 15, experience: 2_000, moneyBalance: 5_000_000n }),
    buildMemberProfile({ id: "b4", groupJid: "big@g.us", userJid: "628111000004@s.whatsapp.net", level: 10, experience: 1_000, moneyBalance: 2_000_000n }),
    buildMemberProfile({ id: "b5", groupJid: "big@g.us", userJid: "628111000005@s.whatsapp.net", level: 8, experience: 500, moneyBalance: 1_000_000n }),
    // Only 4 active players in tiny@g.us -> excluded from GLOBAL!
    buildMemberProfile({ id: "t1", groupJid: "tiny@g.us", userJid: multiUser, displayName: "SultanAlt", level: 90, experience: 99_000, moneyBalance: 900_000_000n }),
    buildMemberProfile({ id: "t2", groupJid: "tiny@g.us", userJid: "628222000002@s.whatsapp.net", level: 50, experience: 25_000, moneyBalance: 100_000_000n }),
    buildMemberProfile({ id: "t3", groupJid: "tiny@g.us", userJid: "628222000003@s.whatsapp.net", level: 40, experience: 15_000, moneyBalance: 50_000_000n }),
    buildMemberProfile({ id: "t4", groupJid: "tiny@g.us", userJid: "628222000004@s.whatsapp.net", level: 30, experience: 10_000, moneyBalance: 20_000_000n }),
  ];

  const entries = await svc.getGlobalLeaderboard({ category: "NET_WORTH", now });
  assert.equal(entries.length, 5);
  assert.ok(entries.every((e) => e.groupJid === "big@g.us"));
  assert.equal(entries[0]?.score, 50_000_000n);

  // Format check: viewer in tiny@g.us must NOT receive @mention or raw phone JID for big@g.us players!
  const crossView = formatTopGlobal(entries, "NET_WORTH", 1, "tiny@g.us");
  assert.equal(crossView.mentions.length, 0);
  assert.ok(!crossView.text.includes("628123456789"));
  assert.ok(crossView.text.includes("SultanPro"));
  assert.ok(crossView.text.includes("[Komunitas Besar]"));

  // Viewer in same group DOES get @mention and omits redundant [Group Name] tag (Opsi A)
  const sameView = formatTopGlobal(entries, "NET_WORTH", 1, "big@g.us");
  assert.ok(sameView.mentions.includes(multiUser));
  assert.ok(sameView.text.includes("@628123456789"));
  assert.ok(!sameView.text.includes("[Komunitas Besar]"));

  // Placeholder WhatsApp pushNames like "no name" fall back to Warga (...xxxx)
  assert.equal(formatMaskedGlobalIdentity("6282246781991@s.whatsapp.net", "no name"), "Warga (...1991)");
  assert.equal(formatMaskedGlobalIdentity("6282246781991@s.whatsapp.net", "Budi"), "*Budi* (...1991)");
});

void test("Tahap 7.2: global weather & eventxp lock manual triggers to Super Owner and sync across all groups", async (t) => {
  allowOwner(t);
  clearFlashCache();
  clearXpCache();

  const flashCmd = groupEconomyControlCommands.find((c) => c.name === "flashevent")!;
  const xpCmd = groupEconomyControlCommands.find((c) => c.name === "eventxp")!;
  const adminReplies: string[] = [];
  await flashCmd.execute(buildCommandContext({ role: "TENANT_OWNER", senderUserJid: USER_A, args: ["hujan"], reply: async (txt) => { adminReplies.push(txt); } }));
  assert.match(adminReplies[0] ?? "", /Super Owner/i);

  const xpAdminReplies: string[] = [];
  await xpCmd.execute(buildCommandContext({ role: "TENANT_ADMIN", senderUserJid: USER_A, args: ["2x"], reply: async (txt) => { xpAdminReplies.push(txt); } }));
  assert.match(xpAdminReplies[0] ?? "", /Super Owner/i);

  let seasonEventState: unknown = null;
  const fakeDb = {
    seasonState: {
      findUnique: async () => ({ globalEventState: seasonEventState }),
      upsert: async (args: { create: { globalEventState?: unknown }; update: { globalEventState?: unknown } }) => {
        seasonEventState = args.update.globalEventState ?? args.create.globalEventState ?? null;
        return { globalEventState: seasonEventState };
      },
    },
  };
  const nowMs = Date.UTC(2026, 11, 1, 5, 0, 0); // Tuesday 12:00 WIB
  const weatherSvc = new FlashWeatherService(undefined, fakeDb as never);
  await weatherSvc.triggerGlobalManual(OWNER, "hujan_subur", 30 * 60_000, nowMs);

  const stGroupB = await weatherSvc.getStatus("another-group@g.us", nowMs + 10_000);
  assert.equal(stGroupB.active?.type, "hujan_subur");
  assert.equal(stGroupB.manualOverrideActive, true);

  const ctrl = new GroupEconomyControlService(undefined, undefined, undefined, undefined, fakeDb as never);
  await ctrl.startXpEvent("groupA@g.us", OWNER, 60 * 60_000, 2, new Date(nowMs));
  const stXpGroupB = await ctrl.getXpEventStatus("groupB@g.us", new Date(nowMs + 5_000));
  assert.equal(stXpGroupB?.multiplier, 2);
});

void test("Tahap 7.3: auto-level sync, dynamic World Boss HP + 10 hit cap, .bansos Top 25%, & dynamic bail", async () => {
  // resolveEffectiveLevel catches XP higher than stale level column
  assert.ok(resolveEffectiveLevel({ level: 1, experience: 50_000 }) >= 90);

  // World Boss scales dynamically for 4 vs 20 active players
  const nowMs = Date.UTC(2026, 11, 2, 4, 0, 0);
  const fourPlayers = Array.from({ length: 4 }, (_, i) =>
    buildMemberProfile({ id: `s${i}`, userJid: `628100${i}@s.whatsapp.net`, level: 10, experience: 500, lastActiveAt: new Date(nowMs) }),
  );
  const twentyPlayers = Array.from({ length: 20 }, (_, i) =>
    buildMemberProfile({ id: `b${i}`, userJid: `628200${i}@s.whatsapp.net`, level: 60, experience: 30_000, lastActiveAt: new Date(nowMs) }),
  );
  const detRandom = { intBetween: (min: number) => min, chance: () => false };
  const smallBoss = selectAndScaleWorldBossSpec(fourPlayers, detRandom, nowMs);
  const bigBoss = selectAndScaleWorldBossSpec(twentyPlayers, detRandom, nowMs);
  assert.ok(bigBoss.maxHp > smallBoss.maxHp * 2);

  // World Boss 10 hit/day cap blocks hit #11
  const hWb = createRaidHarness([{ userJid: USER_A, level: 40, experience: 12_000, rpgState: serializeRpgState({ ...createDefaultRpgState(), hp: 100, dailyActivity: { ...createDefaultRpgState().dailyActivity, dateKey: "2026-12-02", worldBossHits: 10 } }) }]);
  await assert.rejects(() => hWb.service.attackWorldBoss("120@g.us", USER_A, nowMs), /10 pukulan|10 hit/i);

  // .bansos on 10 active group excludes Top 3 (Top 25%), allows Rank #4 & any < Rp 2 Jt
  const list10: GroupMemberProfile[] = Array.from({ length: 10 }, (_, idx) =>
    buildProfile({
      groupJid: GROUP_JID,
      userJid: `62830000000${idx}@s.whatsapp.net`,
      level: 20,
      experience: 3_000,
      moneyBalance: BigInt(10 - idx) * 5_000_000n,
      messageCount: 10,
    }),
  );
  const hBan = createUnifiedEconomyHarness(list10, 50_000_000n);
  const econBan = new RpgEconomyService(hBan.profileRepo, hBan.txRepo, detRandom, hBan.db);
  await assert.rejects(() => econBan.claimBansos(GROUP_JID, list10[2]!.userJid, new Date(nowMs)), /Top 3 Sultan/i);
  const rank4Claim = await econBan.claimBansos(GROUP_JID, list10[3]!.userJid, new Date(nowMs));
  assert.equal(rank4Claim.moneyGained, 50_000n);

  // Dynamic bail floor & linear scaling (2jt + 250rb/menit)
  assert.equal(computeDynamicBailCost(60_000), 2_250_000n);
  assert.equal(computeDynamicBailCost(20 * 60_000), 7_000_000n);
});

void test("Tahap 7.3 & 7.4: enchant anti-downgrade, paidSink/farm XP caps, .burubounty anti-self, & smart .cd filter", async () => {
  // Enchant anti-downgrade with Batu Tempa + 0.5 partial pity without Batu Tempa
  let encSt = withToolState(createDefaultRpgState(), "sword", { level: 40, durability: 100, enchant: { id: "boss_slayer", tier: "mythic" } });
  encSt = withItemsDelta(encSt, { emas: 20, berlian: 20, batutempa: 5 });
  const hEnc = createFase4Harness(
    [{ userJid: USER_A, level: 80, experience: 50_000, moneyBalance: 500_000_000n, rpgState: serializeRpgState(encSt) }],
    { intValue: (min) => min, chanceValue: false }, // tierRoll = 1 (normally rare)
  );
  const rpgEnc = new RpgInfiniteService(hEnc.profileRepo, hEnc.txRepo, hEnc.random, hEnc.db);
  const protectedRoll = await rpgEnc.enchantTool(GROUP_JID, USER_A, "sword", true);
  assert.equal(protectedRoll.tier, "mythic"); // preserved, not downgraded to rare!
  const regRoll = await rpgEnc.enchantTool(GROUP_JID, USER_A, "sword", false);
  assert.equal(regRoll.pityCountAfter, 1.5); // +0.5 pity after regular roll (1 -> 1.5)

  // Daily Paid Sink XP Cap (1.500 XP) & Daily Farm XP Cap (2.000 XP)
  let capSt = createDefaultRpgState();
  capSt.crates.legendary = 10;
  for (const p of PET_TYPES) capSt = withPetState(capSt, p, { level: 10, exp: 0, hunger: 100, stage: 1 });
  const hCap = createFase4Harness([{ userJid: USER_A, level: 50, experience: 15_000, rpgState: serializeRpgState(capSt) }]);
  const rpgCap = new RpgInfiniteService(hCap.profileRepo, hCap.txRepo, hCap.random, hCap.db);
  let totalCrateXp = 0;
  for (let i = 0; i < 6; i += 1) {
    totalCrateXp += (await rpgCap.openCrate(GROUP_JID, USER_A, "legendary", 1)).xpGained;
  }
  assert.ok(totalCrateXp <= DAILY_PAID_SINK_XP_CAP);

  const raidCap = createRaidHarness([
    {
      userJid: USER_A,
      level: 120,
      experience: 120_000,
      rpgState: serializeRpgState({
        ...createDefaultRpgState(),
        dailyActivity: { ...createDefaultRpgState().dailyActivity, dateKey: "2026-12-02", farmXp: DAILY_FARM_XP_CAP - 10 },
        farm: { plots: [{ cropId: "apel", plantedAt: 1000, readyAt: 2000, watered: true }], harvest: {} },
      }),
    },
  ]);
  const farmRes = await raidCap.service.harvestFarm("120@g.us", USER_A, Date.UTC(2026, 11, 2, 5, 0, 0));
  assert.equal(farmRes.xpGained, 10);

  // Bounty contributor cannot hunt same target
  const raidBounty = createRaidHarness([
    { userJid: USER_A, level: 40, experience: 12_000, messageCount: 60, moneyBalance: 50_000_000n },
    { userJid: USER_B, level: 20, experience: 3_000, messageCount: 60, moneyBalance: 50_000_000n },
  ]);
  await raidBounty.service.postBounty("120@g.us", USER_A, USER_B, 2_000_000n, Date.UTC(2026, 11, 2, 5, 0, 0));
  await assert.rejects(() => raidBounty.service.huntBounty("120@g.us", USER_A, USER_B, Date.UTC(2026, 11, 2, 5, 1, 0)), /penyumbang bounty/i);

  // .cd smart visibility hides locked entries in default, always keeps active CDs, shows locked in mode="locked"
  const rawEntries: CooldownEntry[] = [
    { key: "mulung", label: ".mulung", category: "kerja", durationMs: 300_000, remainingMs: 0 },
    { key: "nambang", label: ".nambang", category: "kerja", durationMs: 600_000, remainingMs: 0 },
    { key: "megakorupsi", label: ".megakorupsi", category: "kriminal", durationMs: 900_000, remainingMs: 120_000 },
    { key: "fight_titan", label: ".fighttitan", category: "petualangan", durationMs: 3_600_000, remainingMs: 0 },
  ];
  const entries = applyCooldownVisibility(rawEntries, {
    effectiveLevel: 3,
    accountAgeMs: 60_000,
    state: createDefaultRpgState(),
  });
  const summary: CooldownSummary = { playerLevel: 3, jailedRemainingMs: 0, ugdRemainingMs: 0, expedition: null, farmSummary: null, entries };
  const defOut = formatCooldownSummaryMessage(USER_A, summary, "default");
  assert.ok(defOut.includes(".mulung"));
  assert.ok(!defOut.includes(".nambang")); // locked for Lv.3 -> hidden in ready section
  assert.ok(defOut.includes(".megakorupsi")); // active CD -> still shown!
  assert.ok(defOut.includes(UI_DIVIDER));
  assert.ok(defOut.includes("• "));
  const lockedOut = formatCooldownSummaryMessage(USER_A, summary, "locked");
  assert.ok(lockedOut.includes(".nambang"));
  assert.ok(lockedOut.includes("Min Lv.30"));

  // .s directPath/expired media error returns friendly Indonesian message instead of leaking raw Baileys English
  const mediaErr = new Error("No valid media URL or directPath present in message");
  assert.match(formatStickerError(mediaErr), /kedaluwarsa|kirim ulang/i);
  assert.equal(formatUserSafeError(mediaErr, "Fallback media error."), "Fallback media error.");
});
