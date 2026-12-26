import ffmpegStatic from "ffmpeg-static";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { runExternalProcess } from "../../utils/processRunner";
import { createTempDir, removeTempDir } from "../../utils/tempFile";

export type AudioEffectType =
  | "bass"
  | "chipmunk"
  | "slowed"
  | "nightcore"
  | "tovn"
  | "robot"
  | "reverse"
  | "fast"
  | "deep"
  | "earrape"
  | "smooth"
  | "tomp3";

export interface AudioEffectResult {
  buffer: Buffer;
  mimetype: string;
  fileName: string;
  ptt?: boolean;
}

const EFFECT_FILTERS: Partial<Record<AudioEffectType, string>> = {
  bass: "equalizer=f=60:width_type=h:width=50:g=15",
  chipmunk: "asetrate=44100*1.4,aresample=44100,atempo=1/1.05",
  slowed: "atempo=0.82,aecho=0.8:0.9:1000:0.3",
  nightcore: "asetrate=44100*1.25,aresample=44100",
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
  reverse: "areverse",
  fast: "atempo=1.45",
  deep: "asetrate=44100*0.78,aresample=44100,atempo=1.12",
  earrape: "acrusher=.1:1:64:0:log,volume=2.2",
  smooth: "lowpass=f=4200,acompressor",
};

export class AudioEffectService {
  async applyEffect(inputBuffer: Buffer, effect: AudioEffectType): Promise<AudioEffectResult> {
    const tempDir = await createTempDir("audio-fx");
    const inputPath = path.join(tempDir, `input-${randomUUID()}.bin`);
    const isVn = effect === "tovn";
    const outputPath = path.join(tempDir, isVn ? "output.ogg" : "output.mp3");

    try {
      await writeFile(inputPath, inputBuffer);
      const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";

      const args: string[] = ["-y", "-i", inputPath, "-vn", "-t", "300"];

      if (isVn) {
        args.push(
          "-c:a",
          "libopus",
          "-b:a",
          "64k",
          "-ar",
          "48000",
          "-ac",
          "1",
          "-f",
          "ogg",
          outputPath,
        );
      } else {
        const filter = EFFECT_FILTERS[effect];
        if (filter) {
          args.push("-af", filter);
        }
        args.push("-c:a", "libmp3lame", "-q:a", "2", outputPath);
      }

      try {
        await runExternalProcess(ffmpegPath, args, {
          timeoutMs: env.DOWNLOADER_TIMEOUT_MS,
        });
      } catch (err: unknown) {
        logger.warn({ err }, "FFmpeg audio effect error");
        throw new AppUserError("Gagal memproses efek audio. Pastikan file audio valid dan coba lagi.");
      }

      const buffer = await readFile(outputPath);

      return {
        buffer,
        mimetype: isVn ? "audio/ogg; codecs=opus" : "audio/mpeg",
        fileName: isVn ? "minjibot-vn.ogg" : `minjibot-${effect}.mp3`,
        ptt: isVn,
      };
    } finally {
      await removeTempDir(tempDir);
    }
  }
}

export const audioEffectService = new AudioEffectService();
