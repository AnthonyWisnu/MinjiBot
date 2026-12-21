process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
import assert from "node:assert/strict";
import test from "node:test";
import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";
import { TenantStatus } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";
import { AntiDeleteService } from "../src/services/moderation/antiDelete.service";
import { buildTenantGroup } from "./helpers/factories";

void test("AntiDelete: ignores revoke when sender is Super Owner or Tenant Owner", async () => {
  const sentMessages: any[] = [];
  const mockSocket = {
    user: { id: "628000@s.whatsapp.net" },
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
    ownerJid: "628999@s.whatsapp.net", // Tenant Owner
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

  const mockGroupRepo = { findByGroupJid: async () => mockTenantGroup };
  const mockFeatureRepo = { findByGroupJid: async () => mockFeatureSetting };
  const service = new AntiDeleteService(mockGroupRepo as any, mockFeatureRepo as any);

  // 1. Tenant Owner deletes a message -> MUST BE IGNORED
  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "OWNER_MSG",
      participant: "628999@s.whatsapp.net", // Matches tenant owner
      fromMe: false,
    },
    message: { conversation: "pesan rahasia owner" },
  });

  await service.handleMessageRevoke(mockSocket, {
    remoteJid: "120363001@g.us",
    id: "OWNER_MSG",
  });

  assert.equal(sentMessages.length, 0, "Tenant owner deleted message must not be reposted");

  // 2. Super Owner deletes a message -> MUST BE IGNORED
  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "SUPER_OWNER_MSG",
      participant: "628000000101@s.whatsapp.net", // Matches super owner
      fromMe: false,
    },
    message: { conversation: "pesan rahasia super owner" },
  });

  await service.handleMessageRevoke(mockSocket, {
    remoteJid: "120363001@g.us",
    id: "SUPER_OWNER_MSG",
  });

  assert.equal(sentMessages.length, 0, "Super owner deleted message must not be reposted");

  // 3. Super Owner sends message with LID participant and participantPn -> MUST BE IGNORED
  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "SUPER_OWNER_LID_MSG",
      participant: "205703230791875@lid", // LID format
      participantPn: "628000000101@s.whatsapp.net", // Matches super owner
      fromMe: false,
    } as any,
    message: { conversation: "Tess dari web" },
  });

  await service.handleMessageRevoke(mockSocket, {
    remoteJid: "120363001@g.us",
    id: "SUPER_OWNER_LID_MSG",
    participant: "205703230791875@lid",
  });

  assert.equal(sentMessages.length, 0, "Super owner message with LID must not be reposted");

  // 4. Super Owner sends message with LID only, resolved via groupMetadata -> MUST BE IGNORED
  const mockSocketWithMetadata = {
    user: { id: "628000@s.whatsapp.net" },
    sendMessage: async (_jid: string, content: any) => {
      sentMessages.push(content);
      return {};
    },
    groupMetadata: async () => ({
      id: "120363001@g.us",
      participants: [
        {
          id: "628000000101@s.whatsapp.net",
          lid: "999888777@lid",
        },
      ],
    }),
  } as unknown as WASocket;

  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "SUPER_OWNER_METADATA_LID",
      participant: "999888777@lid",
      fromMe: false,
    } as any,
    message: { conversation: "pesan via metadata lid" },
  });

  await service.handleMessageRevoke(mockSocketWithMetadata, {
    remoteJid: "120363001@g.us",
    id: "SUPER_OWNER_METADATA_LID",
    participant: "999888777@lid",
  });

  assert.equal(
    sentMessages.length,
    0,
    "Super owner message resolved via groupMetadata must not be reposted",
  );

  // 5. Normal member deletes message -> MUST BE REPOSTED
  await service.cacheMessage({
    key: {
      remoteJid: "120363001@g.us",
      id: "MEMBER_MSG",
      participant: "628111222333@s.whatsapp.net",
      fromMe: false,
    },
    message: { conversation: "pesan dari member biasa" },
  });

  await service.handleMessageRevoke(mockSocket, {
    remoteJid: "120363001@g.us",
    id: "MEMBER_MSG",
    participant: "628111222333@s.whatsapp.net",
  });

  assert.equal(sentMessages.length, 1, "Regular member deleted message must be reposted");
  assert.ok(sentMessages[0].text.includes("pesan dari member biasa"));
  assert.ok(sentMessages[0].text.includes("@628111222333"));
});
