import assert from "node:assert/strict";
import test from "node:test";
import { TenantStatus, type GroupStickerCommand } from "@prisma/client";
import type { WAMessage } from "@whiskeysockets/baileys";
import { parseSyntheticCommandMessage } from "../src/bot/messageParser";
import { MenfessService, MENFESS_COOLDOWN_MS } from "../src/services/fun/menfess.service";
import { CustomStickerCommandService, extractStickerFileSha256, MAX_STICKER_COMMANDS_PER_GROUP } from "../src/services/group/customStickerCommand.service";
import { buildMockSocket, buildTenantGroup } from "./helpers/factories";

test("MenfessService - validates group membership, anti-link, cooldown, and hides sender", async () => {
  const activeGroup = buildTenantGroup({
    groupJid: "120363000003@g.us",
    tenantCode: "MINJI9",
    status: TenantStatus.ACTIVE,
    isBlocked: false,
  });
  const blockedGroup = buildTenantGroup({
    groupJid: "120363000004@g.us",
    tenantCode: "BLOKIR",
    status: TenantStatus.BLOCKED,
    isBlocked: true,
  });

  const svc = new MenfessService(
    {
      findByTenantCode: async (code) => {
        if (code === "MINJI9") return Promise.resolve(activeGroup);
        if (code === "BLOKIR") return Promise.resolve(blockedGroup);
        return Promise.resolve(null);
      },
    },
    {
      findByGroupAndUser: async () => Promise.resolve(null),
    },
  );

  const memberJid = "628300000001@s.whatsapp.net";
  const outsiderJid = "628399999999@s.whatsapp.net";
  const now = new Date(1_700_000_000_000);

  // Outsider blocked
  await assert.rejects(
    () =>
      svc.prepareGroupMenfess({
        senderCandidateJids: [outsiderJid],
        isSuperOwner: false,
        tenantCode: "MINJI9",
        rawMessage: "Halo semua!",
        resolveGroupParticipants: async () => Promise.resolve([memberJid]),
        now,
      }),
    /harus menjadi anggota aktif/,
  );

  // Links blocked
  await assert.rejects(
    () =>
      svc.prepareGroupMenfess({
        senderCandidateJids: [memberJid],
        isSuperOwner: false,
        tenantCode: "MINJI9",
        rawMessage: "Cek https://phishing.example.com guys",
        resolveGroupParticipants: async () => Promise.resolve([memberJid]),
        now,
      }),
    /dilarang mengandung tautan/i,
  );

  // Blocked tenant rejected
  await assert.rejects(
    () =>
      svc.prepareGroupMenfess({
        senderCandidateJids: [memberJid],
        isSuperOwner: false,
        tenantCode: "BLOKIR",
        rawMessage: "Tes menfess",
        resolveGroupParticipants: async () => Promise.resolve([memberJid]),
        now,
      }),
    /tidak aktif/i,
  );

  // Valid menfess succeeds with target mention and zero sender leak
  const plan = await svc.prepareGroupMenfess({
    senderCandidateJids: [memberJid],
    isSuperOwner: false,
    tenantCode: "minji9",
    rawMessage: "Semangat ujiannya ya!",
    targetPhoneDigits: "628555555555",
    resolveGroupParticipants: async () => Promise.resolve([memberJid]),
    now,
  });

  assert.equal(plan.tenantGroup.groupJid, activeGroup.groupJid);
  assert.deepEqual(plan.mentions, ["628555555555@s.whatsapp.net"]);
  assert.match(plan.formattedGroupCard, /Semangat ujiannya ya!/);
  assert.equal(plan.formattedGroupCard.includes("628300000001"), false);

  // Cooldown 5 minutes enforced
  svc.recordSent(memberJid, now.getTime());
  await assert.rejects(
    () =>
      svc.prepareGroupMenfess({
        senderCandidateJids: [memberJid],
        isSuperOwner: false,
        tenantCode: "MINJI9",
        rawMessage: "Kirim lagi ah",
        resolveGroupParticipants: async () => Promise.resolve([memberJid]),
        now: new Date(now.getTime() + MENFESS_COOLDOWN_MS - 10_000),
      }),
    /Tunggu/,
  );
});

test("CustomStickerCommandService + extractStickerFileSha256 + parseSyntheticCommandMessage", async () => {
  const rows = new Map<string, GroupStickerCommand>();
  const keyOf = (g: string, h: string) => `${g}::${h}`;
  let listCalls = 0;

  const svc = new CustomStickerCommandService({
    findByGroupAndHash: async (g, h) => Promise.resolve(rows.get(keyOf(g, h)) ?? null),
    listByGroup: async (g) => {
      listCalls += 1;
      return Promise.resolve([...rows.values()].filter((r) => r.groupJid === g));
    },
    countByGroup: async (g) =>
      Promise.resolve([...rows.values()].filter((r) => r.groupJid === g).length),
    upsert: async (groupJid, stickerHash, commandText, createdBy) => {
      const row: GroupStickerCommand = {
        id: `row-${String(rows.size + 1)}`,
        groupJid,
        stickerHash,
        commandText,
        createdBy,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      rows.set(keyOf(groupJid, stickerHash), row);
      return Promise.resolve(row);
    },
    deleteByGroupAndHash: async (g, h) => Promise.resolve(rows.delete(keyOf(g, h))),
  });

  const groupJid = "120363000005@g.us";
  const rawHashBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const extracted = extractStickerFileSha256({
    stickerMessage: { fileSha256: rawHashBytes },
  });
  assert.equal(extracted, Buffer.from(rawHashBytes).toString("base64"));
  assert.ok(extracted !== null);

  // Forbidden commands rejected
  await assert.rejects(
    () =>
      svc.setCommand({
        groupJid,
        stickerHash: extracted,
        rawCommandText: ".setcmd .menu",
        createdBy: "628111@s.whatsapp.net",
        isCommandRegistered: () => true,
      }),
    /tidak diizinkan/i,
  );

  // Unregistered commands rejected
  await assert.rejects(
    () =>
      svc.setCommand({
        groupJid,
        stickerHash: extracted,
        rawCommandText: ".tidakada",
        createdBy: "628111@s.whatsapp.net",
        isCommandRegistered: () => false,
      }),
    /tidak terdaftar/i,
  );

  // Valid command saved (auto-prefixed) and cached on lookup
  const saved = await svc.setCommand({
    groupJid,
    stickerHash: extracted,
    rawCommandText: "menu game",
    createdBy: "628111@s.whatsapp.net",
    isCommandRegistered: (c) => c === "menu",
  });
  assert.equal(saved.commandText, ".menu game");

  const resolved1 = await svc.resolveMappedCommand(groupJid, extracted, 1_000);
  const resolved2 = await svc.resolveMappedCommand(groupJid, extracted, 2_000);
  assert.equal(resolved1, ".menu game");
  assert.equal(resolved2, ".menu game");
  assert.equal(listCalls, 1, "Lookup kedua harus memakai cache grup");

  // Delete invalidates cache
  assert.equal(await svc.deleteCommand(groupJid, extracted), true);
  assert.equal(await svc.resolveMappedCommand(groupJid, extracted, 3_000), null);
  assert.equal(listCalls, 2);

  // Cap of MAX_STICKER_COMMANDS_PER_GROUP enforced
  for (let i = 0; i < MAX_STICKER_COMMANDS_PER_GROUP; i += 1) {
    await svc.setCommand({
      groupJid,
      stickerHash: `hash-${String(i)}`,
      rawCommandText: ".daily",
      createdBy: "628111@s.whatsapp.net",
      isCommandRegistered: () => true,
    });
  }
  await assert.rejects(
    () =>
      svc.setCommand({
        groupJid,
        stickerHash: "hash-overflow",
        rawCommandText: ".daily",
        createdBy: "628111@s.whatsapp.net",
        isCommandRegistered: () => true,
      }),
    /Batas maksimal/i,
  );

  // Synthetic message parser produces full CommandContext
  const { socket } = buildMockSocket();
  const stickerMsg = {
    key: {
      remoteJid: groupJid,
      participant: "628222222222@s.whatsapp.net",
      id: "stkr-1",
      fromMe: false,
    },
    message: {
      stickerMessage: { fileSha256: rawHashBytes },
    },
  } as unknown as WAMessage;

  const synthetic = parseSyntheticCommandMessage(socket, stickerMsg, ".menu game");
  assert.ok(synthetic !== null);
  assert.equal(synthetic.commandName, "menu");
  assert.deepEqual(synthetic.args, ["game"]);
  assert.equal(synthetic.argsText, "game");
  assert.equal(synthetic.isGroup, true);

  const fromMeMsg = {
    ...stickerMsg,
    key: { ...stickerMsg.key, fromMe: true },
  } as unknown as WAMessage;
  assert.equal(parseSyntheticCommandMessage(socket, fromMeMsg, ".menu"), null);
});
