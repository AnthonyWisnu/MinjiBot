import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import ffmpegStatic from "ffmpeg-static";
import webp from "node-webpmux";
import sharp from "sharp";

import { commandRouter } from "../src/commands";
import { env } from "../src/config/env";
import { FeatureGuard } from "../src/guards/featureGuard";
import {
  extractAudioWithPolicyFromBuffer,
  extractMetadataFromTempDir,
  formatDownloaderCaption,
} from "../src/services/media/downloaders/downloaderMetadata.helper";
import { MAX_AUTO_AUDIO_DURATION_SEC } from "../src/services/media/downloaders/downloader.types";
import { stickerService } from "../src/services/media/sticker.service";
import {
  buildBratPangoMarkup,
  computeBratLayout,
} from "../src/services/media/sticker/bratRenderer";
import { runExternalProcess } from "../src/utils/processRunner";
import { createTempDir, removeTempDir } from "../src/utils/tempFile";
import { buildCommandContext, buildTenantGroup } from "./helpers/factories";

async function generateSyntheticMp4(withAudio: boolean): Promise<Buffer> {
  const tempDir = await createTempDir("test-dl-audio");
  const outPath = path.join(tempDir, "sample.mp4");
  const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
  try {
    const args = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=160x120:d=1:r=10",
      ...(withAudio ? ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"] : []),
      "-shortest",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      ...(withAudio ? ["-c:a", "aac", "-b:a", "64k"] : []),
      outPath,
    ];
    await runExternalProcess(ffmpegPath, args, { timeoutMs: 20_000 });
    const { readFile } = await import("node:fs/promises");
    return await readFile(outPath);
  } finally {
    await removeTempDir(tempDir);
  }
}

void test("Brat revision: larger font for short text, emoji markup, and valid 512x512 WebP output", async () => {
  const shortLayout = computeBratLayout("halo");
  assert.ok(
    shortLayout.fontSize >= 80,
    `Expected fontSize >= 80, got ${String(shortLayout.fontSize)}`,
  );

  const markup = buildBratPangoMarkup("halo \u{1F602}\u{1F525} <tes>");
  assert.ok(markup.includes('foreground="#000000"'));
  assert.ok(markup.includes("&lt;tes&gt;"));
  assert.ok(markup.includes("\u{1F602}\u{1F525}"));

  const emojiLayout = computeBratLayout("\u{1F602}\u{1F525}\u{1F602}\u{1F525}\u{1F602}\u{1F525}");
  assert.ok(emojiLayout.fontSize >= 32);

  const buf = await stickerService.createBratSticker("halo \u{1F602}\u{1F525}");
  const meta = await sharp(buf).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);

  const img = new webp.Image();
  await img.load(buf);
  assert.ok(img.exif?.toString("utf-8").includes("MinjiBot"));
});

void test("Downloader metadata helper: caption formatting, dedup, and 700-char clamp", () => {
  assert.equal(formatDownloaderCaption(null), undefined);
  assert.equal(formatDownloaderCaption({ title: "Video by someone" }), undefined);

  const deduped = formatDownloaderCaption({
    title: "Halo semua ini judul yang sangat mirip",
    author: "Kreator",
    description: "Halo semua ini judul yang sangat mirip dengan detail tambahan.",
  });
  assert.ok(deduped);
  assert.equal(deduped.includes("*Kreator*"), true);
  assert.equal(
    deduped.includes("Halo semua ini judul yang sangat mirip dengan detail tambahan."),
    true,
  );

  const longDesc = "A".repeat(1200);
  const clamped = formatDownloaderCaption({
    title: "Judul Video",
    author: "Channel",
    description: longDesc,
  });
  assert.ok(clamped);
  assert.ok(clamped.length <= 700);
  assert.ok(clamped.endsWith("..."));
});

void test("Downloader metadata helper: reads yt-dlp .info.json and gallery-dl .json", async () => {
  const ytDir = await createTempDir("test-meta-yt");
  const gdlDir = await createTempDir("test-meta-gdl");
  try {
    await writeFile(
      path.join(ytDir, "raw.info.json"),
      JSON.stringify({
        title: "Demo YouTube",
        uploader: "Minji Channel",
        description: "Deskripsi lengkap video",
      }),
    );
    const ytMeta = await extractMetadataFromTempDir(ytDir);
    assert.deepEqual(ytMeta, {
      title: "Demo YouTube",
      author: "Minji Channel",
      description: "Deskripsi lengkap video",
    });

    await writeFile(
      path.join(gdlDir, "post.json"),
      JSON.stringify({
        content: "Isi tweet X",
        author: { name: "user_x", nick: "User X" },
      }),
    );
    const gdlMeta = await extractMetadataFromTempDir(gdlDir);
    assert.deepEqual(gdlMeta, {
      title: undefined,
      author: "User X",
      description: "Isi tweet X",
    });
  } finally {
    await removeTempDir(ytDir);
    await removeTempDir(gdlDir);
  }
});

void test("Downloader audio helper: enforces 20m policy, extracts MP3 when audio exists, skips silent video", async () => {
  const skipped = await extractAudioWithPolicyFromBuffer(
    Buffer.from("dummy"),
    MAX_AUTO_AUDIO_DURATION_SEC + 1,
  );
  assert.equal(skipped, undefined);

  const withAudioMp4 = await generateSyntheticMp4(true);
  const extracted = await extractAudioWithPolicyFromBuffer(withAudioMp4, 1);
  assert.ok(extracted);
  assert.equal(extracted.mimetype, "audio/mpeg");
  assert.ok(extracted.buffer.byteLength > 500);

  const silentMp4 = await generateSyntheticMp4(false);
  const silentResult = await extractAudioWithPolicyFromBuffer(silentMp4, 1);
  assert.equal(silentResult, undefined);
});

void test("Downloader aliases: registered in commandRouter and guarded by FeatureGuard", async () => {
  const aliases = ["ytmp4", "ytv", "youtube", "ytmp3", "yta", "tiktok", "instagram"];
  const guard = new FeatureGuard({
    isFeatureEnabled: async (_groupJid, feature) => {
      assert.equal(feature, "downloader");
      return false;
    },
  });
  const tenantGroup = buildTenantGroup({ groupJid: "120@g.us" });

  for (const alias of aliases) {
    assert.equal(commandRouter.has(alias), true, `Alias .${alias} wajib terdaftar`);
    const result = await guard.checkCommandFeature(
      buildCommandContext({
        chatJid: "120@g.us",
        isGroup: true,
        commandName: alias,
        role: "MEMBER",
        tenantGroup,
      }),
    );
    assert.equal(result.allowed, false, `Alias .${alias} wajib terblokir saat downloader off`);
  }
});
