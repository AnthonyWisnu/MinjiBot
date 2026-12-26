process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
import assert from "node:assert/strict";
import test from "node:test";
import type { WASocket } from "@whiskeysockets/baileys";
import { TagAllService } from "../src/services/tagall/tagAll.service";
import type { CommandContext } from "../src/types/command";

// ─────────────────────────────────────────────────────────────────────────────
// 1. HideTag Tests
// ─────────────────────────────────────────────────────────────────────────────
void test("HideTag: rejects execution when not called in a group", async () => {
  const service = new TagAllService();
  const context = {
    isGroup: false,
    chatJid: "628123456@s.whatsapp.net",
    role: "TENANT_OWNER",
  } as unknown as CommandContext;

  await assert.rejects(
    async () => {
      await service.sendHideTag(context, "Pengumuman penting");
    },
    {
      message: "Perintah ini hanya bisa digunakan di dalam grup.",
    },
  );
});

void test("HideTag: rejects execution when caller is regular member", async () => {
  const service = new TagAllService();
  const context = {
    isGroup: true,
    chatJid: "120363001@g.us",
    role: "MEMBER",
  } as unknown as CommandContext;

  await assert.rejects(
    async () => {
      await service.sendHideTag(context, "Pengumuman penting");
    },
    {
      message: "Perintah ini hanya bisa digunakan oleh Admin Grup atau Pemilik Grup.",
    },
  );
});

void test("HideTag: rejects execution with empty message", async () => {
  const service = new TagAllService();
  const context = {
    isGroup: true,
    chatJid: "120363001@g.us",
    role: "TENANT_OWNER",
  } as unknown as CommandContext;

  await assert.rejects(
    async () => {
      await service.sendHideTag(context, "    ");
    },
    {
      message: "Tulis pesan pengumuman terlebih dahulu.\nContoh: *.hidetag Info penting untuk semua*",
    },
  );
});

void test("HideTag: sends announcement message with invisible mentions of all participants", async () => {
  let sentMessagePayload: any = null;

  const mockSocket = {
    groupMetadata: async () => ({
      id: "120363001@g.us",
      subject: "Test Group",
      participants: [
        { id: "628111@s.whatsapp.net" },
        { id: "628222@s.whatsapp.net" },
        { id: "628333@s.whatsapp.net" },
      ],
    }),
    sendMessage: async (_jid: string, payload: any) => {
      sentMessagePayload = payload;
      return {};
    },
  } as unknown as WASocket;

  const mockSettingRepo = {
    ensureForGroup: async () => ({
      tagAllCooldownSec: 0,
    }),
  };

  const service = new TagAllService(mockSettingRepo as any);
  const context = {
    isGroup: true,
    chatJid: "120363001@g.us",
    role: "TENANT_OWNER",
    socket: mockSocket,
    message: {},
  } as unknown as CommandContext;

  const result = await service.sendHideTag(context, "Rapat jam 8 malam!");

  assert.equal(result.mentionedCount, 3);
  assert.ok(sentMessagePayload !== null);
  assert.ok(sentMessagePayload.text.includes("*[ PENGUMUMAN ]*"));
  assert.ok(sentMessagePayload.text.includes("Rapat jam 8 malam!"));
  assert.deepEqual(sentMessagePayload.mentions, [
    "628111@s.whatsapp.net",
    "628222@s.whatsapp.net",
    "628333@s.whatsapp.net",
  ]);
});
