import ffmpegStatic from "ffmpeg-static";

import { env } from "../../config/env";
import { runExternalProcess } from "../../utils/processRunner";

export interface VideoProbeInfo {
  hasVideo: boolean;
  videoCodec: string | null;
  videoProfile: string | null;
  videoCodecTag: string | null;
  pixFmt: string | null;
  hasAudio: boolean;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  isMp4Container: boolean;
  isWhatsAppSafeVideo: boolean;
  isWhatsAppSafeAudio: boolean;
}

const UNSAFE_VIDEO_PROFILES = /high 10|4:4:4|4:2:2|10-bit|10 bit|main 10/i;
const SAFE_PIX_FMTS = new Set(["yuv420p", "yuvj420p"]);
const SAFE_VIDEO_SCALE_FILTER =
  "scale='trunc(iw*min(1,min(1280/iw,1280/ih))/2)*2':'trunc(ih*min(1,min(1280/iw,1280/ih))/2)*2'";

function evaluateCompatibility(
  info: Omit<VideoProbeInfo, "isWhatsAppSafeVideo" | "isWhatsAppSafeAudio">,
): VideoProbeInfo {
  const codec = (info.videoCodec ?? "").toLowerCase();
  const tag = (info.videoCodecTag ?? "").toLowerCase();
  const pixFmt = (info.pixFmt ?? "").toLowerCase();
  const profile = info.videoProfile ?? "";
  const audioCodec = (info.audioCodec ?? "").toLowerCase();

  const isH264Codec = codec === "h264" || tag === "avc1";
  const badTag =
    tag === "hvc1" ||
    tag === "hev1" ||
    tag === "vp09" ||
    tag === "av01" ||
    codec === "hevc" ||
    codec === "h265" ||
    codec === "vp9" ||
    codec === "av1" ||
    codec === "bytevc1";
  const safePixFmt = pixFmt.length > 0 && SAFE_PIX_FMTS.has(pixFmt);
  const safeProfile = !UNSAFE_VIDEO_PROFILES.test(profile);
  const evenDims =
    info.width === null ||
    info.height === null ||
    (info.width > 0 && info.height > 0 && info.width % 2 === 0 && info.height % 2 === 0);

  return {
    ...info,
    isWhatsAppSafeVideo:
      info.hasVideo && isH264Codec && !badTag && safePixFmt && safeProfile && evenDims,
    isWhatsAppSafeAudio: !info.hasAudio || audioCodec === "aac",
  };
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  codec_tag_string?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    format_name?: string;
    duration?: string;
  };
}

export function parseFfprobeJson(rawJson: string): VideoProbeInfo | null {
  let parsed: FfprobeOutput;
  try {
    parsed = JSON.parse(rawJson) as FfprobeOutput;
  } catch {
    return null;
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  if (streams.length === 0) return null;

  const videoStream = streams.find((s) => s.codec_type === "video");
  const audioStream = streams.find((s) => s.codec_type === "audio");
  const rawDuration = parsed.format?.duration ?? videoStream?.duration ?? audioStream?.duration;
  const parsedDuration = rawDuration ? Number.parseFloat(rawDuration) : Number.NaN;
  const formatName = (parsed.format?.format_name ?? "").toLowerCase();

  return evaluateCompatibility({
    hasVideo: Boolean(videoStream),
    videoCodec: videoStream?.codec_name?.toLowerCase() ?? null,
    videoProfile: videoStream?.profile ?? null,
    videoCodecTag: videoStream?.codec_tag_string?.toLowerCase() ?? null,
    pixFmt: videoStream?.pix_fmt?.toLowerCase() ?? null,
    hasAudio: Boolean(audioStream),
    audioCodec: audioStream?.codec_name?.toLowerCase() ?? null,
    width: typeof videoStream?.width === "number" ? videoStream.width : null,
    height: typeof videoStream?.height === "number" ? videoStream.height : null,
    durationSec: Number.isFinite(parsedDuration) ? parsedDuration : null,
    isMp4Container: formatName.includes("mp4") || formatName.includes("mov"),
  });
}

export function parseFfmpegStderrProbe(stderr: string): VideoProbeInfo | null {
  if (!stderr.includes("Stream #")) return null;

  const videoMatch = /Stream #[^\n]*Video:\s*([a-z0-9_]+)(?:\s*\(([^)]+)\))?([^\n]*)/i.exec(stderr);
  const audioMatch = /Stream #[^\n]*Audio:\s*([a-z0-9_]+)/i.exec(stderr);
  const durationMatch = /Duration:\s*(\d{2,}):(\d{2}):(\d{2}(?:\.\d+)?)/i.exec(stderr);

  let durationSec: number | null = null;
  if (durationMatch?.[1] && durationMatch[2] && durationMatch[3]) {
    const h = Number(durationMatch[1]);
    const m = Number(durationMatch[2]);
    const s = Number(durationMatch[3]);
    if (!Number.isNaN(h) && !Number.isNaN(m) && !Number.isNaN(s)) {
      durationSec = h * 3600 + m * 60 + s;
    }
  }

  const videoRest = videoMatch?.[3] ?? "";
  const pixFmtMatch = /\b(yuv420p10le|yuv420p|yuvj420p|yuv422p|yuv444p|nv12)\b/i.exec(videoRest);
  const dimsMatch = /\b(\d{2,5})x(\d{2,5})\b/.exec(videoRest);
  const tagMatch = /\(([a-z0-9]{4})\s*\/\s*0x[0-9a-f]+\)/i.exec(videoRest);

  return evaluateCompatibility({
    hasVideo: Boolean(videoMatch),
    videoCodec: videoMatch?.[1]?.toLowerCase() ?? null,
    videoProfile: videoMatch?.[2] ?? null,
    videoCodecTag: tagMatch?.[1]?.toLowerCase() ?? null,
    pixFmt: pixFmtMatch?.[1]?.toLowerCase() ?? null,
    hasAudio: Boolean(audioMatch),
    audioCodec: audioMatch?.[1]?.toLowerCase() ?? null,
    width: dimsMatch?.[1] ? Number.parseInt(dimsMatch[1], 10) : null,
    height: dimsMatch?.[2] ? Number.parseInt(dimsMatch[2], 10) : null,
    durationSec,
    isMp4Container: /Input #0,\s*[^\n]*(?:mp4|mov)/i.test(stderr),
  });
}

export class VideoNormalizeService {
  /**
   * Membaca metadata codec, pixel format, audio, dan container video untuk
   * memastikan kompatibilitas penuh WhatsApp (H.264 avc1 yuv420p + AAC + faststart).
   */
  async probeVideoCompatibility(inputPath: string): Promise<VideoProbeInfo | null> {
    try {
      const probeResult = await runExternalProcess(
        "ffprobe",
        ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", inputPath],
        {
          timeoutMs: 8000,
          throwOnNonZeroExit: false,
          extraPathDirs: ["/usr/local/bin", "/usr/bin"],
        },
      );
      if (probeResult.exitCode === 0 && probeResult.stdout.trim().length > 0) {
        const parsed = parseFfprobeJson(probeResult.stdout);
        if (parsed) return parsed;
      }
    } catch {
      // Fallback ke ffmpeg stderr probe apabila ffprobe tidak terpasang (mis. Windows dev)
    }

    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    try {
      const result = await runExternalProcess(ffmpegPath, ["-hide_banner", "-i", inputPath], {
        timeoutMs: 8000,
        throwOnNonZeroExit: false,
      });
      return parseFfmpegStderrProbe(result.stderr);
    } catch {
      return null;
    }
  }

  /**
   * Membaca durasi video dalam satuan detik menggunakan probe ringan.
   * Mengembalikan null apabila durasi tidak dapat dideteksi.
   */
  async getVideoDurationSeconds(inputPath: string): Promise<number | null> {
    const probe = await this.probeVideoCompatibility(inputPath);
    return probe?.durationSec ?? null;
  }

  /**
   * Memeriksa apakah video sudah H.264 (avc1) 8-bit yuv420p + AAC (atau tanpa audio)
   * sehingga aman untuk diputar langsung di WhatsApp iOS & Android.
   */
  async isH264Video(inputPath: string): Promise<boolean> {
    const probe = await this.probeVideoCompatibility(inputPath);
    return Boolean(probe?.isWhatsAppSafeVideo && probe.isWhatsAppSafeAudio);
  }

  async remuxForWhatsApp(inputPath: string, outputPath: string): Promise<void> {
    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    const args = [
      "-y",
      "-i",
      inputPath,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-c",
      "copy",
      "-tag:v",
      "avc1",
      "-max_muxing_queue_size",
      "1024",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    await runExternalProcess(ffmpegPath, args, {
      timeoutMs: env.DOWNLOADER_TIMEOUT_MS,
    });
  }

  async transcodeAudioToAacForWhatsApp(inputPath: string, outputPath: string): Promise<void> {
    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    const args = [
      "-y",
      "-threads",
      "1",
      "-i",
      inputPath,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-c:v",
      "copy",
      "-tag:v",
      "avc1",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-max_muxing_queue_size",
      "1024",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    await runExternalProcess(ffmpegPath, args, {
      timeoutMs: env.DOWNLOADER_TIMEOUT_MS,
    });
  }

  async normalizeForWhatsApp(inputPath: string, outputPath: string): Promise<void> {
    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    const args = [
      "-y",
      "-threads",
      "1",
      "-i",
      inputPath,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-vf",
      SAFE_VIDEO_SCALE_FILTER,
      "-c:v",
      "libx264",
      "-profile:v",
      "main",
      "-level",
      "4.1",
      "-pix_fmt",
      "yuv420p",
      "-tag:v",
      "avc1",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-max_muxing_queue_size",
      "1024",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    await runExternalProcess(ffmpegPath, args, {
      timeoutMs: env.DOWNLOADER_TIMEOUT_MS,
    });
  }
}

export const videoNormalizeService = new VideoNormalizeService();
