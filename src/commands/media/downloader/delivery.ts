import { logger } from "../../../config/logger";
import type {
  DownloadedMediaItem,
  ExtractedAudio,
} from "../../../services/media/downloader.service";
import type { CommandContext } from "../../../types/command";
import { mediaQueueService } from "../../../utils/boundedQueue";
import { refundFeatureLimit, type LimitReservation } from "../heavyFeatureHelper";

const MB_100 = 100 * 1024 * 1024;

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function handleDownloaderFailure(params: {
  context: CommandContext;
  commandName: string;
  label: string;
  url: string;
  error: unknown;
  reserved: boolean;
  reservation: LimitReservation | null;
  formatError: (err: unknown) => string;
}): Promise<void> {
  const { context, commandName, label, url, error, reserved, reservation, formatError } = params;
  logger.error(
    {
      err: error,
      commandName,
      url,
      chatJid: context.chatJid,
      senderJid: context.senderJid,
    },
    `Gagal memproses unduhan ${label}`,
  );
  context.markFailed?.("error");
  if (reserved && reservation !== null) {
    await refundFeatureLimit(reservation);
    await context.reply(`${formatError(error)}\nLimit yang sudah direservasi telah dikembalikan.`);
  } else {
    await context.reply(formatError(error));
  }
}

export function notifyProcessingOrQueued(context: CommandContext, label: string): Promise<void> {
  const queue = mediaQueueService.heavySubprocessQueue;
  if (queue.activeCount >= queue.concurrency) {
    const pos = queue.pendingCount + 1;
    return context.reply(
      `Permintaan ${label} masuk antrean (#${String(pos)}). Hasil akan dikirim otomatis setelah giliran selesai.`,
    );
  }
  return Promise.resolve();
}

export async function sendAudioMessage(
  context: CommandContext,
  audio: ExtractedAudio,
): Promise<void> {
  try {
    await context.socket.sendMessage(
      context.chatJid,
      {
        audio: audio.buffer,
        mimetype: audio.mimetype,
        ptt: false,
      },
      { quoted: context.message },
    );
  } catch (err: unknown) {
    logger.warn({ err, chatJid: context.chatJid }, "Gagal mengirim audio unduhan");
  }
}

export async function sendExtractedAudioIfPresent(
  context: CommandContext,
  audio: ExtractedAudio | undefined,
): Promise<void> {
  if (!audio) return;
  await sleep(500);
  await sendAudioMessage(context, audio);
}

export async function sendMediaItem(
  context: CommandContext,
  item: DownloadedMediaItem,
  caption?: string,
): Promise<void> {
  if (item.mediaType === "video") {
    if (item.buffer.byteLength <= MB_100) {
      await context.socket.sendMessage(
        context.chatJid,
        {
          video: item.buffer,
          mimetype: "video/mp4",
          fileName: item.fileName,
          caption,
        },
        { quoted: context.message },
      );
    } else {
      const sizeMb = (item.buffer.byteLength / (1024 * 1024)).toFixed(1);
      const docCaption = caption
        ? `${caption}\n\n_Ukuran video (${sizeMb} MB) di atas 100 MB, dikirim sebagai dokumen video HD._`
        : `_Ukuran video (${sizeMb} MB) di atas 100 MB, dikirim sebagai dokumen video HD._`;

      await context.socket.sendMessage(
        context.chatJid,
        {
          document: item.buffer,
          mimetype: "video/mp4",
          fileName: item.fileName.endsWith(".mp4") ? item.fileName : `${item.fileName}.mp4`,
          caption: docCaption,
        },
        { quoted: context.message },
      );
    }
  } else {
    await context.socket.sendMessage(
      context.chatJid,
      {
        image: item.buffer,
        mimetype: item.mimetype,
        caption,
      },
      { quoted: context.message },
    );
  }
}

export async function sendMediaItemsWithDelay(
  context: CommandContext,
  items: readonly DownloadedMediaItem[],
  delayMs = 300,
  firstItemCaption?: string,
): Promise<void> {
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) continue;
    await sendMediaItem(context, item, i === 0 ? firstItemCaption : undefined);
    await sleep(delayMs);
  }
}
