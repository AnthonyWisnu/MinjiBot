import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import { handleWaifuku } from "../src/commands/fun/npcRomance/harem.command";
import { WaifuCardService, waifuCardService } from "../src/services/media/waifuCard.service";
import type { NpcPartnerEntry } from "../src/services/rpg/rpgState";
import { buildCommandContext } from "./helpers/factories";

function makeSamplePng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width: 120, height: 160, channels: 4, background: { r, g, b, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

void test("WaifuCardService renders crisp 960x720 collector showcase PNG for 1 and 4 partners with portrait fetch & fallback", async () => {
  const samplePortrait = await makeSamplePng(244, 63, 94);
  const ownerAvatar = await makeSamplePng(56, 189, 248);

  let fetchedUrls: string[] = [];
  const svc = new WaifuCardService(async (url) => {
    fetchedUrls.push(url);
    if (url.includes("fail")) return null;
    return samplePortrait;
  });

  const singlePartner: NpcPartnerEntry[] = [
    {
      characterKey: "anilist:176754",
      name: "Frieren",
      sourceTitle: "Sousou no Frieren",
      kind: "anime",
      gender: "female",
      relation: "istri",
      affectionLevel: 5,
      affectionExp: 40,
      startedAt: 1_790_000_000_000,
      marriedAt: 1_790_100_000_000,
      lastDateAt: 1_790_200_000_000,
      imageUrl: "https://example.com/frieren.png",
    },
  ];

  const oneCard = await svc.renderCard({
    ownerName: "Anthony Sultan",
    ownerLevel: 185,
    maxSlots: 2,
    primaryKey: "anilist:176754",
    partners: singlePartner,
    ownerAvatarBuffer: ownerAvatar,
    nowMs: 1_790_500_000_000,
  });
  const meta1 = await sharp(oneCard).metadata();
  assert.equal(meta1.format, "png");
  assert.equal(meta1.width, 960);
  assert.equal(meta1.height, 720);
  assert.deepEqual(fetchedUrls, ["https://example.com/frieren.png"]);

  // Full 4 partners across anime + game + fallback
  fetchedUrls = [];
  const fourPartners: NpcPartnerEntry[] = [
    ...singlePartner,
    {
      characterKey: "game:raiden",
      name: "Raiden Shogun",
      sourceTitle: "Genshin Impact",
      kind: "game",
      gender: "female",
      relation: "istri",
      affectionLevel: 10,
      affectionExp: 100,
      startedAt: 1_790_000_000_000,
      marriedAt: 1_790_200_000_000,
      lastDateAt: 1_790_300_000_000,
      imageUrl: null,
    },
    {
      characterKey: "anilist:2",
      name: "Gojo Satoru",
      sourceTitle: "Jujutsu Kaisen",
      kind: "anime",
      gender: "male",
      relation: "suami",
      affectionLevel: 3,
      affectionExp: 80,
      startedAt: 1_790_000_000_000,
      marriedAt: 1_790_250_000_000,
      lastDateAt: 0,
      imageUrl: "https://example.com/fail-image.png",
    },
    {
      characterKey: "game:kafka",
      name: "Kafka",
      sourceTitle: "Honkai: Star Rail",
      kind: "game",
      gender: "female",
      relation: "pacar",
      affectionLevel: 3,
      affectionExp: 0,
      startedAt: 1_790_100_000_000,
      marriedAt: 0,
      lastDateAt: 0,
      imageUrl: null,
    },
  ];

  const fourCard = await svc.renderCard({
    ownerName: "Collector Harem",
    ownerLevel: 250,
    maxSlots: 4,
    primaryKey: "game:raiden",
    partners: fourPartners,
    ownerAvatarBuffer: null,
    nowMs: 1_790_500_000_000,
  });
  const meta4 = await sharp(fourCard).metadata();
  assert.equal(meta4.format, "png");
  assert.equal(meta4.width, 960);
  assert.equal(meta4.height, 720);
});

void test(".waifuku command sends image card with caption and falls back to text if card render fails", async () => {
  const sent: { jid: string; content: Record<string, unknown> }[] = [];
  const samplePartner: NpcPartnerEntry = {
    characterKey: "anilist:176754",
    name: "Frieren",
    sourceTitle: "Sousou no Frieren",
    kind: "anime",
    gender: "female",
    relation: "pacar",
    affectionLevel: 2,
    affectionExp: 50,
    startedAt: Date.now() - 3_600_000,
    marriedAt: 0,
    lastDateAt: 0,
    imageUrl: null,
  };

  const mockOverview = {
    userJid: "628111@s.whatsapp.net",
    ownerLevel: 55,
    maxSlots: 2,
    primary: samplePartner,
    partners: [samplePartner],
    nextSlotCost: 7_500_000n,
    lockedByMemberJid: null,
  };

  const ctx = buildCommandContext({
    commandName: "waifuku",
    senderJid: "628111@s.whatsapp.net",
    senderUserJid: "628111@s.whatsapp.net",
    socket: {
      sendMessage: async (jid: string, content: Record<string, unknown>) => {
        sent.push({ jid, content });
        return {};
      },
    } as never,
  });

  await handleWaifuku(ctx, {
    romanceService: {
      getOverview: async () => Promise.resolve(mockOverview),
      setPrimaryPartner: async () => Promise.resolve(samplePartner),
      buyExtraSlot: async () => Promise.reject(new Error("unused")),
    },
    cardService: waifuCardService,
    avatars: {
      fetchUserAvatar: async () => Promise.resolve(null),
    },
  });

  assert.equal(sent.length, 1);
  assert.ok(Buffer.isBuffer(sent[0]?.content.image));
  assert.match(String(sent[0]?.content.caption ?? ""), /DAFTAR PASANGAN NPC/i);
  assert.match(String(sent[0]?.content.caption ?? ""), /Frieren/i);

  // Fallback path if card rendering throws unexpectedly
  const ctxFallback = buildCommandContext({
    commandName: "waifuku",
    senderJid: "628111@s.whatsapp.net",
    senderUserJid: "628111@s.whatsapp.net",
  });
  await handleWaifuku(ctxFallback, {
    romanceService: {
      getOverview: async () => Promise.resolve(mockOverview),
      setPrimaryPartner: async () => Promise.resolve(samplePartner),
      buyExtraSlot: async () => Promise.reject(new Error("unused")),
    },
    cardService: {
      renderCard: async () => Promise.reject(new Error("sharp busy")),
    },
    avatars: {
      fetchUserAvatar: async () => Promise.resolve(null),
    },
  });
  assert.match(ctxFallback.replies[0] ?? "", /DAFTAR PASANGAN NPC/i);
});
