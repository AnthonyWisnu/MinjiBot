import { AppUserError } from "../../../errors/appUserError";
import {
  baileysNativeService,
  parseEphemeralDurationSeconds,
} from "../../../services/group/baileysNative.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { resolveImageMediaTarget } from "../../../utils/mediaTarget";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureGroupAdminAndBotAdmin } from "./nativeContext";

const MAX_GROUP_PHOTO_BYTES = 5 * 1024 * 1024;

async function handleSetNamaGrup(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;
  const newSubject = context.argsText.trim();
  if (!newSubject || newSubject.length > 100) {
    await context.reply(
      "Masukkan nama grup baru (1-100 karakter).\nContoh: *.setnamagrup Tongkrongan Sultan*",
    );
    return;
  }

  try {
    await context.socket.groupUpdateSubject(context.chatJid, newSubject);
    await context.reply(`Nama grup berhasil diubah menjadi: *${newSubject}*`);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengubah nama grup."));
  }
}

async function handleSetDeskripsiGrup(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;
  const rawDesc = context.argsText.trim();
  if (!rawDesc) {
    await context.reply(
      "Masukkan deskripsi grup baru (atau ketik *.setdeskripsigrup hapus* untuk mengosongkan).",
    );
    return;
  }
  if (rawDesc.length > 2048) {
    await context.reply("Deskripsi grup terlalu panjang (maksimal 2048 karakter).");
    return;
  }

  const clear = rawDesc.toLowerCase() === "hapus" || rawDesc.toLowerCase() === "clear";
  try {
    await context.socket.groupUpdateDescription(context.chatJid, clear ? "" : rawDesc);
    await context.reply(
      clear ? "Deskripsi grup berhasil dikosongkan." : "Deskripsi grup berhasil diperbarui.",
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memperbarui deskripsi grup."));
  }
}

async function handleSetPpGrup(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;
  const target = resolveImageMediaTarget(context);
  if (!target) {
    await context.reply(
      "Kirim atau reply sebuah foto dengan perintah *.setppgrup* untuk mengganti ikon grup.",
    );
    return;
  }
  if (target.fileLength && target.fileLength > MAX_GROUP_PHOTO_BYTES) {
    await context.reply("Ukuran foto terlalu besar (maksimal 5 MB).");
    return;
  }

  try {
    const rawBuffer = await downloadBoundedMediaBuffer(target.message, MAX_GROUP_PHOTO_BYTES, {
      errorMessage: "Ukuran foto terlalu besar (maksimal 5 MB).",
    });
    if (rawBuffer.byteLength === 0) {
      throw new AppUserError("Gagal mengunduh foto dari WhatsApp.");
    }
    const normalized = await baileysNativeService.normalizeGroupPhotoBuffer(rawBuffer);
    await context.socket.updateProfilePicture(context.chatJid, normalized);
    await context.reply("Foto profil (ikon) grup berhasil diperbarui.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengganti foto profil grup."));
  }
}

async function handleRevokeLink(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;

  try {
    await context.socket.groupRevokeInvite(context.chatJid);
    await context.reply(
      "Tautan undangan grup lama berhasil dicabut (reset)! Link undangan lama tidak lagi berlaku.",
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mereset link undangan grup."));
  }
}

async function handlePesanSementara(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;

  try {
    const seconds = parseEphemeralDurationSeconds(context.args[0]);
    await context.socket.groupToggleEphemeral(context.chatJid, seconds);
    const label =
      seconds === 0
        ? "NONAKTIF (Off)"
        : seconds === 86400
          ? "24 Jam"
          : seconds === 604800
            ? "7 Hari"
            : "90 Hari";
    await context.reply(
      `Pengaturan Pesan Sementara (Disappearing Messages) diatur ke: *${label}*.`,
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengubah pengaturan pesan sementara grup."));
  }
}

export const nativeGroupSettingsCommands: CommandDefinition[] = [
  { name: "setnamagrup", aliases: ["setsubject", "gantinamagrup"], execute: handleSetNamaGrup },
  {
    name: "setdeskripsigrup",
    aliases: ["setdesc", "gantideskripsi"],
    execute: handleSetDeskripsiGrup,
  },
  { name: "setppgrup", aliases: ["setgrouppp", "gantippgrup"], execute: handleSetPpGrup },
  { name: "revokelink", aliases: ["resetlink", "gantilink"], execute: handleRevokeLink },
  {
    name: "pesansementara",
    aliases: ["disappearing", "ephemeral"],
    execute: handlePesanSementara,
  },
];
