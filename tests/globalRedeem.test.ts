import assert from "node:assert/strict";
import test from "node:test";
import {
  TenantStatus,
  type GlobalRedeemCode,
  type GroupMemberProfile,
  type TenantGroup,
} from "@prisma/client";

import { commandRouter } from "../src/commands";
import { handleSuperRedeem } from "../src/commands/redeem/superRedeem.command";
import { handleListKode, handleRedeem } from "../src/commands/rpg/expansion/redeem";
import { AppUserError } from "../src/errors/appUserError";
import { parseCreateGlobalRedeemArgs } from "../src/services/redeem/globalRedeem.parser";
import { GlobalRedeemService } from "../src/services/redeem/globalRedeem.service";
import type {
  BroadcastSocketLike,
  GlobalRedeemCodeStore,
  GlobalRedeemDb,
  GlobalRedeemTenantStore,
} from "../src/services/redeem/globalRedeem.types";
import { parseRpgState } from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

function createGlobalRedeemHarness(
  initialTenants: TenantGroup[],
  initialProfiles: GroupMemberProfile[] = [],
  rollInt: (min: number, max: number) => number = (min) => min,
) {
  const codes = new Map<string, GlobalRedeemCode>();
  const profiles = new Map<string, GroupMemberProfile>();
  const txLogs: { asset: string; amount: number | bigint; note?: string }[] = [];
  let seq = 1;

  for (const p of initialProfiles) {
    profiles.set(`${p.groupJid}:${p.userJid}`, p);
  }

  const redeemRepo: GlobalRedeemCodeStore = {
    findByCode: async (code: string) => codes.get(code.toUpperCase()) ?? null,
    listRecent: async (limit = 20) => Array.from(codes.values()).slice(0, limit),
    listActiveForGroup: async (groupJid: string, excludedFromGlobal: boolean, now = new Date()) =>
      Array.from(codes.values()).filter((c) => {
        if (!c.isActive) return false;
        if (c.expiresAt && c.expiresAt.getTime() <= now.getTime()) return false;
        if (c.scope === "ALL") return true;
        if (c.scope === "GROUP") return c.targetGroupJid === groupJid;
        return excludedFromGlobal;
      }),
    create: async (input) => {
      const rec: GlobalRedeemCode = {
        id: `grc_${String(seq++)}`,
        code: input.code.toUpperCase(),
        scope: input.scope,
        targetGroupJid: input.targetGroupJid,
        targetTenantCode: input.targetTenantCode,
        rewardLimit: input.rewardLimit,
        rewardMoney: input.rewardMoney,
        rewardPoints: input.rewardPoints,
        rewardXp: input.rewardXp,
        rewardCrates: input.rewardCrates,
        rewardItems: input.rewardItems,
        isMystery: input.isMystery,
        minLevel: input.minLevel,
        maxClaims: input.maxClaims,
        claimedByJids: [],
        claimedCount: 0,
        isActive: true,
        createdBy: input.createdBy,
        expiresAt: input.expiresAt,
        createdAt: input.createdAt ?? new Date(),
        updatedAt: new Date(),
      };
      codes.set(rec.code, rec);
      return rec;
    },
    recordClaim: async (id: string, claimedByJids: string[]) => {
      for (const [k, rec] of codes.entries()) {
        if (rec.id === id) {
          const next: GlobalRedeemCode = {
            ...rec,
            claimedByJids,
            claimedCount: rec.claimedCount + 1,
            updatedAt: new Date(),
          };
          codes.set(k, next);
          return next;
        }
      }
      throw new Error("Code not found");
    },
    deactivateByCode: async (code: string) => {
      const rec = codes.get(code.toUpperCase());
      if (!rec) return null;
      const next = { ...rec, isActive: false };
      codes.set(rec.code, next);
      return next;
    },
  };

  const applyProfileUpdate = (existing: GroupMemberProfile, data: Record<string, unknown>) => {
    const incOrSetNum = (cur: number, val: unknown): number => {
      if (typeof val === "number") return val;
      if (val && typeof val === "object" && "increment" in val) {
        return cur + Number((val as { increment: number }).increment);
      }
      return cur;
    };
    const incOrSetBig = (cur: bigint, val: unknown): bigint => {
      if (typeof val === "bigint") return val;
      if (val && typeof val === "object" && "increment" in val) {
        return cur + BigInt((val as { increment: bigint }).increment);
      }
      return cur;
    };
    const next: GroupMemberProfile = {
      ...existing,
      limitBalance: incOrSetNum(existing.limitBalance, data.limitBalance),
      totalLimitsEarned: incOrSetNum(existing.totalLimitsEarned, data.totalLimitsEarned),
      pointsBalance: incOrSetNum(existing.pointsBalance, data.pointsBalance),
      totalPointsEarned: incOrSetNum(existing.totalPointsEarned, data.totalPointsEarned),
      experience: incOrSetNum(existing.experience, data.experience),
      level: typeof data.level === "number" ? data.level : existing.level,
      moneyBalance: incOrSetBig(existing.moneyBalance, data.moneyBalance),
      totalMoneyEarned: incOrSetBig(existing.totalMoneyEarned, data.totalMoneyEarned),
      rpgState: (data.rpgState !== undefined ? data.rpgState : existing.rpgState) as GroupMemberProfile["rpgState"],
    };
    profiles.set(`${next.groupJid}:${next.userJid}`, next);
    return next;
  };

  const db: GlobalRedeemDb = {
    $transaction: async <T,>(
      fn: (tx: {
        groupMemberProfile: {
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<GroupMemberProfile>;
          updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
        };
      }) => Promise<T>,
    ) => {
      return fn({
        groupMemberProfile: {
          update: async ({ where, data }) => {
            const target = Array.from(profiles.values()).find((p) => p.id === where.id);
            if (!target) throw new Error("Profile not found");
            return applyProfileUpdate(target, data);
          },
          updateMany: async ({ where, data }) => {
            const target = Array.from(profiles.values()).find((p) => p.id === where.id);
            if (!target) return { count: 0 };
            applyProfileUpdate(target, data);
            return { count: 1 };
          },
        },
      });
    },
  };

  const tenantRepo: GlobalRedeemTenantStore = {
    findByGroupJid: async (groupJid) => initialTenants.find((t) => t.groupJid === groupJid) ?? null,
    findByTenantCode: async (code) =>
      initialTenants.find((t) => t.tenantCode === code.toUpperCase()) ?? null,
    listActive: async (now = new Date()) =>
      initialTenants.filter(
        (t) =>
          t.status === TenantStatus.ACTIVE &&
          !t.isBlocked &&
          (!t.expiresAt || t.expiresAt.getTime() > now.getTime()),
      ),
  };

  const service = new GlobalRedeemService(
    redeemRepo,
    {
      findOrCreate: async (groupJid, userJid) => {
        const key = `${groupJid}:${userJid}`;
        const existing = profiles.get(key);
        if (existing) return existing;
        const created = buildMemberProfile({
          id: `prof_${String(seq++)}`,
          groupJid,
          userJid,
          level: 1,
          experience: 0,
        });
        profiles.set(key, created);
        return created;
      },
    },
    {
      create: async (data) => {
        txLogs.push({ asset: String(data.asset), amount: data.amount, note: data.note });
        return {};
      },
    },
    tenantRepo,
    db,
    rollInt,
  );

  return { service, codes, profiles, txLogs };
}

void test("Command registry and permissions enforce Super Owner across private chat & group", async () => {
  assert.equal(commandRouter.has("koderedeem"), true);
  assert.equal(commandRouter.has("sacode"), true);
  assert.equal(commandRouter.has("kodeevent"), true);
  assert.equal(commandRouter.has("buatkodeevent"), true);

  const memberCtx = buildCommandContext({
    commandName: "koderedeem",
    args: ["list"],
    role: "MEMBER",
  });
  await handleSuperRedeem(memberCtx);
  assert.match(memberCtx.replies[0] ?? "", /hanya bisa digunakan oleh Super Owner/i);

  const ownerCtx = buildCommandContext({
    commandName: "koderedeem",
    args: ["list"],
    role: "TENANT_OWNER",
  });
  await handleSuperRedeem(ownerCtx);
  assert.match(ownerCtx.replies[0] ?? "", /hanya bisa digunakan oleh Super Owner/i);
});

void test("Parser supports presets, crates, items, mystery, duration, targets, and rejects typos", () => {
  const creator = "628111111111@s.whatsapp.net";
  const parsed = parseCreateGlobalRedeemArgs(
    [
      "WEEKEND26",
      "preset:weekend",
      "limit:12",
      "uang:2.5jt",
      "peti:mythic=2,common=1",
      "item:batutempa=2,jampasir",
      "kuota:80",
      "durasi:3hari",
      "minlv:5",
      "target:nonglobal",
      "nobc",
    ],
    creator,
  );

  assert.equal(parsed.code, "WEEKEND26");
  assert.equal(parsed.rewards.limit, 12);
  assert.equal(parsed.rewards.money, 2_500_000n);
  assert.equal(parsed.rewards.points, 300);
  assert.equal(parsed.rewards.xp, 250);
  assert.equal(parsed.rewards.crates.mythic, 2);
  assert.equal(parsed.rewards.crates.common, 1);
  assert.equal(parsed.rewards.items.batutempa, 2);
  assert.equal(parsed.rewards.items.jampasir, 1);
  assert.equal(parsed.maxClaims, 80);
  assert.equal(parsed.durationMs, 3 * 24 * 60 * 60 * 1000);
  assert.equal(parsed.minLevel, 5);
  assert.equal(parsed.scope, "NON_GLOBAL");
  assert.equal(parsed.autoBroadcast, false);
  assert.equal(parsed.useHidetag, false);

  const withHidetag = parseCreateGlobalRedeemArgs(["EVENTHT", "preset:weekend", "hidetag"], creator);
  assert.equal(withHidetag.useHidetag, true);

  assert.throws(
    () => parseCreateGlobalRedeemArgs(["TESTBAD", "item:pedangnaga=1"], creator),
    /tidak ada di katalog/i,
  );
  assert.throws(
    () => parseCreateGlobalRedeemArgs(["TESTBAD", "peti:platinum=1"], creator),
    /Jenis peti/i,
  );
  assert.throws(() => parseCreateGlobalRedeemArgs(["TESTEMPTY"], creator), /minimal satu hadiah/i);
});

void test("Top Global fairness guard protects ALL scope while Non-Global allows high rewards", async () => {
  const grpA = buildTenantGroup({ groupJid: "120363A@g.us", tenantCode: "GRPA" });
  const grpNonGlobal = buildTenantGroup({
    id: "t-ng",
    groupJid: "120363NG@g.us",
    tenantCode: "SANDBOX",
    excludedFromGlobal: true,
  });
  const h = createGlobalRedeemHarness([grpA, grpNonGlobal]);

  await assert.rejects(
    () =>
      h.service.createEventCode({
        code: "OPALL",
        createdBy: "6281@s.whatsapp.net",
        scope: "ALL",
        rewards: { limit: 10, money: 200_000_000n, points: 0, xp: 0, crates: {}, items: {} },
        isMystery: false,
        minLevel: 3,
        maxClaims: 50,
        durationMs: 3_600_000,
        autoBroadcast: false,
        useHidetag: true,
      }),
    /target:nonglobal/i,
  );

  const nonGlobal = await h.service.createEventCode({
    code: "SULTANNG",
    createdBy: "6281@s.whatsapp.net",
    scope: "NON_GLOBAL",
    rewards: { limit: 50, money: 200_000_000n, points: 1000, xp: 5000, crates: { legendary: 5 }, items: {} },
    isMystery: false,
    minLevel: 0,
    maxClaims: 50,
    durationMs: null,
    autoBroadcast: false,
    useHidetag: true,
  });
  assert.equal(nonGlobal.record.scope, "NON_GLOBAL");
});

void test("Global redeem grants full RPG bundle, blocks tuyul level & cross-group LID/phone double claims", async () => {
  const grpA = buildTenantGroup({ groupJid: "120363A@g.us", tenantCode: "GRPA" });
  const grpB = buildTenantGroup({ id: "t-b", groupJid: "120363B@g.us", tenantCode: "GRPB" });
  const userLow = buildMemberProfile({
    id: "p-low",
    groupJid: grpA.groupJid,
    userJid: "628333@s.whatsapp.net",
    level: 1,
    experience: 0,
  });
  const userAInA = buildMemberProfile({
    id: "p-a1",
    groupJid: grpA.groupJid,
    userJid: "628444@s.whatsapp.net",
    level: 10,
    experience: 2500,
    pointsBalance: 100,
    totalPointsEarned: 100,
    limitBalance: 50,
    totalLimitsEarned: 50,
    moneyBalance: 100_000n,
    totalMoneyEarned: 100_000n,
  });
  const userAInB = buildMemberProfile({
    id: "p-a2",
    groupJid: grpB.groupJid,
    userJid: "999888777@lid",
    level: 10,
    experience: 2500,
  });
  const h = createGlobalRedeemHarness([grpA, grpB], [userLow, userAInA, userAInB]);

  await h.service.createEventCode({
    code: "KOMPENSASI01",
    createdBy: "628111@s.whatsapp.net",
    scope: "ALL",
    rewards: {
      limit: 15,
      money: 3_000_000n,
      points: 400,
      xp: 600,
      crates: { mythic: 1 },
      items: { elixir: 1, jampasir: 1 },
    },
    isMystery: false,
    minLevel: 3,
    maxClaims: 2,
    durationMs: 24 * 60 * 60 * 1000,
    autoBroadcast: false,
    useHidetag: true,
  });

  // Account below minLevel (Lv.1 < Lv.3) rejected WITHOUT consuming claim quota!
  await assert.rejects(
    () => h.service.redeemCode(grpA.groupJid, "628333@s.whatsapp.net", "kompensasi01"),
    /minimal \*Lv\.3\*/i,
  );
  assert.equal(h.codes.get("KOMPENSASI01")?.claimedCount, 0);

  // Eligible user claims in Group A with both phone JID & LID stored in candidates
  const claimed = await h.service.redeemCode(grpA.groupJid, "628444@s.whatsapp.net", "KOMPENSASI01", {
    candidateJids: ["628444@s.whatsapp.net", "999888777@lid"],
  });
  assert.equal(claimed.claimsUsed, 1);
  assert.equal(claimed.currentLimit, 65);
  assert.equal(claimed.currentPoints, 500);
  assert.equal(claimed.currentMoney, 3_100_000n);
  assert.equal(claimed.currentXp, 3100);
  const updatedProfile = h.profiles.get(`${grpA.groupJid}:628444@s.whatsapp.net`);
  assert.ok(updatedProfile);
  const rpgState = parseRpgState(updatedProfile.rpgState);
  assert.equal(rpgState.crates.mythic, 1);
  assert.equal(rpgState.items.elixir, 1);
  assert.equal(rpgState.items.jampasir, 1);

  // Ledger audit created for MONEY, LIMIT, POINT, EXPERIENCE
  assert.equal(h.txLogs.length, 4);

  // Same human tries redeeming in Group B using their LID -> BLOCKED across groups!
  await assert.rejects(
    () =>
      h.service.redeemCode(grpB.groupJid, "999888777@lid", "KOMPENSASI01", {
        candidateJids: ["999888777@lid", "628444@s.whatsapp.net"],
      }),
    /sudah pernah mengklaim/i,
  );

  // Deactivating code stops subsequent claims cleanly
  await h.service.deactivateCode("KOMPENSASI01");
  await assert.rejects(
    () => h.service.redeemCode(grpB.groupJid, "628555@s.whatsapp.net", "KOMPENSASI01"),
    /sudah dinonaktifkan/i,
  );
});

void test("Mystery mode rolls weighted tiers and honors expiry", async () => {
  const grpA = buildTenantGroup({ groupJid: "120363A@g.us", tenantCode: "GRPA" });
  const now = new Date("2026-12-03T10:00:00Z");
  const p = buildMemberProfile({
    id: "p-mys",
    groupJid: grpA.groupJid,
    userJid: "628777@s.whatsapp.net",
    level: 10,
    experience: 2500,
    rpgState: null,
  });
  // Force roll 100 -> JACKPOT SULTAN (45+30+18+7 = 100)
  const h = createGlobalRedeemHarness([grpA], [p], (_min, max) => max);

  await h.service.createEventCode({
    code: "MISTERI77",
    createdBy: "628111@s.whatsapp.net",
    scope: "ALL",
    rewards: { limit: 0, money: 0n, points: 0, xp: 0, crates: {}, items: {} },
    isMystery: true,
    minLevel: 3,
    maxClaims: 10,
    durationMs: 60 * 60 * 1000,
    autoBroadcast: false,
    useHidetag: true,
    now,
  });

  const res = await h.service.redeemCode(grpA.groupJid, "628777@s.whatsapp.net", "MISTERI77", {
    now: new Date(now.getTime() + 10_000),
  });
  assert.equal(res.mysteryTierLabel, "JACKPOT SULTAN");
  assert.equal(res.rewards.crates.legendary, 1);
  assert.equal(res.rewards.items.jampasir, 1);

  await assert.rejects(
    () =>
      h.service.redeemCode(grpA.groupJid, "628888@s.whatsapp.net", "MISTERI77", {
        now: new Date(now.getTime() + 2 * 60 * 60 * 1000),
      }),
    /kedaluwarsa/i,
  );
});

void test("SuperAdmin .koderedeem defaults to broadcast without hidetag & supports opt-in hidetag", async () => {
  const grpActive1 = buildTenantGroup({ id: "g1", groupJid: "g1@g.us", tenantCode: "GRP1", name: "Grup 1" });
  const grpActive2 = buildTenantGroup({
    id: "g2",
    groupJid: "g2@g.us",
    tenantCode: "GRP2",
    name: "Grup 2",
    excludedFromGlobal: true,
  });
  const grpExpired = buildTenantGroup({
    id: "g3",
    groupJid: "g3@g.us",
    tenantCode: "EXPG",
    status: TenantStatus.EXPIRED,
  });
  const grpBlocked = buildTenantGroup({
    id: "g4",
    groupJid: "g4@g.us",
    tenantCode: "BLKG",
    isBlocked: true,
  });

  const h = createGlobalRedeemHarness([grpActive1, grpActive2, grpExpired, grpBlocked]);

  const sent: { jid: string; text: string; mentions?: string[] }[] = [];
  const fakeSocket: BroadcastSocketLike = {
    groupMetadata: async (jid) => {
      if (jid === "g2@g.us") throw new Error("metadata timeout");
      return { participants: [{ id: "62811@s.whatsapp.net" }, { id: "62822@s.whatsapp.net" }] };
    },
    sendMessage: async (jid, content) => {
      sent.push({ jid, text: content.text, mentions: content.mentions });
      return {};
    },
  };

  // Run from Private Chat (isGroup: false)!
  const pcCtx = buildCommandContext({
    isGroup: false,
    chatJid: "628111111111@s.whatsapp.net",
    senderJid: "628111111111@s.whatsapp.net",
    senderUserJid: "628111111111@s.whatsapp.net",
    tenantGroup: undefined,
    role: "SUPER_OWNER",
    commandName: "koderedeem",
    args: ["buat", "MERDEKA26", "preset:kompensasi", "kuota:50"],
    socket: fakeSocket as never,
  });

  await handleSuperRedeem(pcCtx, { service: h.service });
  assert.match(pcCtx.replies[0] ?? "", /KODE REDEEM EVENT DIBUAT/i);
  assert.match(pcCtx.replies[0] ?? "", /Terkirim ke \*2\/2\* grup/i);
  assert.match(pcCtx.replies[0] ?? "", /broadcast tanpa tag/i);

  // Default broadcast sends plain text without hidetag mentions to active groups!
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.jid, "g1@g.us");
  assert.equal(sent[0]?.mentions, undefined);
  assert.match(sent[0]?.text ?? "", /\.redeem MERDEKA26/);
  assert.equal(sent[1]?.jid, "g2@g.us");
  assert.equal(sent[1]?.mentions, undefined);

  // Manual bc without flags sends broadcast without mentions; explicit hidetag adds mentions cleanly
  sent.length = 0;
  const bcPlainCtx = buildCommandContext({
    isGroup: false,
    role: "SUPER_OWNER",
    commandName: "koderedeem",
    args: ["bc", "MERDEKA26"],
    socket: fakeSocket as never,
  });
  await handleSuperRedeem(bcPlainCtx, { service: h.service });
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.mentions, undefined);
  assert.match(bcPlainCtx.replies[0] ?? "", /Total Hidetag: 0 member/i);

  sent.length = 0;
  const bcHidetagCtx = buildCommandContext({
    isGroup: false,
    role: "SUPER_OWNER",
    commandName: "koderedeem",
    args: ["bc", "MERDEKA26", "hidetag"],
    socket: fakeSocket as never,
  });
  await handleSuperRedeem(bcHidetagCtx, { service: h.service });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0]?.mentions, ["62811@s.whatsapp.net", "62822@s.whatsapp.net"]);
  assert.equal(sent[1]?.mentions, undefined);
  assert.match(bcHidetagCtx.replies[0] ?? "", /Total Hidetag: 2 member/i);
});

void test("Unified .redeem & .listkode seamlessly fall back to Global Event Codes", async () => {
  const grpA = buildTenantGroup({ groupJid: "120363A@g.us", tenantCode: "GRPA" });
  const p = buildMemberProfile({
    id: "p-uni",
    groupJid: grpA.groupJid,
    userJid: "628999@s.whatsapp.net",
    level: 5,
    experience: 500,
    rpgState: null,
  });
  const h = createGlobalRedeemHarness([grpA], [p]);
  await h.service.createEventCode({
    code: "GLOBAL99",
    createdBy: "628111@s.whatsapp.net",
    scope: "ALL",
    rewards: { limit: 7, money: 1_000_000n, points: 100, xp: 0, crates: { uncommon: 1 }, items: {} },
    isMystery: false,
    minLevel: 3,
    maxClaims: 10,
    durationMs: 3_600_000,
    autoBroadcast: false,
    useHidetag: true,
  });

  const redeemCtx = buildCommandContext({
    chatJid: grpA.groupJid,
    tenantGroup: grpA,
    senderJid: "628999@s.whatsapp.net",
    senderUserJid: "628999@s.whatsapp.net",
    senderAltJids: ["628999@s.whatsapp.net"],
    commandName: "redeem",
    args: ["GLOBAL99"],
  });

  await handleRedeem(redeemCtx, {
    expansionService: {
      redeemCode: async (_g, _u, code) => {
        throw new AppUserError(`Kode redeem "${code.toUpperCase()}" tidak ditemukan di grup ini.`);
      },
      listRedeemCodes: async () => [],
    },
    globalService: h.service,
  });

  assert.match(redeemCtx.replies[0] ?? "", /REDEEM EVENT BERHASIL/i);
  assert.match(redeemCtx.replies[0] ?? "", /GLOBAL99/);
  assert.match(redeemCtx.replies[0] ?? "", /Uncommon Crate/);

  const listCtx = buildCommandContext({
    chatJid: grpA.groupJid,
    tenantGroup: grpA,
    commandName: "listkode",
  });
  await handleListKode(listCtx, {
    expansionService: {
      redeemCode: async () => {
        throw new Error("unused");
      },
      listRedeemCodes: async () => [],
    },
    globalService: h.service,
  });
  assert.match(listCtx.replies[0] ?? "", /Event Super Owner/i);
  assert.match(listCtx.replies[0] ?? "", /GLOBAL99/);
});
