import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import type { CommandContext } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { isMediaCommandAllowed } from "../../../utils/dmAccess";
import {
  resolveMediaTarget,
  type MediaTarget,
  type MediaTargetType,
} from "../../../utils/mediaTarget";
import { formatUserSafeError } from "../../../utils/userSafeError";

const BYTES_PER_MB = 1024 * 1024;
const MAX_STICKER_INPUT_MB = 15;

export async function ensureStickerMediaAllowed(context: CommandContext): Promise<boolean> {
  if (!(await isMediaCommandAllowed(context))) {
    context.markFailed?.("rejected");
    await context.reply(
      "Fitur ini hanya tersedia di grup aktif atau chat pribadi anggota grup aktif.",
    );
    return false;
  }
  return true;
}

export async function acquireAllowedStickerTarget(
  context: CommandContext,
  emptyTargetMessage: string,
  allowedTypes: MediaTargetType[] = ["image", "video", "sticker"],
): Promise<MediaTarget | null> {
  if (!(await ensureStickerMediaAllowed(context))) {
    return null;
  }

  const target = resolveMediaTarget(context, allowedTypes);
  if (!target) {
    await context.reply(emptyTargetMessage);
    return null;
  }

  return target;
}

export async function fetchValidatedMediaBuffer(
  context: CommandContext,
  target: MediaTarget,
  moduleName: string,
): Promise<Buffer> {
  assertBufferSizeAllowed(target.fileLength, MAX_STICKER_INPUT_MB);
  const inputBuffer = await downloadTargetMedia(context, target, moduleName);
  assertBufferSizeAllowed(inputBuffer.byteLength, MAX_STICKER_INPUT_MB);
  return inputBuffer;
}

export function toStickerSourceType(target: MediaTarget): "image" | "video" | "sticker" {
  if (target.type === "image" || target.type === "video" || target.type === "sticker") {
    return target.type;
  }

  throw new AppUserError("Media ini belum dapat dijadikan stiker. Kirim atau balas foto, video, atau stiker.");
}

export function parseMemeText(text: string): { topText: string; bottomText: string } {
  const separatorIndex = text.indexOf("|");
  if (separatorIndex < 0) {
    return {
      topText: "",
      bottomText: text,
    };
  }

  return {
    topText: text.slice(0, separatorIndex),
    bottomText: text.slice(separatorIndex + 1),
  };
}

export function formatStickerError(error: unknown): string {
  if (error instanceof Error && /no valid media url|directpath/i.test(error.message)) {
    return "Media pada pesan tersebut tidak tersedia atau sudah kedaluwarsa di WhatsApp. Kirim ulang gambar/video tersebut lalu reply dengan .s.";
  }
  return formatUserSafeError(error, "Konversi media gagal diproses.");
}

function assertBufferSizeAllowed(fileLength: number | undefined, maxMb: number): void {
  if (!fileLength) {
    return;
  }

  const maxBytes = maxMb * BYTES_PER_MB;
  if (fileLength > maxBytes) {
    throw new AppUserError(`Ukuran media maksimal ${String(maxMb)} MB.`);
  }
}

async function downloadTargetMedia(
  context: CommandContext,
  target: MediaTarget,
  moduleName: string,
): Promise<Buffer> {
  return downloadBoundedMediaBuffer(target.message, MAX_STICKER_INPUT_MB * BYTES_PER_MB, {
    logger: logger.child({ module: moduleName }),
    reuploadRequest: context.socket.updateMediaMessage,
    errorMessage: `Ukuran media maksimal ${String(MAX_STICKER_INPUT_MB)} MB.`,
  });
}
