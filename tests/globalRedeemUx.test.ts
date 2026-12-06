import assert from "node:assert/strict";
import test from "node:test";
import { TenantStatus, type GlobalRedeemCode, type GroupMemberProfile, type TenantGroup } from "@prisma/client";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import { handleSuperRedeem } from "../src/commands/redeem/superRedeem.command";
import { handleListKode } from "../src/commands/rpg/expansion/redeem";
import { env } from "../src/config/env";
import { FeatureGuard } from "../src/guards/featureGuard";
import { RoleGuard } from "../src/guards/roleGuard";
import { TenantGuard } from "../src/guards/tenantGuard";
import { InteractiveReplyService } from "../src/services/interactiveSession/interactiveReply.service";
import { MenuService } from "../src/services/menu/menu.service";
import { parseEditGlobalRedeemArgs, parseGlobalRedeemFormText } from "../src/services/redeem/globalRedeemForm.parser";
import { GlobalRedeemService } from "../src/services/redeem/globalRedeem.service";
import type { BroadcastSocketLike, GlobalRedeemCodeStore, GlobalRedeemDb, GlobalRedeemTenantStore } from "../src/services/redeem/globalRedeem.types";
import { GlobalRedeemWizardService } from "../src/services/redeem/globalRedeemWizard.service";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

function createUxHarness(tenants: TenantGroup[], initialProfiles: GroupMemberProfile[] = []) {
  const codes = new Map<string, GlobalRedeemCode>();
  const profiles = new Map<string, GroupMemberProfile>();
  let seq = 1;
  for (const p of initialProfiles) profiles.set(`${p.groupJid}:${p.userJid}`, p);

  const redeemRepo: GlobalRedeemCodeStore = {
    findByCode: async (code) => codes.get(code.toUpperCase()) ?? null,
    listRecent: async (limit = 20) => Array.from(codes.values()).slice(0, limit),
    listActiveForGroup: async (groupJid, excludedFromGlobal, now = new Date()) =>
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
    recordClaim: async (id, claimedByJids) => {
      for (const [k, rec] of codes.entries()) {
        if (rec.id === id) {
          const next = { ...rec, claimedByJids, claimedCount: rec.claimedCount + 1, updatedAt: new Date() };
          codes.set(k, next);
          return next;
        }
      }
      throw new Error("Code not found");
    },
    deactivateByCode: async (code) => {
      const rec = codes.get(code.toUpperCase());
      if (!rec) return null;
      const next = { ...rec, isActive: false };
      codes.set(rec.code, next);
      return next;
    },
    updateById: async (id, data) => {
      for (const [k, rec] of codes.entries()) {
        if (rec.id === id) {
          const next: GlobalRedeemCode = {
            ...rec,
            ...(typeof data.scope === "string" ? { scope: data.scope } : {}),
            ...(data.targetGroupJid !== undefined ? { targetGroupJid: data.targetGroupJid as string | null } : {}),
            ...(data.targetTenantCode !== undefined ? { targetTenantCode: data.targetTenantCode as string | null } : {}),
            ...(typeof data.rewardLimit === "number" ? { rewardLimit: data.rewardLimit } : {}),
            ...(typeof data.rewardMoney === "bigint" ? { rewardMoney: data.rewardMoney } : {}),
            ...(typeof data.rewardPoints === "number" ? { rewardPoints: data.rewardPoints } : {}),
            ...(typeof data.rewardXp === "number" ? { rewardXp: data.rewardXp } : {}),
            ...(data.rewardCrates !== undefined ? { rewardCrates: data.rewardCrates as GlobalRedeemCode["rewardCrates"] } : {}),
            ...(data.rewardItems !== undefined ? { rewardItems: data.rewardItems as GlobalRedeemCode["rewardItems"] } : {}),
            ...(typeof data.isMystery === "boolean" ? { isMystery: data.isMystery } : {}),
            ...(typeof data.minLevel === "number" ? { minLevel: data.minLevel } : {}),
            ...(typeof data.maxClaims === "number" ? { maxClaims: data.maxClaims } : {}),
            ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt as Date | null } : {}),
            ...(typeof data.isActive === "boolean" ? { isActive: data.isActive } : {}),
            updatedAt: new Date(),
          };
          codes.set(k, next);
          return next;
        }
      }
      throw new Error("Code not found");
    },
  };

  const tenantRepo: GlobalRedeemTenantStore = {
    findByGroupJid: async (jid) => tenants.find((t) => t.groupJid === jid) ?? null,
    findByTenantCode: async (c) => tenants.find((t) => t.tenantCode === c.toUpperCase()) ?? null,
    listActive: async () => tenants.filter((t) => t.status === TenantStatus.ACTIVE && !t.isBlocked),
  };

  const db: GlobalRedeemDb = {
    $transaction: async <T,>(fn: (tx: never) => Promise<T>) =>
      fn({
        groupMemberProfile: {
          update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const target = Array.from(profiles.values()).find((p) => p.id === where.id);
            if (!target) throw new Error("Profile not found");
            const next = { ...target, ...data } as GroupMemberProfile;
            profiles.set(`${next.groupJid}:${next.userJid}`, next);
            return next;
          },
          updateMany: async () => ({ count: 1 }),
        },
      } as never),
  };

  const service = new GlobalRedeemService(
    redeemRepo,
    { findOrCreate: async (g, u) => profiles.get(`${g}:${u}`) ?? buildMemberProfile({ groupJid: g, userJid: u }) },
    { create: async () => ({}) },
    tenantRepo,
    db,
  );
  const wizard = new GlobalRedeemWizardService(service);
  return { service, wizard, codes, profiles };
}

void test("Form multiline parser handles copy-paste MINJINEVERDIE template cleanly & triggers preview confirmation", async () => {
  const grpA = buildTenantGroup({ id: "ga", groupJid: "ga@g.us", tenantCode: "GRPA" });
  const h = createUxHarness([grpA]);

  // Verify form & katalog subcommands
  const formCtx = buildCommandContext({ role: "SUPER_OWNER", commandName: "koderedeem", args: ["form"] });
  await handleSuperRedeem(formCtx, { service: h.service, wizard: h.wizard });
  assert.match(formCtx.replies[0] ?? "", /^\.koderedeem\nkode:/);

  const catCtx = buildCommandContext({ role: "SUPER_OWNER", commandName: "koderedeem", args: ["katalog"] });
  await handleSuperRedeem(catCtx, { service: h.service, wizard: h.wizard });
  assert.match(catCtx.replies[0] ?? "", /batutempa/);
  assert.match(catCtx.replies[0] ?? "", /legendary/);

  const multilineArgsText = [
    "kode: MINJINEVERDIE",
    "uang: 5jt",
    "poin: 500",
    "xp: 500",
    "limit: 0",
    "peti: uncommon 3, mythic 3, legendary 1",
    "item: batutempa 7",
    "kuota: 30",
    "minlv: 5",
    "durasi: 24j",
    "target: all",
  ].join("\n");

  const parsedForm = parseGlobalRedeemFormText(multilineArgsText, "628111@s.whatsapp.net");
  assert.equal(parsedForm.skipPreview, false);
  assert.equal(parsedForm.input.code, "MINJINEVERDIE");
  assert.equal(parsedForm.input.rewards.money, 5_000_000n);
  assert.equal(parsedForm.input.rewards.crates.uncommon, 3);
  assert.equal(parsedForm.input.rewards.crates.mythic, 3);
  assert.equal(parsedForm.input.rewards.crates.legendary, 1);
  assert.equal(parsedForm.input.rewards.items.batutempa, 7);

  const sent: { jid: string; text: string; mentions?: string[] }[] = [];
  const fakeSocket: BroadcastSocketLike = {
    groupMetadata: async () => ({ participants: [{ id: "62811@s.whatsapp.net" }] }),
    sendMessage: async (jid, content) => {
      sent.push({ jid, text: content.text, mentions: content.mentions });
      return {};
    },
  };

  const submitFormCtx = buildCommandContext({
    isGroup: false,
    chatJid: "628111@s.whatsapp.net",
    senderJid: "628111@s.whatsapp.net",
    senderUserJid: "628111@s.whatsapp.net",
    role: "SUPER_OWNER",
    commandName: "koderedeem",
    args: ["kode:", "MINJINEVERDIE"],
    argsText: multilineArgsText,
    socket: fakeSocket as never,
  });
  await handleSuperRedeem(submitFormCtx, { service: h.service, wizard: h.wizard });
  assert.match(submitFormCtx.replies[0] ?? "", /PREVIEW KODE REDEEM/i);
  assert.equal(h.codes.has("MINJINEVERDIE"), false);

  // Confirm with GAS -> saves code and broadcasts without hidetag mentions by default!
  const confirmReplies: string[] = [];
  const handled = await h.wizard.handleIncomingReply({
    socket: fakeSocket,
    chatJid: "628111@s.whatsapp.net",
    senderCandidates: ["628111@s.whatsapp.net"],
    text: "GAS",
    sendReply: async (msg) => { confirmReplies.push(msg); },
  });
  assert.equal(handled, true);
  assert.equal(h.codes.has("MINJINEVERDIE"), true);
  assert.match(confirmReplies[0] ?? "", /KODE REDEEM AKTIF/i);
  assert.match(confirmReplies[0] ?? "", /broadcast tanpa tag/i);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.mentions, undefined);
});

void test("Interactive Wizard runs end-to-end via Private Chat InteractiveReplyService while ignoring unquoted group chat", async () => {
  const prevSuper = env.SUPER_OWNER_JIDS;
  const superJid = "62895366009208@s.whatsapp.net";
  env.SUPER_OWNER_JIDS = [superJid];
  try {
    const grpA = buildTenantGroup({ id: "ga", groupJid: "ga@g.us", tenantCode: "GRPA" });
    const h = createUxHarness([grpA]);

    const roleGuard = new RoleGuard(
      { findByGroupJid: async () => grpA } as never,
      {} as never,
    );
    const replyService = new InteractiveReplyService(
      { getActiveQuiz: () => null, getActiveTicTacToe: () => null } as never,
      roleGuard,
      new TenantGuard(),
      new FeatureGuard(),
      h.wizard,
    );

    const pcSent: string[] = [];
    const mockSocket = {
      sendMessage: async (_jid: string, content: { text: string }) => {
        pcSent.push(content.text);
        return {};
      },
    } as unknown as WASocket;

    const pcCtx = buildCommandContext({
      isGroup: false,
      chatJid: superJid,
      senderJid: superJid,
      senderUserJid: superJid,
      role: "SUPER_OWNER",
      commandName: "koderedeem",
      args: ["buat"],
    });
    await handleSuperRedeem(pcCtx, { service: h.service, wizard: h.wizard });
    assert.match(pcCtx.replies[0] ?? "", /WIZARD KODE REDEEM \(1\/4\)/i);

    const sendPcReply = async (text: string) =>
      replyService.handleIncomingReply(mockSocket, {
        key: { fromMe: false, remoteJid: superJid },
        message: { conversation: text },
      } as WAMessage);

    assert.equal(await sendPcReply("AUTO"), true);
    assert.match(pcSent.at(-1) ?? "", /Pilih nomor preset/i);

    assert.equal(await sendPcReply("6"), true); // custom
    assert.match(pcSent.at(-1) ?? "", /HADIAH DASAR/i);

    assert.equal(await sendPcReply("uang 2jt, poin 200"), true);
    assert.match(pcSent.at(-1) ?? "", /PETI & ITEM/i);

    assert.equal(await sendPcReply("uncommon 2, jampasir 1"), true);
    assert.match(pcSent.at(-1) ?? "", /ATURAN & TARGET/i);

    // Also ensure unquoted group message from super owner does NOT advance PC/group wizard!
    h.wizard.startWizard(grpA.groupJid, [superJid], superJid);
    const unquotedGrp = await replyService.handleIncomingReply(mockSocket, {
      key: { fromMe: false, remoteJid: grpA.groupJid, participant: superJid },
      message: { conversation: "halo guys" },
    } as WAMessage);
    assert.equal(unquotedGrp, false);

    assert.equal(await sendPcReply("kuota 40, minlv 3, durasi 12j"), true);
    assert.match(pcSent.at(-1) ?? "", /PREVIEW KODE REDEEM/i);

    assert.equal(await sendPcReply("NOBC"), true);
    assert.match(pcSent.at(-1) ?? "", /mode NOBC/i);
    const savedCodes = Array.from(h.codes.values());
    assert.equal(savedCodes.length, 1);
    assert.equal(savedCodes[0]?.maxClaims, 40);
    assert.equal((savedCodes[0]?.rewardItems as Record<string, number>).jampasir, 1);
  } finally {
    env.SUPER_OWNER_JIDS = prevSuper;
  }
});

void test(".koderedeem edit, rich .listkode, and .menu active event banner work together", async () => {
  const origEnvSuper = env.SUPER_OWNER_JIDS;
  env.SUPER_OWNER_JIDS = ["628111111111@s.whatsapp.net"];
  try {
    const grpA = buildTenantGroup({ id: "ga", groupJid: "ga@g.us", tenantCode: "GRPA" });
    const claimedUser = "628444@s.whatsapp.net";
    const freshUser = "628555@s.whatsapp.net";
    const h = createUxHarness([grpA]);

    const outcome = await h.service.createEventCode({
      code: "EVENT10",
      createdBy: "628111111111@s.whatsapp.net",
      scope: "ALL",
      rewards: { limit: 10, money: 1_000_000n, points: 200, xp: 0, crates: { uncommon: 1 }, items: {} },
      isMystery: false,
      minLevel: 3,
      maxClaims: 20,
      durationMs: 24 * 60 * 60 * 1000,
      autoBroadcast: false,
      useHidetag: true,
    });
    outcome.record.claimedByJids = [claimedUser];
    outcome.record.claimedCount = 1;

    // Edit quota & clear crate via .koderedeem edit
    const patch = parseEditGlobalRedeemArgs("EVENT10", ["kuota:50", "peti:-", "durasi:48j"]);
    const editCtx = buildCommandContext({
      isGroup: false,
      role: "SUPER_OWNER",
      commandName: "koderedeem",
      args: ["edit", "EVENT10", "kuota:50", "peti:-", "durasi:48j"],
    });
    assert.equal(patch.maxClaims, 50);
    await handleSuperRedeem(editCtx, { service: h.service, wizard: h.wizard });
    assert.match(editCtx.replies[0] ?? "", /KODE REDEEM DIPERBARUI/i);
    assert.equal(h.codes.get("EVENT10")?.maxClaims, 50);

    // Rich .listkode shows [SUDAH KLAIM] vs [SIAP KLAIM]
    const emptyExp = {
      redeemCode: async () => { throw new Error("unused"); },
      listRedeemCodes: async () => [],
    };
    const listClaimedCtx = buildCommandContext({
      chatJid: grpA.groupJid,
      tenantGroup: grpA,
      senderUserJid: claimedUser,
      senderAltJids: [claimedUser],
      commandName: "listkode",
    });
    await handleListKode(listClaimedCtx, { expansionService: emptyExp, globalService: h.service });
    assert.match(listClaimedCtx.replies[0] ?? "", /\[SUDAH KLAIM\]/);
    assert.match(listClaimedCtx.replies[0] ?? "", /Syarat: Lv\.3\+/);

    const listFreshCtx = buildCommandContext({
      chatJid: grpA.groupJid,
      tenantGroup: grpA,
      senderUserJid: freshUser,
      senderAltJids: [freshUser],
      commandName: "listkode",
    });
    await handleListKode(listFreshCtx, { expansionService: emptyExp, globalService: h.service });
    assert.match(listFreshCtx.replies[0] ?? "", /\[SIAP KLAIM\]/);

    // MenuService active event banner
    const menu = new MenuService({ findByGroupJid: async () => null } as never, h.service);
    const menuOutFresh = await menu.buildMenu(listFreshCtx);
    assert.match(menuOutFresh, /Event Aktif: \*\.redeem EVENT10\*/);

    const menuOutClaimed = await menu.buildMenu(listClaimedCtx);
    assert.match(menuOutClaimed, /Kode Event Aktif: 1 kode \(\.listkode\)/);
  } finally {
    env.SUPER_OWNER_JIDS = origEnvSuper;
  }
});
