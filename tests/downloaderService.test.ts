import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@localhost:5432/minjibot?schema=public";
process.env.COMMAND_PREFIX ??= ".";
process.env.SUPER_OWNER_JIDS ??= "6281234567890@s.whatsapp.net";
process.env.SESSION_DIR ??= "./sessions";
process.env.TEMP_DIR ??= "./tmp";
process.env.LOG_LEVEL ??= "silent";
process.env.BOT_BROWSER_NAME ??= "MinjiBot";
process.env.RECONNECT_INITIAL_MS ??= "3000";
process.env.RECONNECT_MAX_MS ??= "60000";
process.env.MAX_DOWNLOAD_FILE_MB ??= "400";
process.env.DOWNLOADER_BIN ??= "yt-dlp";
process.env.DOWNLOADER_TIMEOUT_MS ??= "600000";
process.env.HD_MAX_INPUT_MB ??= "10";
process.env.HD_AI_MAX_CONCURRENT_JOBS ??= "2";
process.env.TENANT_SESSION_TTL_DAYS ??= "7";
process.env.REMINDER_POLL_MS ??= "30000";

import {
  formatInstagramError,
  formatTwitterError,
  formatYoutubeError,
} from "../src/commands/media/downloaderDelivery";
import { AppUserError } from "../src/errors/appUserError";
import {
  downloaderService,
  TIKTOK_MEDIA_ALLOWED_DOMAINS,
  TWITTER_MEDIA_ALLOWED_DOMAINS,
} from "../src/services/media/downloader.service";
import {
  MAX_INSTAGRAM_DURATION_SEC,
  MAX_TIKTOK_DURATION_SEC,
  MAX_TWITTER_DURATION_SEC,
  MAX_YOUTUBE_DURATION_SEC,
  MAX_YOUTUBE_MUSIC_DURATION_SEC,
} from "../src/services/media/downloaders/downloader.types";
import {
  extractYoutubeVideoId,
  YoutubeSearchService,
} from "../src/services/media/youtubeSearch.service";
import {
  parseDurationTextToSeconds,
  parseInnertubeSearchPayload,
} from "../src/services/media/youtubeSearch.helper";
import { videoNormalizeService } from "../src/services/media/videoNormalize.service";
import { matchesAllowedDomain } from "../src/utils/urlValidator";

test("downloaderService: rejects non-TikTok URLs with AppUserError", async () => {
  await assert.rejects(
    () => downloaderService.downloadTikTok("https://google.com/malicious"),
    (err: unknown) => {
      assert.ok(err instanceof AppUserError);
      assert.ok(err.message.includes("TikTok"));
      return true;
    },
  );
});

test("downloaderService: rejects non-Instagram URLs with AppUserError", async () => {
  await assert.rejects(
    () => downloaderService.downloadInstagram("https://evil-site.com/reel/123"),
    (err: unknown) => {
      assert.ok(err instanceof AppUserError);
      assert.ok(err.message.includes("Instagram"));
      return true;
    },
  );
});

test("downloaderService: rejects non-YouTube URLs with AppUserError", async () => {
  await assert.rejects(
    () => downloaderService.downloadYoutube("https://youtube.fakedomain.org/watch?v=123"),
    (err: unknown) => {
      assert.ok(err instanceof AppUserError);
      assert.ok(err.message.includes("YouTube"));
      return true;
    },
  );
});

test("downloaderService: rejects non-Twitter URLs with AppUserError", async () => {
  await assert.rejects(
    () => downloaderService.downloadTwitter("https://evil-x.com/user/status/123"),
    (err: unknown) => {
      assert.ok(err instanceof AppUserError);
      assert.ok(err.message.includes("Twitter"));
      return true;
    },
  );
});

test("downloaderService: rejects non-Pinterest URLs with AppUserError", async () => {
  await assert.rejects(
    () => downloaderService.downloadPinterest("https://fake-pinterest.com/pin/123"),
    (err: unknown) => {
      assert.ok(err instanceof AppUserError);
      assert.ok(err.message.includes("Pinterest"));
      return true;
    },
  );
});

test("downloaderService: rejects SSRF attempts with localhost / cloud metadata IP", async () => {
  await assert.rejects(
    () => downloaderService.downloadTikTok("http://127.0.0.1:8080/video"),
    AppUserError,
  );
  await assert.rejects(
    () => downloaderService.downloadYoutube("http://169.254.169.254/latest/meta-data"),
    AppUserError,
  );
  await assert.rejects(
    () => downloaderService.downloadTwitter("http://127.0.0.1/status/123"),
    AppUserError,
  );
  await assert.rejects(
    () => downloaderService.downloadPinterest("http://169.254.169.254/pin/123"),
    AppUserError,
  );
});

test("videoNormalizeService: isH264Video returns boolean", async () => {
  // Verifies probe function executes without crash
  const isH264 = await videoNormalizeService.isH264Video("non-existent-video.mp4");
  assert.equal(typeof isH264, "boolean");
});

test("videoNormalizeService: getVideoDurationSeconds returns null safely on missing file", async () => {
  const duration = await videoNormalizeService.getVideoDurationSeconds("non-existent-video.mp4");
  assert.equal(duration, null);
});

test("downloaderService: CDN allowlists permit official TikTok and Twitter CDNs while blocking spoofs", () => {
  assert.equal(
    matchesAllowedDomain("p16-common-sign.tiktokcdn-us.com", TIKTOK_MEDIA_ALLOWED_DOMAINS),
    true,
  );
  assert.equal(matchesAllowedDomain("v16m.tiktokcdn-us.com", TIKTOK_MEDIA_ALLOWED_DOMAINS), true);
  assert.equal(
    matchesAllowedDomain("v16-ies-music.tiktokcdn-us.com", TIKTOK_MEDIA_ALLOWED_DOMAINS),
    true,
  );
  assert.equal(
    matchesAllowedDomain("p16-sign-sg.tiktokcdn.com", TIKTOK_MEDIA_ALLOWED_DOMAINS),
    true,
  );
  assert.equal(matchesAllowedDomain("www.tikwm.com", TIKTOK_MEDIA_ALLOWED_DOMAINS), true);
  assert.equal(
    matchesAllowedDomain("tiktokcdn-us.com.attacker.org", TIKTOK_MEDIA_ALLOWED_DOMAINS),
    false,
  );

  assert.equal(matchesAllowedDomain("pbs.twimg.com", TWITTER_MEDIA_ALLOWED_DOMAINS), true);
  assert.equal(matchesAllowedDomain("video.twimg.com", TWITTER_MEDIA_ALLOWED_DOMAINS), true);
  assert.equal(matchesAllowedDomain("twimg.com.evil.net", TWITTER_MEDIA_ALLOWED_DOMAINS), false);
});

test("downloader limits: Instagram 70m, Twitter/X 90m, YouTube Music 90m, TikTok 70m, YouTube 60m", () => {
  assert.equal(MAX_TIKTOK_DURATION_SEC, 4200);
  assert.equal(MAX_INSTAGRAM_DURATION_SEC, 4200);
  assert.equal(MAX_YOUTUBE_DURATION_SEC, 3600);
  assert.equal(MAX_YOUTUBE_MUSIC_DURATION_SEC, 5400);
  assert.equal(MAX_TWITTER_DURATION_SEC, 5400);

  assert.equal(
    formatInstagramError(new Error("Video does not pass match-filter duration")),
    "Video Instagram melebihi batas durasi 70 menit (1 jam 10 menit).",
  );
  assert.equal(
    formatTwitterError(new Error("Video does not pass match-filter duration")),
    "Video X (Twitter) melebihi batas durasi 90 menit (1 jam 30 menit).",
  );
  assert.equal(
    formatYoutubeError(new Error("Video does not pass match-filter duration")),
    "Video melebihi batas durasi 1 jam.",
  );
  assert.equal(
    formatYoutubeError(
      new AppUserError("Video YouTube Music melebihi batas durasi 90 menit (1 jam 30 menit)."),
    ),
    "Video YouTube Music melebihi batas durasi 90 menit (1 jam 30 menit).",
  );
});

test("youtubeSearchService: extractYoutubeVideoId parses youtube, youtu.be, shorts, and music.youtube.com", () => {
  assert.equal(
    extractYoutubeVideoId(new URL("https://music.youtube.com/watch?v=abc123XYZ&si=foo")),
    "abc123XYZ",
  );
  assert.equal(extractYoutubeVideoId(new URL("https://youtu.be/dQw4w9WgXcQ")), "dQw4w9WgXcQ");
  assert.equal(
    extractYoutubeVideoId(new URL("https://www.youtube.com/shorts/short999")),
    "short999",
  );
});

test("youtubeSearchService: Innertube parser & fallbacks prevent Header overflow errors", async () => {
  assert.equal(parseDurationTextToSeconds("3:02"), 182);
  assert.equal(parseDurationTextToSeconds("1:02:03"), 3723);
  assert.equal(parseDurationTextToSeconds("LIVE"), 0);

  const parsed = parseInnertubeSearchPayload({
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: "FpIsc2N0CNw",
                        title: { runs: [{ text: "Ricky Montgomery - This December" }] },
                        lengthText: { simpleText: "3:02" },
                        ownerText: { runs: [{ text: "Ricky Montgomery" }] },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.durationSeconds, 182);
  assert.equal(parsed[0]?.channelTitle, "Ricky Montgomery");

  const primaryOkService = new YoutubeSearchService({
    innertubeSearch: () => Promise.resolve(parsed),
    ytsSearch: () => Promise.reject(new Error("Parse Error: Header overflow")),
    ytsLookupById: () => Promise.reject(new Error("Parse Error: Header overflow")),
    ytDlpLookup: () => Promise.resolve([]),
  });
  const searchRes = await primaryOkService.searchVideos("December", 3);
  assert.equal(searchRes[0]?.videoId, "FpIsc2N0CNw");

  const fallbackService = new YoutubeSearchService({
    innertubeSearch: () => Promise.reject(new Error("Innertube unavailable")),
    ytsSearch: () => Promise.reject(new Error("Parse Error: Header overflow")),
    ytsLookupById: () => Promise.reject(new Error("Parse Error: Header overflow")),
    ytDlpLookup: () =>
      Promise.resolve([
        {
          videoId: "gzxk4KepBOc",
          title: "Fallback Song",
          channelTitle: "Artist",
          durationSeconds: 229,
          durationText: "3:49",
          url: "https://www.youtube.com/watch?v=gzxk4KepBOc",
        },
      ]),
  });
  const ytDlpSearchRes = await fallbackService.searchVideos("December", 3);
  assert.equal(ytDlpSearchRes[0]?.videoId, "gzxk4KepBOc");

  const byUrlRes = await fallbackService.getVideoByUrl(
    new URL("https://music.youtube.com/watch?v=gzxk4KepBOc"),
  );
  assert.equal(byUrlRes.videoId, "gzxk4KepBOc");
  assert.equal(byUrlRes.durationSeconds, 229);
});

test("videoNormalizeService: probes H.264/HEVC/AV1/VP9/10-bit/Opus accurately and transcodes unsafe videos", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const ffmpegStatic = (await import("ffmpeg-static")).default;
  const { runExternalProcess } = await import("../src/utils/processRunner");
  const { parseFfprobeJson, parseFfmpegStderrProbe } =
    await import("../src/services/media/videoNormalize.service");
  const { prepareMobileVideo } = await import("../src/services/media/downloaders/downloader.utils");

  // Safe H.264 yuv420p + AAC
  const safe = parseFfprobeJson(
    JSON.stringify({
      format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "12.5" },
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          profile: "Main",
          codec_tag_string: "avc1",
          pix_fmt: "yuv420p",
          width: 720,
          height: 1280,
        },
        { codec_type: "audio", codec_name: "aac" },
      ],
    }),
  );
  assert.equal(safe?.isWhatsAppSafeVideo, true);
  assert.equal(safe?.isWhatsAppSafeAudio, true);

  // HEVC / ByteVC1 must NOT be treated as safe
  const hevc = parseFfprobeJson(
    JSON.stringify({
      format: { format_name: "mp4" },
      streams: [
        {
          codec_type: "video",
          codec_name: "hevc",
          profile: "Main",
          codec_tag_string: "hvc1",
          pix_fmt: "yuv420p",
          width: 720,
          height: 1280,
        },
        { codec_type: "audio", codec_name: "aac" },
      ],
    }),
  );
  assert.equal(hevc?.isWhatsAppSafeVideo, false);

  // 10-bit H.264 must be transcoded
  const h26410bit = parseFfprobeJson(
    JSON.stringify({
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          profile: "High 10",
          codec_tag_string: "avc1",
          pix_fmt: "yuv420p10le",
          width: 720,
          height: 1280,
        },
      ],
    }),
  );
  assert.equal(h26410bit?.isWhatsAppSafeVideo, false);

  // H.264 + Opus audio -> safe video, unsafe audio (fast audio transcode)
  const h264Opus = parseFfprobeJson(
    JSON.stringify({
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          profile: "High",
          codec_tag_string: "avc1",
          pix_fmt: "yuv420p",
          width: 640,
          height: 360,
        },
        { codec_type: "audio", codec_name: "opus" },
      ],
    }),
  );
  assert.equal(h264Opus?.isWhatsAppSafeVideo, true);
  assert.equal(h264Opus?.isWhatsAppSafeAudio, false);

  // Stderr fallback parser
  const parsedStderr = parseFfmpegStderrProbe(
    "Input #0, mov,mp4,m4a, from 'x.mp4':\n  Duration: 00:00:10.00\n  Stream #0:0: Video: h264 (Main) (avc1 / 0x31637661), yuv420p(tv), 640x360\n  Stream #0:1: Audio: aac (LC)",
  );
  assert.equal(parsedStderr?.isWhatsAppSafeVideo, true);
  assert.equal(parsedStderr?.isWhatsAppSafeAudio, true);
  assert.equal(parsedStderr?.durationSec, 10);

  // End-to-end FFmpeg test: mpeg4 input MUST be transcoded to h264 yuv420p + aac, never -c copy
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "minji-vidtest-"));
  try {
    const ffmpegBin = ffmpegStatic ?? "ffmpeg";
    const badPath = path.join(tempDir, "bad-mpeg4.mp4");
    const remuxPath = path.join(tempDir, "remuxed.mp4");
    const normPath = path.join(tempDir, "normalized.mp4");
    await runExternalProcess(
      ffmpegBin,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=blue:s=321x241:d=0.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.5",
        "-c:v",
        "mpeg4",
        "-c:a",
        "aac",
        badPath,
      ],
      { timeoutMs: 15_000 },
    );

    const outPath = await prepareMobileVideo(badPath, remuxPath, normPath);
    assert.equal(outPath, normPath);
    const outProbe = await videoNormalizeService.probeVideoCompatibility(outPath);
    assert.equal(outProbe?.videoCodec, "h264");
    assert.equal(outProbe?.pixFmt, "yuv420p");
    assert.equal(outProbe?.isWhatsAppSafeVideo, true);
    assert.equal(outProbe?.isWhatsAppSafeAudio, true);
    assert.equal((outProbe?.width ?? 1) % 2, 0);
    assert.equal((outProbe?.height ?? 1) % 2, 0);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
