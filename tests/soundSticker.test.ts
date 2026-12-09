import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { getAudioDuration, proto, type WASocket } from "@whiskeysockets/baileys";
import ffmpegStatic from "ffmpeg-static";
import webp from "node-webpmux";
import sharp from "sharp";

import {
  getDecodedAudioSticker,
  installAudioStickerCodecHooks,
  markAudioStickerEnvelope,
  patchAudioStickerBeforeSending,
  attachSoundStickerAudio,
} from "../src/bot/proto/audioStickerCodec";
import { commandRouter } from "../src/commands";
import { handleSoundSticker, handleSticker } from "../src/commands/media/sticker.command";
import {
  findAttachedAudioForSticker,
  resolveStickerTargetWithCache,
  resolveVisualAndQuotedAudioTargets,
} from "../src/commands/media/sticker/soundStickerMedia.helper";
import { env } from "../src/config/env";
import { SoundStickerSenderService } from "../src/services/media/soundStickerSender.service";
import {
  clearPendingUserSoundClip,
  clearSoundStickerStoresForTests,
  peekPendingUserSoundClip,
  rememberIncomingAudioSticker,
  setPendingUserSoundClip,
} from "../src/services/media/sticker/soundStickerStore";
import {
  DEFAULT_STICKER_AUTHOR,
  DEFAULT_STICKER_PACK,
  stickerService,
} from "../src/services/media/sticker.service";
import { extractSoundStickerPayloads } from "../src/utils/mediaTarget";
import { runExternalProcess } from "../src/utils/processRunner";
import { createTempDir, removeTempDir } from "../src/utils/tempFile";
import { buildCommandContext } from "./helpers/factories";

async function generateSyntheticMp4(withAudio: boolean, durationSeconds = 1.4): Promise<Buffer> {
  const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
  const tempDir = await createTempDir("sound-sticker-test");
  const outPath = path.join(tempDir, withAudio ? "with-audio.mp4" : "silent.mp4");
  const durStr = String(durationSeconds);

  try {
    const args = withAudio
      ? [
          "-y",
          "-f",
          "lavfi",
          "-i",
          `testsrc=s=320x320:d=${durStr}:r=12`,
          "-f",
          "lavfi",
          "-i",
          `sine=frequency=440:duration=${durStr}`,
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-shortest",
          outPath,
        ]
      : [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc=s=320x320:d=1.2:r=12",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          outPath,
        ];

    await runExternalProcess(ffmpegPath, args, { timeoutMs: 30_000 });
    return await readFile(outPath);
  } finally {
    await removeTempDir(tempDir);
  }
}

void test("StickerService.createVideoStickerWithSound: video dengan audio mengekstrak WebP berbranding + OGG Opus", async () => {
  const mp4Buffer = await generateSyntheticMp4(true);
  const result = await stickerService.createVideoStickerWithSound(mp4Buffer);

  assert.equal(result.hasAudio, true);
  assert.equal(result.webpBuffer.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(result.webpBuffer.subarray(8, 12).toString("ascii"), "WEBP");
  assert.ok(result.audioBuffer.byteLength > 100);
  assert.equal(result.audioBuffer.subarray(0, 4).toString("ascii"), "OggS");

  const img = new webp.Image();
  await img.load(result.webpBuffer);
  assert.ok(img.exif, "Sticker WebP wajib memiliki EXIF pack MinjiBot");
  const exifText = img.exif.toString("utf8");
  assert.ok(exifText.includes(DEFAULT_STICKER_PACK));
  assert.ok(exifText.includes(DEFAULT_STICKER_AUTHOR));
});

void test("StickerService.createVideoStickerWithSound: video bisu fallback mulus ke hasAudio: false", async () => {
  const silentMp4 = await generateSyntheticMp4(false);
  const result = await stickerService.createVideoStickerWithSound(silentMp4);

  assert.equal(result.hasAudio, false);
  assert.equal(result.webpBuffer.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(result.webpBuffer.subarray(8, 12).toString("ascii"), "WEBP");
});

void test("StickerService.createSticker: mode gambar tetap menghasilkan stiker statis tanpa regresi", async () => {
  const pngBuffer = await sharp({
    create: {
      width: 240,
      height: 240,
      channels: 4,
      background: { r: 255, g: 128, b: 0, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  const staticWebp = await stickerService.createSticker(pngBuffer, "image");
  const meta = await sharp(staticWebp).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);
});

void test("SoundStickerSenderService: mengunggah dua stream terenkripsi, merelay tag 134+26, dan selalu membersihkan file sementara", async () => {
  installAudioStickerCodecHooks();

  const removedFiles: string[] = [];
  const uploadedMediaTypes: string[] = [];
  let relayedMessage: proto.IMessage | null = null;
  let relayedChatJid = "";

  const sender = new SoundStickerSenderService({
    encryptStream: (media, mediaType) => {
      const len = Buffer.isBuffer(media) ? media.byteLength : 100;
      const suffix = mediaType === "sticker" ? "stk" : "aud";
      return Promise.resolve({
        mediaKey: Buffer.alloc(32, 7),
        originalFilePath: `C:/temp/orig-${suffix}`,
        encFilePath: `C:/temp/enc-${suffix}`,
        mac: Buffer.alloc(10, 8),
        fileEncSha256: Buffer.alloc(32, 9),
        fileSha256: Buffer.alloc(32, 10),
        fileLength: len,
      });
    },
    getDuration: () => Promise.resolve(2.4),
    getWaveform: () => Promise.resolve(new Uint8Array([12, 55, 88, 22])),
    generateMessageId: () => "3EB0SOUNDSTICKERTEST",
    buildMessageFromContent: (jid, message, options) => ({
      key: {
        remoteJid: jid,
        fromMe: true,
        id: options.messageId ?? "3EB0SOUNDSTICKERTEST",
      },
      message: proto.Message.create(message),
    }),
    removeTempFile: (filePath) => {
      removedFiles.push(filePath);
      return Promise.resolve();
    },
  });

  const mockSocket = {
    user: { id: "628111111111@s.whatsapp.net" },
    waUploadToServer: (_encPath: string, opts: { mediaType: string }) => {
      uploadedMediaTypes.push(opts.mediaType);
      return Promise.resolve({
        mediaUrl: `https://mmg.whatsapp.net/mock/${opts.mediaType}`,
        directPath: `/v/mock/${opts.mediaType}`,
      });
    },
    relayMessage: (jid: string, message: proto.IMessage) => {
      relayedChatJid = jid;
      relayedMessage = message;
      return Promise.resolve("3EB0SOUNDSTICKERTEST");
    },
  } as unknown as WASocket;

  const returnedId = await sender.sendSoundSticker({
    socket: mockSocket,
    chatJid: "120363000000000000@g.us",
    webpBuffer: Buffer.from("RIFF0000WEBPMOCK"),
    audioBuffer: Buffer.from("OggS0000MOCK"),
    fallbackDurationSeconds: 6,
  });

  assert.equal(returnedId, "3EB0SOUNDSTICKERTEST");
  assert.equal(relayedChatJid, "120363000000000000@g.us");
  assert.deepEqual(uploadedMediaTypes.sort(), ["audio", "sticker"]);
  assert.equal(removedFiles.length, 4, "Semua file sementara (.enc dan orig) harus dibersihkan");

  assert.ok(relayedMessage);
  const patched = patchAudioStickerBeforeSending(relayedMessage);
  const encoded = proto.Message.encode(patched).finish();
  const decoded = proto.Message.decode(encoded);

  const info = getDecodedAudioSticker(decoded);
  assert.ok(info?.rawFutureProofFound);
  assert.ok(info.stickerMessage);
  assert.ok(info.audioMessage);
  assert.equal(info.stickerMessage.isAnimated, true);
  assert.equal(info.stickerMessage.mimetype, "image/webp");
  assert.equal(info.audioMessage.mimetype, "audio/ogg; codecs=opus");
  assert.equal(info.audioMessage.seconds, 2);
  assert.equal(info.audioMessage.ptt, false);
});

void test("SoundStickerSenderService: tetap membersihkan file sementara jika upload gagal", async () => {
  const removedFiles: string[] = [];

  const sender = new SoundStickerSenderService({
    encryptStream: (_media, mediaType) =>
      Promise.resolve({
        mediaKey: Buffer.alloc(32, 1),
        originalFilePath: undefined,
        encFilePath: `C:/temp/fail-${mediaType}.enc`,
        mac: Buffer.alloc(10, 2),
        fileEncSha256: Buffer.alloc(32, 3),
        fileSha256: Buffer.alloc(32, 4),
        fileLength: 100,
      }),
    getDuration: () => Promise.resolve(1),
    getWaveform: () => Promise.resolve(undefined),
    generateMessageId: () => "3EB0FAIL",
    buildMessageFromContent: (jid, message, options) => ({
      key: { remoteJid: jid, fromMe: true, id: options.messageId ?? "3EB0FAIL" },
      message: proto.Message.create(message),
    }),
    removeTempFile: (filePath) => {
      removedFiles.push(filePath);
      return Promise.resolve();
    },
  });

  const mockSocket = {
    user: { id: "628111111111@s.whatsapp.net" },
    waUploadToServer: () => Promise.reject(new Error("Simulated WA upload failure")),
    relayMessage: () => Promise.resolve("never"),
  } as unknown as WASocket;

  await assert.rejects(
    () =>
      sender.sendSoundSticker({
        socket: mockSocket,
        chatJid: "120363000000000000@g.us",
        webpBuffer: Buffer.from("webp"),
        audioBuffer: Buffer.from("ogg"),
        fallbackDurationSeconds: 1,
      }),
    /Simulated WA upload failure/,
  );

  assert.equal(removedFiles.length, 2, "Temp .enc files must still be unlinked on upload failure");
});

void test("commandRouter: .s dan .sa terdaftar terpisah di router", () => {
  assert.equal(commandRouter.has("s"), true);
  assert.equal(commandRouter.has("sticker"), true);
  assert.equal(commandRouter.has("sa"), true);
  assert.equal(commandRouter.has("stickeraudio"), true);
  assert.equal(commandRouter.has("stickersound"), true);
});

void test("handleSoundSticker: menolak media non-video dan mengarahkan ke .s", async () => {
  const ctxNoMedia = buildCommandContext({ commandName: "sa", isGroup: true });
  await handleSoundSticker(ctxNoMedia);
  assert.equal(ctxNoMedia.replies.length, 1);
  assert.match(ctxNoMedia.replies[0] ?? "", /\.sa/);

  const ctxImage = buildCommandContext({
    commandName: "sa",
    isGroup: true,
    message: {
      key: { remoteJid: "120363000000000000@g.us", id: "img-msg", fromMe: false },
      message: {
        imageMessage: { mimetype: "image/jpeg", fileLength: 1024 },
      },
    },
  });
  await handleSoundSticker(ctxImage);
  assert.equal(ctxImage.replies.length, 1);
  assert.match(ctxImage.replies[0] ?? "", /\.sa/);
  assert.match(ctxImage.replies[0] ?? "", /\.s/);
});

void test("handleSticker: memberi petunjuk perbedaan .s dan .sa saat tidak ada media target", async () => {
  const ctxNoMedia = buildCommandContext({ commandName: "s", isGroup: true });
  await handleSticker(ctxNoMedia);
  assert.equal(ctxNoMedia.replies.length, 1);
  assert.match(ctxNoMedia.replies[0] ?? "", /\.s/);
  assert.match(ctxNoMedia.replies[0] ?? "", /\.sa/);
});

void test("StickerService.createVideoStickerWithSound: mendukung audio & visual hingga 15 detik untuk .sa", async () => {
  const longMp4Buffer = await generateSyntheticMp4(true, 17);
  const result = await stickerService.createVideoStickerWithSound(longMp4Buffer);

  assert.equal(result.hasAudio, true);
  assert.ok(result.webpBuffer.byteLength <= 850 * 1024);
  const meta = await sharp(result.webpBuffer, { animated: true }).metadata();
  assert.equal(meta.format, "webp");
  assert.ok(
    (meta.pages ?? 1) <= 150,
    "Frame count tidak boleh melewati MAX_SAFE_ANIMATED_PAGES (150)",
  );

  const actualAudioSec = await getAudioDuration(result.audioBuffer);
  assert.ok(
    actualAudioSec !== undefined && actualAudioSec >= 13.5 && actualAudioSec <= 15.5,
    `Expected ~15s audio, got ${String(actualAudioSec)}`,
  );
});

void test("Opsi A (.toimg/.tovideo): stiker gerak dan stiker diam bersuara diubah ke MP4 dengan trek AAC", async () => {
  const shortVideo = await generateSyntheticMp4(true, 2.5);
  const soundSticker = await stickerService.createVideoStickerWithSound(shortVideo);
  assert.equal(soundSticker.hasAudio, true);

  // Gunakan klip audio 4 detik (lebih panjang dari animasi WebP 2.5s) untuk menguji looping visual
  const longerAudioClip = await stickerService.extractSoundClip(
    await generateSyntheticMp4(true, 4),
  );
  const animatedOut = await stickerService.stickerToMedia(
    soundSticker.webpBuffer,
    true,
    longerAudioClip.audioBuffer,
  );
  assert.equal(animatedOut.type, "video");
  assert.equal(animatedOut.mimetype, "video/mp4");
  assert.ok(animatedOut.buffer.includes(Buffer.from("avc1")), "MP4 harus punya trek video H.264");
  assert.ok(animatedOut.buffer.includes(Buffer.from("mp4a")), "MP4 harus punya trek audio AAC");
  const animatedDur = await getAudioDuration(animatedOut.buffer);
  assert.ok(
    animatedDur !== undefined && animatedDur >= 3.5,
    `Durasi MP4 harus mengikuti audio ~4s, dapat ${String(animatedDur)}`,
  );

  // Stiker gambar diam (1 frame) + audio -> tetap keluar video MP4 bersuara
  const staticPng = await sharp({
    create: {
      width: 320,
      height: 320,
      channels: 4,
      background: { r: 255, g: 80, b: 20, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const staticWebp = await stickerService.createSticker(staticPng, "image");
  const staticOut = await stickerService.stickerToMedia(
    staticWebp,
    false,
    longerAudioClip.audioBuffer,
  );
  assert.equal(staticOut.type, "video");
  assert.ok(staticOut.buffer.includes(Buffer.from("avc1")));
  assert.ok(staticOut.buffer.includes(Buffer.from("mp4a")));
});

void test("SoundSticker Cache & Resolver: memulihkan audio wire tag 134/26 saat quoted reply kehilangan tag", () => {
  clearSoundStickerStoresForTests();
  installAudioStickerCodecHooks();

  const innerSticker = proto.Message.StickerMessage.fromObject({
    url: "https://mmg.whatsapp.net/sticker.enc",
    mediaKey: Buffer.alloc(32, 1),
    mimetype: "image/webp",
    isAnimated: true,
  });
  const innerAudio = proto.Message.AudioMessage.fromObject({
    url: "https://mmg.whatsapp.net/audio.enc",
    mediaKey: Buffer.alloc(32, 2),
    mimetype: "audio/ogg; codecs=opus",
    seconds: 12,
  });
  attachSoundStickerAudio(innerSticker, innerAudio);
  const wireMsg: proto.IMessage = { stickerMessage: innerSticker };
  markAudioStickerEnvelope(wireMsg);
  const encoded = proto.Message.encode(patchAudioStickerBeforeSending(wireMsg)).finish();
  const decoded = proto.Message.decode(encoded);

  const payloads = extractSoundStickerPayloads(decoded);
  assert.ok(payloads?.stickerMessage);
  assert.ok(payloads?.audioMessage);
  if (payloads?.audioMessage) {
    rememberIncomingAudioSticker("120363@g.us", "stanza-ss-1", {
      stickerMessage: payloads.stickerMessage,
      audioMessage: payloads.audioMessage,
    });
  }

  // Simulasikan WhatsApp reply hanya menyimpan stickerMessage polos tanpa audioMessage
  const ctxReply = buildCommandContext({
    commandName: "toimg",
    isGroup: true,
    chatJid: "120363@g.us",
    quoted: {
      id: "stanza-ss-1",
      participantJid: "628111@s.whatsapp.net",
      message: {
        stickerMessage: {
          url: "https://mmg.whatsapp.net/sticker.enc",
          mediaKey: Buffer.alloc(32, 1),
          mimetype: "image/webp",
          isAnimated: true,
        },
      },
    },
  });

  const resolvedTarget = resolveStickerTargetWithCache(ctxReply);
  assert.ok(resolvedTarget);
  const attached = findAttachedAudioForSticker(ctxReply, resolvedTarget);
  assert.ok(attached);
  assert.equal(attached.audioMessage.seconds, 12);
  clearSoundStickerStoresForTests();
});

void test("StickerService.createCustomSoundSticker: mencampur video polosan atau foto dengan audio terpisah", async () => {
  const silentMp4 = await generateSyntheticMp4(false);
  const audioMp4 = await generateSyntheticMp4(true, 3.2);
  const clip = await stickerService.extractSoundClip(audioMp4);

  // 1. Video polosan (bisu) + klip audio -> WebP animasi berbranding + OGG Opus ~3.2s
  const mixedVideo = await stickerService.createCustomSoundSticker({
    visualBuffer: silentMp4,
    visualType: "video",
    audioSourceBuffer: audioMp4,
  });
  const vidMeta = await sharp(mixedVideo.webpBuffer, { animated: true }).metadata();
  assert.equal(vidMeta.format, "webp");
  assert.ok((vidMeta.pages ?? 1) > 1);
  const mixedAudioDur = await getAudioDuration(mixedVideo.audioBuffer);
  assert.ok(mixedAudioDur !== undefined && mixedAudioDur >= 2.8);

  // 2. Foto statis + pending audio -> WebP 512x512 + OGG Opus
  const pngBuf = await sharp({
    create: {
      width: 200,
      height: 200,
      channels: 4,
      background: { r: 20, g: 160, b: 90, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const mixedPhoto = await stickerService.createCustomSoundSticker({
    visualBuffer: pngBuf,
    visualType: "image",
    preEncodedAudio: clip,
  });
  const imgMeta = await sharp(mixedPhoto.webpBuffer, { animated: true }).metadata();
  assert.equal(imgMeta.format, "webp");
  assert.equal(imgMeta.width, 512);
  assert.equal(imgMeta.height, 512);

  // Cek resolver pair langsung (video di pesan utama + reply audio) & pending cache store
  const directPairCtx = buildCommandContext({
    commandName: "sa",
    isGroup: true,
    chatJid: "120363@g.us",
    message: {
      key: { remoteJid: "120363@g.us", id: "main-vid", fromMe: false },
      message: { videoMessage: { mimetype: "video/mp4", fileLength: 2048 } },
    },
    quoted: {
      id: "q-aud",
      participantJid: "628222@s.whatsapp.net",
      message: { audioMessage: { mimetype: "audio/ogg; codecs=opus", fileLength: 1024 } },
    },
  });
  const pair = resolveVisualAndQuotedAudioTargets(directPairCtx);
  assert.equal(pair.visualTarget?.type, "video");
  assert.equal(pair.audioTarget?.type, "audio");

  clearSoundStickerStoresForTests();
  setPendingUserSoundClip("120363@g.us", "628111@s.whatsapp.net", clip);
  assert.equal(
    peekPendingUserSoundClip("120363@g.us", "628111@s.whatsapp.net")?.durationSeconds,
    clip.durationSeconds,
  );
  clearPendingUserSoundClip("120363@g.us", "628111@s.whatsapp.net");
  assert.equal(peekPendingUserSoundClip("120363@g.us", "628111@s.whatsapp.net"), null);
});
