import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { TenantStatus, type GroupClan } from "@prisma/client";

import {
  getActiveFlashWeather,
  syncFlashWeatherFromTenantState,
} from "../src/services/group/groupFlashEvent.cache";
import {
  getActiveGroupXpMultiplier,
  setCachedGroupXpEvent,
} from "../src/services/group/groupXpEvent.cache";
import { roleGuard } from "../src/guards/roleGuard";
import { casinoPackService } from "../src/services/game/casinoPack.service";
import { SeasonService } from "../src/services/member/season/season.service";
import { SeasonScheduler } from "../src/services/member/season/seasonScheduler";
import { SEASON_CATEGORIES } from "../src/services/member/season/season.types";
import {
  getLegacyStarXpBonusPercent,
  parseRpgState,
  serializeRpgState,
} from "../src/services/rpg/rpgState";
import { buildMemberProfile, buildMockSocket, buildTenantGroup } from "./helpers/factories";
import { buildSeasonRepositoryMock } from "./helpers/seasonRepositoryMock";

const NOW = new Date("2026-12-01T00:00:00Z");
const ENDS = new Date("2026-12-31T00:00:00Z");
const OWNER = "628010000000@s.whatsapp.net";
const BOT = "628010000001@s.whatsapp.net";
const GROUP = "100@g.us";
const OTHER_GROUP = "200@g.us";
const PRIVATE_GROUP = "300@g.us";
const EXPIRED_GROUP = "400@g.us";

function allowTestOwner(t: import("node:test").TestContext) {
  const oldValue = process.env.SUPER_OWNER_JIDS;
  process.env.SUPER_OWNER_JIDS = OWNER;
  t.after(() => {
    if (oldValue === undefined) delete process.env.SUPER_OWNER_JIDS;
    else process.env.SUPER_OWNER_JIDS = oldValue;
  });
}

function makeClan(leaderJid: string, warWins = 7, slug = "geng"): GroupClan {
  return {
    id: `clan-${slug}`,
    groupJid: GROUP,
    slug,
    name: `Geng ${slug}`,
    leaderJid,
    memberJids: [leaderJid, OWNER],
    level: 4,
    warWins,
    treasuryBalance: 123n,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

test("startup menyiapkan Pre-Season tanpa reset otomatis", async () => {
  const existing = buildMemberProfile({ moneyBalance: 123_456n });
  const mock = buildSeasonRepositoryMock({ profiles: [existing] });
  const service = new SeasonService(mock.repository);
  const overview = await service.getSeasonOverview(NOW);

  assert.equal(overview.currentSeasonNumber, 0);
  assert.equal(overview.seasonName, "Pre-Season (Masa Percobaan)");
  assert.equal(overview.endsAt, null);
  assert.equal(overview.durationDays, 30);
  assert.equal(overview.autoResetEnabled, true);
  assert.equal(await new SeasonScheduler(service).tick(ENDS), null);
  assert.equal(mock.memory.profiles[0]?.moneyBalance, 123_456n);
  assert.deepEqual(mock.memory.archives, []);
});

test("reset 0 ke 1 mengosongkan aset kompetitif dan menyimpan data lintas Season", async (t) => {
  allowTestOwner(t);
  const carry = { npcClaims: { x: 1 }, groupTools: { x: 2 }, aiDailyUsage: { x: 3 } };
  const group = buildTenantGroup({
    groupJid: GROUP,
    worldBossState: { hp: 5 },
    groupEventState: {
      ...carry,
      politics: {},
      lottery: {},
      bounties: [],
      xpEvent: {},
      flashWeather: {},
      drops: {},
      auction: {},
    },
  });
  const profile = buildMemberProfile({
    groupJid: GROUP,
    level: 45,
    experience: 999,
    pointsBalance: 200,
    totalPointsEarned: 400,
    limitBalance: 12,
    reservedLimit: 2,
    messageCount: 55,
    moneyBalance: 7_000_000n,
    bankBalance: 9_000_000n,
    totalMoneyEarned: 90_000_000n,
    partnerJid: "628123456789@s.whatsapp.net",
    partnerSince: NOW,
    totalGamesPlayed: 10,
    totalGamesWon: 7,
    currentStreak: 3,
    longestStreak: 4,
    lastDailyClaimAt: NOW,
    lastWeeklyClaimAt: NOW,
    lastMonthlyClaimAt: NOW,
    rpgState: {
      hp: 20,
      skills: { str: 5 },
      items: { kayu: 2 },
      cooldowns: { test: 1 },
      spouseJid: "628223456789@s.whatsapp.net",
      marriedAt: NOW.getTime(),
      dowryAmount: "99",
      npcRomance: { maxSlots: 3 },
      profileTheme: "midnight",
      ownedThemes: ["midnight"],
      customTitle: "Veteran",
      legacyStars: 2,
      prestige: 4,
      achievements: ["jutawan", "aktif_grup", "pasangan_sah", "sultan_berkelas"],
      cards: { satu: 3, dua: 1 },
      permanentAlbum: { satu: 2 },
    },
  });
  const clan = makeClan(profile.userJid);
  const ledger = [{ id: "ledger-1", amount: 123n }];
  const mock = buildSeasonRepositoryMock({
    groups: [group],
    profiles: [profile],
    clans: [clan],
    codes: ["TES"],
    ledger,
  });
  const service = new SeasonService(mock.repository);
  setCachedGroupXpEvent(GROUP, {
    groupJid: GROUP,
    multiplier: 2,
    startedAt: +NOW,
    endsAt: +ENDS,
    startedByJid: OWNER,
    label: "Tes",
  });
  syncFlashWeatherFromTenantState(
    GROUP,
    {
      flashWeather: { active: { type: "demam_emas", startedAt: +NOW, endsAt: +ENDS } },
    },
    +NOW,
  );

  await assert.rejects(service.triggerManualReset(profile.userJid), /Super Owner/);
  const result = await service.triggerManualReset(OWNER, { now: NOW });
  assert.equal(result?.season.currentSeasonNumber, 1);
  assert.deepEqual(result?.season.endsAt, ENDS);
  assert.equal(result?.archived, false);
  assert.deepEqual(mock.memory.archives, []);
  assert.deepEqual(mock.memory.snapshots, []);
  assert.deepEqual(mock.memory.ledger, ledger);
  assert.deepEqual(mock.memory.codes, []);
  assert.deepEqual(mock.memory.clans[0], { ...clan, treasuryBalance: 0n, level: 1, warWins: 0 });
  assert.equal(mock.memory.groups[0]?.treasuryBalance, 500_000_000n);
  assert.equal(mock.memory.groups[0]?.worldBossState, null);
  assert.deepEqual(mock.memory.groups[0]?.groupEventState, carry);

  const saved = mock.memory.profiles[0]!;
  const { rpgState, ...balances } = saved;
  assert.deepEqual(balances, {
    ...Object.fromEntries(Object.entries(profile).filter(([key]) => key !== "rpgState")),
    moneyBalance: 25_000n,
    bankBalance: 0n,
    totalMoneyEarned: 25_000n,
    level: 1,
    experience: 0,
    pointsBalance: 0,
    totalPointsEarned: 0,
    limitBalance: 14,
    reservedLimit: 0,
    totalGamesPlayed: 0,
    totalGamesWon: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastDailyClaimAt: null,
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
  });
  const state = parseRpgState(rpgState);
  assert.equal(state.hp, 100);
  assert.equal(state.skills.str, 0);
  assert.deepEqual(state.items, {});
  assert.deepEqual(state.cooldowns, {});
  assert.equal(state.spouseJid, "628223456789@s.whatsapp.net");
  assert.equal(state.marriedAt, +NOW);
  assert.equal(state.dowryAmount, "99");
  assert.equal(state.npcRomance.maxSlots, 3);
  assert.equal(state.customTitle, "Veteran");
  assert.deepEqual(state.achievements, ["aktif_grup", "pasangan_sah", "sultan_berkelas"]);
  assert.equal(state.prestige, 0);
  assert.equal(state.legacyStars, 6);
  assert.equal(getLegacyStarXpBonusPercent(state), 5);
  assert.deepEqual(state.cards, {});
  assert.deepEqual(state.permanentAlbum, { satu: 5, dua: 1 });
  assert.equal(getActiveGroupXpMultiplier(GROUP, +NOW), 1);
  assert.equal(getActiveFlashWeather(GROUP, +NOW), null);

  // Double-reset manual dalam 5 menit ditolak tanpa konfirmasi
  await assert.rejects(
    service.triggerManualReset(OWNER, { now: new Date(+NOW + 60_000) }),
    /5 menit/,
  );
});

test("arsip 1 ke 2 memakai enam kategori dan memberikan badge pemenang", async (t) => {
  allowTestOwner(t);
  const groups = [GROUP, OTHER_GROUP, PRIVATE_GROUP, EXPIRED_GROUP].map((groupJid) =>
    buildTenantGroup({
      groupJid,
      excludedFromGlobal: groupJid === PRIVATE_GROUP,
      status: groupJid === EXPIRED_GROUP ? TenantStatus.EXPIRED : TenantStatus.ACTIVE,
      expiresAt: null,
    }),
  );
  const mock = buildSeasonRepositoryMock({ groups });
  const service = new SeasonService(mock.repository);
  await service.triggerManualReset(OWNER, { now: NOW });

  const candidates = Array.from({ length: 13 }, (_, i) =>
    buildMemberProfile({
      id: String(i),
      userJid: `628200000${i}@s.whatsapp.net`,
      groupJid: i < 8 ? GROUP : OTHER_GROUP,
      level: 10 + i,
      experience: 500 + i,
      moneyBalance: BigInt(1_000 + i),
      totalGamesWon: i + 1,
      rpgState: { bossDamageTotal: 50 + i },
    }),
  );
  const ownerLid = "999888777666@lid";
  roleGuard.registerSuperOwnerAliases([OWNER, ownerLid]);
  const excluded = [
    { userJid: OWNER },
    { userJid: ownerLid },
    { userJid: BOT },
    { groupJid: PRIVATE_GROUP },
    { groupJid: EXPIRED_GROUP },
    { level: 1, experience: 0 },
  ].map((overrides, i) =>
    buildMemberProfile({
      id: `excluded-${i}`,
      groupJid: GROUP,
      userJid: `62890000${i}@s.whatsapp.net`,
      moneyBalance: 999_999_999n,
      level: 999,
      experience: 2_000_000,
      ...overrides,
    }),
  );
  mock.memory.profiles = [...candidates, ...excluded];
  mock.memory.clans = [makeClan(candidates[0]!.userJid), makeClan(candidates[1]!.userJid, 0, "nol")];
  service.setBotJids(new Set([BOT.replace("@", ":1@")]));

  const global = await service.getGlobalLeaderboard({ category: "NET_WORTH", now: ENDS });
  assert.deepEqual(
    global.map((row) => row.subjectId),
    candidates
      .slice(3)
      .reverse()
      .map((row) => row.userJid),
  );
  assert.equal(await service.runAutoResetIfDue(new Date(+ENDS - 1)), null);
  const result = await service.runAutoResetIfDue(ENDS);
  assert.equal(result?.season.currentSeasonNumber, 2);
  assert.equal(result?.archived, true);
  const history = await service.getSeasonHistory(1);
  assert.equal(history?.archive.totalPlayers, 13);
  assert.equal(history?.archive.totalGroups, 2);
  assert.equal((await service.getSeasonHistory()).length, 1);
  assert.deepEqual(
    new Set(history?.snapshots.map((row) => row.category)),
    new Set(SEASON_CATEGORIES),
  );
  assert.equal(
    history?.snapshots.filter(
      (row) => row.scope === "GROUP" && row.groupJid === GROUP && row.category === "LEVEL",
    ).length,
    3,
  );
  // Grup excludedFromGlobal tetap dapat arsip & badge GROUP lokal tanpa masuk GLOBAL
  assert.equal(
    history?.snapshots.filter(
      (row) =>
        row.scope === "GROUP" && row.groupJid === PRIVATE_GROUP && row.category === "NET_WORTH",
    ).length,
    1,
  );
  // Clan warWins === 0 tidak masuk arsip CLAN
  assert.equal(
    history?.snapshots.filter((row) => row.category === "CLAN" && row.displayLabel === "Geng nol")
      .length,
    0,
  );
  // Semua snapshot GLOBAL memiliki scopeKey = "GLOBAL"
  assert.ok(
    history?.snapshots
      .filter((row) => row.scope === "GLOBAL")
      .every((row) => row.scopeKey === "GLOBAL"),
  );
  assert.equal(
    (await service.getGlobalLeaderboard({ category: "NET_WORTH", seasonNumber: 1 })).length,
    10,
  );

  const winner = mock.memory.profiles.find((row) => row.id === "12")!;
  const state = parseRpgState(winner.rpgState);
  assert.ok(
    state.seasonBadges.some(
      (badge) => badge.scope === "GLOBAL" && badge.category === "LEVEL" && badge.rank === 1,
    ),
  );
  assert.ok(state.seasonBadges.some((badge) => badge.scope === "GROUP" && badge.rank === 1));
  assert.deepEqual(parseRpgState(serializeRpgState(state)).seasonBadges, state.seasonBadges);
  assert.ok(
    mock.memory.profiles
      .filter((row) => row.id.startsWith("excluded-") && row.groupJid !== PRIVATE_GROUP)
      .every((row) => parseRpgState(row.rpgState).seasonBadges.length === 0),
  );
  const privateMember = mock.memory.profiles.find((row) => row.groupJid === PRIVATE_GROUP)!;
  assert.ok(
    parseRpgState(privateMember.rpgState).seasonBadges.every((badge) => badge.scope === "GROUP"),
  );
});

test("scheduler mengumumkan reset ke tenant ACTIVE dan reset ganda tidak terkomit", async (t) => {
  allowTestOwner(t);
  const blockedGroup = "500@g.us";
  const mock = buildSeasonRepositoryMock({
    groups: [
      buildTenantGroup({ groupJid: GROUP }),
      buildTenantGroup({ groupJid: PRIVATE_GROUP, excludedFromGlobal: true }),
      buildTenantGroup({ groupJid: blockedGroup, status: TenantStatus.ACTIVE, isBlocked: true }),
      buildTenantGroup({ groupJid: EXPIRED_GROUP, status: TenantStatus.EXPIRED }),
    ],
  });
  const service = new SeasonService(mock.repository);
  await service.triggerManualReset(OWNER, { now: new Date(Date.now() - 1000) });
  const { socket, sentMessages } = buildMockSocket();
  const scheduler = new SeasonScheduler(service);
  t.after(() => scheduler.stop());
  scheduler.start(socket);
  scheduler.onSocketOpen(socket);
  await setImmediate();

  // Pastikan purgeSeasonCaches ikut membersihkan sesi casino lintas Season
  const fakeSessions = casinoPackService as unknown as {
    hilowSessions: Map<string, { groupJid: string; userJid: string; bet: bigint; expiresAt: number }>;
  };
  fakeSessions.hilowSessions.set(`${GROUP}::628222222222@s.whatsapp.net`, {
    groupJid: GROUP,
    userJid: "628222222222@s.whatsapp.net",
    bet: 5_000_000n,
    expiresAt: Date.now() + 60_000,
  });

  const due = mock.memory.state!.endsAt!;
  const results = await Promise.all([scheduler.tick(due), service.runAutoResetIfDue(due)]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(mock.memory.archives.length, 1);
  assert.equal(mock.memory.state?.currentSeasonNumber, 2);
  assert.equal(casinoPackService.getHiLowSession(GROUP, "628222222222@s.whatsapp.net"), null);
  assert.deepEqual(
    sentMessages.map(({ jid }) => jid),
    [GROUP, PRIVATE_GROUP],
  );
  assert.match(JSON.stringify(sentMessages[0]?.content), /Season 2.*WIB/);
});

test("kegagalan transaksi membatalkan reset, arsip, dan purge", async (t) => {
  allowTestOwner(t);
  const mock = buildSeasonRepositoryMock({
    groups: [buildTenantGroup({ groupJid: GROUP })],
    profiles: [buildMemberProfile({ groupJid: GROUP, moneyBalance: 99_000n })],
  });
  const service = new SeasonService(mock.repository);
  await service.triggerManualReset(OWNER, { now: NOW });
  mock.memory.profiles[0]!.moneyBalance = 99_000n;
  mock.failCodeDeletion();
  setCachedGroupXpEvent(GROUP, {
    groupJid: GROUP,
    multiplier: 2,
    startedByJid: OWNER,
    startedAt: +NOW,
    endsAt: +ENDS + 60_000,
    label: "Tes",
  });
  t.after(() => setCachedGroupXpEvent(GROUP, null));

  await assert.rejects(service.runAutoResetIfDue(ENDS), /Simulasi/);
  assert.equal(mock.memory.state?.currentSeasonNumber, 1);
  assert.equal(mock.memory.profiles[0]?.moneyBalance, 99_000n);
  assert.deepEqual(mock.memory.archives, []);
  assert.deepEqual(mock.memory.snapshots, []);
  assert.equal(getActiveGroupXpMultiplier(GROUP, +ENDS), 2);
});
