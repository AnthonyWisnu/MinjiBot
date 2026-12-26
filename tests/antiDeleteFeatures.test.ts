process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
import assert from "node:assert/strict";
import test from "node:test";
import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";
import { TenantStatus } from "@prisma/client";
import type { proto, WAMessage, WASocket } from "@whiskeysockets/baileys";
import { AntiDeleteService } from "../src/services/moderation/antiDelete.service";
import { buildTenantGroup } from "./helpers/factories";

// ─────────────────────────────────────────────────────────────────────────────
// 2. AntiDelete Tests
// ─────────────────────────────────────────────────────────────────────────────
void test("AntiDelete: parseAntiDeleteToggle parses 'on' and 'off' correctly", () => {
  const service = new AntiDeleteService();
  assert.equal(service.parseAntiDeleteToggle("on"), true);
  assert.equal(service.parseAntiDeleteToggle("ON"), true);
  assert.equal(service.parseAntiDeleteToggle("off"), false);
  assert.equal(service.parseAntiDeleteToggle("OFF"), false);
  assert.throws(() => service.parseAntiDeleteToggle("invalid"), {
    message: "Status anti-delete harus *on* atau *off*. Contoh: *.antidelete on*",
  });
});

void test("AntiDelete: caches incoming message and restores it upon revoke", async () => {
  const sentMessages: { jid: string; content: any }[] = [];

  const mockSocket = {
    sendMessage: async (jid: string, content: any) => {
      sentMessages.push({ jid, content });
      return {};
    },
  } as unknown as WASocket;

  const mockTenantGroup: TenantGroup = buildTenantGroup({
    id: "tenant-1",
    groupJid: "120363001@g.us",
    tenantCode: "MNJ001",
    name: "Test Group",
    status: TenantStatus.ACTIVE,
    ownerJid: "628999@s.whatsapp.net",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    isBlocked: false,
    approvedAt: new Date(),
    activatedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const mockFeatureSetting: TenantFeatureSetting = {
    id: "feature-1",
    groupJid: "120363001@g.us",
    downloaderEnabled: true,
    hdEnabled: true,
    gameEnabled: true,
    welcomeEnabled: true,
    antiLinkEnabled: true,
    antiSpamEnabled: true,
    reminderEnabled: true,
    tagAllEnabled: true,
    antiDeleteEnabled: true,
    goodbyeEnabled: true,
    antiRaidEnabled: true,
    bmkgEnabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockGroupRepo = {
    findByGroupJid: async () => mockTenantGroup,
  };
  const mockFeatureRepo = {
    findByGroupJid: async () => mockFeatureSetting,
  };

  const service = new AntiDeleteService(mockGroupRepo as any, mockFeatureRepo as any);

  // 1. Cache incoming message
  const originalMsg: WAMessage = {
    key: {
      remoteJid: "120363001@g.us",
      id: "MSG_TO_BE_DELETED_123",
      participant: "62812345678@s.whatsapp.net",
      fromMe: false,
    },
    message: {
      conversation: "rahasia perusahaan jangan disebar",
    },
  };

  await service.cacheMessage(originalMsg);

  // 2. Simulate revoke event
  const revokeKey: proto.IMessageKey = {
    remoteJid: "120363001@g.us",
    id: "MSG_TO_BE_DELETED_123",
    participant: "62812345678@s.whatsapp.net",
    fromMe: false,
  };

  await service.handleMessageRevoke(mockSocket, revokeKey);

  assert.equal(sentMessages.length, 1);
  const sent = sentMessages[0];
  assert.ok(sent);
  assert.equal(sent.jid, "120363001@g.us");
  assert.ok(sent.content.text.includes("DETEKSI PESAN DITARIK"));
  assert.ok(sent.content.text.includes("62812345678"));
  assert.ok(sent.content.text.includes("rahasia perusahaan jangan disebar"));
  assert.deepEqual(sent.content.mentions, ["62812345678@s.whatsapp.net"]);
});

void test("AntiDelete: ignores revoke when antiDeleteEnabled is false", async () => {
  const sentMessages: any[] = [];
  const mockSocket = {
    sendMessage: async (_jid: string, content: any) => {
      sentMessages.push(content);
      return {};
    },
  } as unknown as WASocket;

  const mockTenantGroup: TenantGroup = buildTenantGroup({
    id: "tenant-1",
    groupJid: "120363001@g.us",
    tenantCode: "MNJ001",
    name: "Test Group",
    status: TenantStatus.ACTIVE,
    ownerJid: "628999@s.whatsapp.net",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    isBlocked: false,
    approvedAt: new Date(),
    activatedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const mockFeatureSetting: TenantFeatureSetting = {
    id: "feature-1",
    groupJid: "120363001@g.us",
    downloaderEnabled: true,
    hdEnabled: true,
    gameEnabled: true,
    welcomeEnabled: true,
    antiLinkEnabled: true,
    antiSpamEnabled: true,
    reminderEnabled: true,
    tagAllEnabled: true,
    antiDeleteEnabled: false,
    goodbyeEnabled: true,
    antiRaidEnabled: true,
    bmkgEnabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockGroupRepo = {
    findByGroupJid: async () => mockTenantGroup,
  };
  const mockFeatureRepo = {
    findByGroupJid: async () => mockFeatureSetting,
  };

  const service = new AntiDeleteService(mockGroupRepo as any, mockFeatureRepo as any);

  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "MSG_OFF",
      participant: "62812345678@s.whatsapp.net",
      fromMe: false,
    },
    message: { conversation: "test off" },
  });

  await service.handleMessageRevoke(mockSocket, {
    remoteJid: "120363001@g.us",
    id: "MSG_OFF",
  });

  assert.equal(sentMessages.length, 0);
});

void test("messageRevoke.subscriber: handles WAMessageStubType.REVOKE when message is null", async () => {
  const { handleMessagesUpdate } = await import("../src/bot/subscribers/messageRevoke.subscriber");
  const { antiDeleteService } = await import("../src/services/moderation/antiDelete.service");

  let revokedKey: any = null;
  const originalHandler = antiDeleteService.handleMessageRevoke.bind(antiDeleteService);
  antiDeleteService.handleMessageRevoke = async (_socket, key) => {
    revokedKey = key;
  };

  try {
    const mockSocket = {} as unknown as WASocket;
    // Baileys standard REVOKE event: message is null, stubType is 1
    await handleMessagesUpdate(mockSocket, [
      {
        key: {
          remoteJid: "120363001@g.us",
          id: "DELETED_MSG_ID",
          participant: "628111@s.whatsapp.net",
        },
        update: {
          message: null,
          messageStubType: 1, // WAMessageStubType.REVOKE
        },
      },
    ]);

    assert.ok(revokedKey !== null);
    assert.equal(revokedKey.id, "DELETED_MSG_ID");
  } finally {
    antiDeleteService.handleMessageRevoke = originalHandler;
  }
});

void test("AntiDeleteInterceptor: triggers handleMessageRevoke on REVOKE protocol message in upsert", async () => {
  const { AntiDeleteInterceptor } =
    await import("../src/bot/pipeline/interceptors/antiDelete.interceptor");
  const { antiDeleteService } = await import("../src/services/moderation/antiDelete.service");

  let revokedKey: any = null;
  const originalHandler = antiDeleteService.handleMessageRevoke.bind(antiDeleteService);
  antiDeleteService.handleMessageRevoke = async (_socket, key) => {
    revokedKey = key;
  };

  try {
    const interceptor = new AntiDeleteInterceptor();
    const context: any = {
      socket: {},
      message: {
        key: { remoteJid: "120363001@g.us", id: "REVOKE_MSG_ID" },
        message: {
          protocolMessage: {
            type: 0, // REVOKE
            key: {
              remoteJid: "120363001@g.us",
              id: "TARGET_MSG_ID",
            },
          },
        },
      },
    };

    await interceptor.intercept(context);
    assert.ok(revokedKey !== null);
    assert.equal(revokedKey.id, "TARGET_MSG_ID");
  } finally {
    antiDeleteService.handleMessageRevoke = originalHandler;
  }
});
