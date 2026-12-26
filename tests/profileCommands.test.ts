import { test } from "node:test";
import assert from "node:assert/strict";
import { makeProfile } from "./helpers/profileView.fixture";

void test("profileCommands: shows tagged member profile when mentionedJids provided", async () => {
  const { createProfileCommands } = await import("../src/commands/member/profile.command");
  const profile = makeProfile({ userJid: "628222@s.whatsapp.net" });
  const mockService = {
    getOwnProfile: (...args: unknown[]) => {
      void args;
      return Promise.resolve({
        profile,
        rank: "Bronze",
        createdAtWib: "2026-09-03",
      });
    },
    getTargetProfile: (...args: unknown[]) => {
      void args;
      return Promise.resolve({
        profile,
        rank: "Bronze",
        createdAtWib: "2026-09-03",
      });
    },
  };
  const profileCmd = createProfileCommands(mockService).find((c) => c.name === "profile");
  assert.ok(profileCmd);

  let repliedText = "";
  const mockContext = {
    isGroup: true,
    tenantGroup: { groupJid: "120@g.us" },
    chatJid: "120@g.us",
    senderUserJid: "628111@s.whatsapp.net",
    mentionedJids: ["628222@s.whatsapp.net"],
    args: ["@628222"],
    reply: (text: string) => {
      repliedText = text;
      return Promise.resolve();
    },
  };

  await profileCmd.execute(mockContext as never);
  assert.ok(repliedText.includes("PROFIL ANGGOTA"));
  assert.ok(repliedText.includes("@628222"));
});

void test("profileCommands: shows quoted member profile when quoted message provided", async () => {
  const { createProfileCommands } = await import("../src/commands/member/profile.command");
  const profile = makeProfile({ userJid: "628333@s.whatsapp.net" });
  const mockService = {
    getOwnProfile: (...args: unknown[]) => {
      void args;
      return Promise.resolve({
        profile,
        rank: "Silver",
        createdAtWib: "2026-09-03",
      });
    },
    getTargetProfile: (...args: unknown[]) => {
      void args;
      return Promise.resolve({
        profile,
        rank: "Silver",
        createdAtWib: "2026-09-03",
      });
    },
  };
  const profileCmd = createProfileCommands(mockService).find((c) => c.name === "profile");
  assert.ok(profileCmd);

  let repliedText = "";
  const mockContext = {
    isGroup: true,
    tenantGroup: { groupJid: "120@g.us" },
    chatJid: "120@g.us",
    senderUserJid: "628111@s.whatsapp.net",
    mentionedJids: [],
    quoted: { participantJid: "628333@s.whatsapp.net" },
    args: [],
    reply: (text: string) => {
      repliedText = text;
      return Promise.resolve();
    },
  };

  await profileCmd.execute(mockContext as never);
  assert.ok(repliedText.includes("PROFIL ANGGOTA"));
  assert.ok(repliedText.includes("@628333"));
});

void test("profileCommands: sends target profile photo directly or falls back to Minji photo when hidden", async () => {
  const { createProfileCommands } = await import("../src/commands/member/profile.command");
  const { avatarService } = await import("../src/services/media/avatar.service");
  const profile = makeProfile({ userJid: "628444@s.whatsapp.net" });
  const mockService = {
    getOwnProfile: async () => ({
      profile,
      rank: "Master",
      createdAtWib: "2026-09-03",
    }),
    getTargetProfile: async () => ({
      profile,
      rank: "Master",
      createdAtWib: "2026-09-03",
    }),
  };
  const profileCmd = createProfileCommands(mockService).find((c) => c.name === "profile");
  assert.ok(profileCmd);

  const originalFetch = avatarService.fetchUserAvatar.bind(avatarService);
  const targetAvatarBuffer = Buffer.from("USER_AVATAR_BYTES");
  const minjiFallbackBuffer = avatarService.getFallbackAvatar();

  const sentImages: Array<{ image: Buffer; caption: string; mentions?: string[] }> = [];
  const fetchedCalls: Array<{ userJid: string; altJids: string[] }> = [];

  avatarService.fetchUserAvatar = async (_socket, userJid, altJids = []) => {
    fetchedCalls.push({ userJid, altJids });
    if (userJid === "628444@s.whatsapp.net") {
      return targetAvatarBuffer;
    }
    return null;
  };

  try {
    const mockSocket = {
      sendMessage: async (
        _jid: string,
        content: { image: Buffer; caption: string; mentions?: string[] },
      ) => {
        sentImages.push(content);
      },
    };

    // 1. Visual card (800x450 PNG) rendered by default even on theme "midnight"
    await profileCmd.execute({
      isGroup: true,
      tenantGroup: { groupJid: "120@g.us" },
      chatJid: "120@g.us",
      senderUserJid: "628111@s.whatsapp.net",
      senderAltJids: [],
      mentionedJids: ["628444@s.whatsapp.net"],
      args: ["@628444"],
      socket: mockSocket,
      reply: async () => {},
    } as never);

    assert.equal(sentImages.length, 1);
    assert.notEqual(sentImages[0]?.image, targetAvatarBuffer);
    assert.ok((sentImages[0]?.image.length ?? 0) > 1000);
    assert.ok(sentImages[0]?.caption.includes("@628444"));
    assert.equal(fetchedCalls[0]?.userJid, "628444@s.whatsapp.net");

    // 2. Explicit text flag falls back to Minji fallback photo when hidden
    await profileCmd.execute({
      isGroup: true,
      tenantGroup: { groupJid: "120@g.us" },
      chatJid: "120@g.us",
      senderUserJid: "628555@s.whatsapp.net",
      senderAltJids: ["99999@lid"],
      mentionedJids: [],
      args: ["text"],
      socket: mockSocket,
      reply: async () => {},
    } as never);

    assert.equal(sentImages.length, 2);
    assert.equal(sentImages[1]?.image, minjiFallbackBuffer);
    assert.ok(sentImages[1]?.caption.includes("@628555"));
    assert.equal(fetchedCalls[1]?.userJid, "628555@s.whatsapp.net");
    assert.ok(fetchedCalls[1]?.altJids.includes("99999@lid"));
  } finally {
    avatarService.fetchUserAvatar = originalFetch;
  }
});
