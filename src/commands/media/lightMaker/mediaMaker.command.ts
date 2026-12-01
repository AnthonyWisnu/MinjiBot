import { lightMakerService } from "../../../services/media/lightMaker.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { resolveMediaTarget } from "../../../utils/mediaTarget";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  BYTES_PER_MB,
  downloadLightMakerBuffer,
  ensureLightMakerAllowed,
} from "./lightMakerHelper";

async function handleWatermark(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const target = resolveMediaTarget(context, ["sticker"]);
    if (!target) {
      await context.reply(
        "Reply stiker yang ingin diubah watermark-nya.\nContoh: *.wm Pack Keren | Minji*",
      );
      return;
    }

    const raw = context.argsText.trim();
    const sep = raw.indexOf("|");
    const pack = sep >= 0 ? raw.slice(0, sep).trim() : raw;
    const author = sep >= 0 ? raw.slice(sep + 1).trim() : "";

    const inputBuffer = await downloadLightMakerBuffer(context, target, "wm-download");
    const outWebp = await lightMakerService.rewatermarkSticker(inputBuffer, pack, author);
    await context.socket.sendMessage(
      context.chatJid,
      { sticker: outWebp, isAnimated: Boolean(target.isAnimated) },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengganti watermark stiker."));
  }
}

async function handleCekReso(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const target = resolveMediaTarget(context, ["image", "sticker", "video"]);
    if (!target) {
      await context.reply("Kirim atau reply foto, stiker, atau video dengan perintah *.cekreso*.");
      return;
    }
    if (target.type !== "image" && target.type !== "sticker" && target.type !== "video") {
      await context.reply("Tipe media tidak didukung untuk .cekreso.");
      return;
    }

    const buffer = await downloadLightMakerBuffer(context, target, "cekreso-download");
    const info = await lightMakerService.inspectMediaResolution(buffer, target.type);
    const sizeLabel =
      info.sizeBytes >= BYTES_PER_MB
        ? `${(info.sizeBytes / BYTES_PER_MB).toFixed(2)} MB`
        : `${(info.sizeBytes / 1024).toFixed(1)} KB`;
    const dimLabel =
      info.width && info.height ? `${String(info.width)} x ${String(info.height)} px` : "Tidak terbaca";

    const lines = [
      "*── [ INFO RESOLUSI MEDIA ] ──*",
      `Tipe     : ${info.mediaType.toUpperCase()}`,
      `Format   : ${info.format}`,
      `Dimensi  : ${dimLabel}`,
      `Ukuran   : ${sizeLabel}`,
    ];
    if (info.durationSec !== null) {
      lines.push(`Durasi   : ${info.durationSec.toFixed(1)} detik`);
    }
    if (info.mediaType === "sticker") {
      lines.push(`Animasi  : ${info.isAnimated ? "Ya" : "Tidak"}`);
    }

    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memeriksa resolusi media."));
  }
}

async function handleResize(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const target = resolveMediaTarget(context, ["image"]);
    if (!target) {
      await context.reply(
        "Kirim atau reply gambar dengan perintah *.resize <lebar> <tinggi>*.\nContoh: *.resize 512 512*",
      );
      return;
    }

    const width = Number.parseInt(context.args[0] ?? "", 10);
    const height = Number.parseInt(context.args[1] ?? "", 10);
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      await context.reply("Format salah. Contoh: *.resize 800 600* (rentang 16 - 2048 px).");
      return;
    }

    const buffer = await downloadLightMakerBuffer(context, target, "resize-download");
    const resized = await lightMakerService.resizeImageBuffer(buffer, width, height);
    await context.socket.sendMessage(
      context.chatJid,
      {
        image: resized,
        mimetype: "image/png",
        caption: `Berhasil diubah ke *${String(width)} x ${String(height)} px*.`,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengubah ukuran gambar."));
  }
}

async function handleGetFoto(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const target = resolveMediaTarget(context, ["video"]);
    if (!target) {
      await context.reply(
        "Kirim atau reply video dengan perintah *.getfoto [detik]*.\nContoh: *.getfoto 3*",
      );
      return;
    }

    const rawSec = context.args[0]?.trim();
    const seekSeconds = rawSec ? Number.parseFloat(rawSec) : 0;
    if (Number.isNaN(seekSeconds)) {
      await context.reply("Masukkan angka detik yang valid. Contoh: *.getfoto 5*");
      return;
    }

    const videoBuffer = await downloadLightMakerBuffer(context, target, "getfoto-download");
    const frameJpg = await lightMakerService.extractVideoFrame(videoBuffer, seekSeconds);

    await context.socket.sendMessage(
      context.chatJid,
      {
        image: frameJpg,
        mimetype: "image/jpeg",
        caption: `Cuplikan frame video pada detik ke-${String(seekSeconds)}.`,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil foto dari video."));
  }
}

export const mediaMakerCommands: CommandDefinition[] = [
  { name: "wm", aliases: ["take", "steal", "swm"], execute: handleWatermark },
  { name: "cekreso", aliases: ["reso"], execute: handleCekReso },
  { name: "resize", execute: handleResize },
  { name: "getfoto", aliases: ["toframe", "ssvid"], execute: handleGetFoto },
];
