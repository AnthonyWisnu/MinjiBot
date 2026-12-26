import {
  customStickerCommandService,
  extractStickerFileSha256,
  MAX_STICKER_COMMANDS_PER_GROUP,
} from "../../services/group/customStickerCommand.service";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

async function canManageStickerCommands(context: CommandContext): Promise<boolean> {
  if (
    context.role === "SUPER_OWNER" ||
    context.role === "TENANT_OWNER" ||
    context.role === "TENANT_ADMIN"
  ) {
    return true;
  }
  return identityResolverService.isGroupAdmin(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export function createCustomStickerCommands(
  isCommandRegistered: (cmdName: string) => boolean,
): CommandDefinition[] {
  return [
    {
      name: "setcmd",
      execute: async (context) => {
        if (!context.isGroup || !context.tenantGroup) {
          context.markFailed?.("rejected");
          await context.reply("Perintah *.setcmd* hanya bisa digunakan di grup aktif.");
          return;
        }

        try {
          if (!(await canManageStickerCommands(context))) {
            context.markFailed?.("rejected");
            await context.reply("Hanya Admin Grup atau Pemilik Grup yang bisa mengatur pintasan stiker.");
            return;
          }

          const stickerHash = extractStickerFileSha256(context.quoted?.message);
          if (!stickerHash) {
            context.markFailed?.("rejected");
            await context.reply(
              uiUsage(
                "PINTASAN STIKER",
                ".setcmd <perintah> (balas stiker)",
                [".setcmd .menu", ".setcmd .daily"],
              ),
            );
            return;
          }

          const createdBy = await identityResolverService.resolveCanonicalUserJid(
            context.socket,
            context.chatJid,
            context.senderUserJid,
            context.senderAltJids,
          );

          const saved = await customStickerCommandService.setCommand({
            groupJid: context.chatJid,
            stickerHash,
            rawCommandText: context.argsText,
            createdBy,
            isCommandRegistered,
          });

          await context.reply(
            [
              uiHeader("PINTASAN STIKER AKTIF"),
              `Perintah: *${saved.commandText}*`,
              "",
              "Setiap kali anggota mengirim stiker tersebut di grup ini, bot akan otomatis menjalankan perintah di atas.",
            ].join("\n"),
          );
        } catch (error: unknown) {
          context.markFailed?.("error");
          await context.reply(formatUserSafeError(error, "Gagal menyimpan pintasan stiker."));
        }
      },
    },
    {
      name: "delcmd",
      execute: async (context) => {
        if (!context.isGroup || !context.tenantGroup) {
          context.markFailed?.("rejected");
          await context.reply("Perintah *.delcmd* hanya bisa digunakan di grup aktif.");
          return;
        }

        try {
          if (!(await canManageStickerCommands(context))) {
            context.markFailed?.("rejected");
            await context.reply("Hanya Admin Grup atau Pemilik Grup yang bisa menghapus pintasan stiker.");
            return;
          }

          const stickerHash = extractStickerFileSha256(context.quoted?.message);
          if (!stickerHash) {
            context.markFailed?.("rejected");
            await context.reply("Balas stiker yang ingin dihapus pintasannya lalu ketik *.delcmd*.");
            return;
          }

          const deleted = await customStickerCommandService.deleteCommand(
            context.chatJid,
            stickerHash,
          );

          if (!deleted) {
            context.markFailed?.("rejected");
            await context.reply("Stiker tersebut belum terdaftar sebagai pintasan di grup ini.");
            return;
          }

          await context.reply("Pintasan stiker berhasil dihapus.");
        } catch (error: unknown) {
          context.markFailed?.("error");
          await context.reply(formatUserSafeError(error, "Gagal menghapus pintasan stiker."));
        }
      },
    },
    {
      name: "listcmd",
      execute: async (context) => {
        if (!context.isGroup || !context.tenantGroup) {
          context.markFailed?.("rejected");
          await context.reply("Perintah *.listcmd* hanya bisa digunakan di grup aktif.");
          return;
        }

        try {
          const rows = await customStickerCommandService.listCommands(context.chatJid);
          if (rows.length === 0) {
            await context.reply(
              [
                uiHeader("DAFTAR PINTASAN STIKER"),
                "Belum ada pintasan stiker di grup ini.",
                "Admin dapat menambahkan dengan membalas stiker lalu ketik *.setcmd .menu*.",
              ].join("\n"),
            );
            return;
          }

          const lines = rows.map(
            (row, idx) => `${String(idx + 1)}. *${row.commandText}*`,
          );

          await context.reply(
            [
              uiHeader("DAFTAR PINTASAN STIKER"),
              `Terpakai: *${String(rows.length)} / ${String(MAX_STICKER_COMMANDS_PER_GROUP)} slot*`,
              "",
              ...lines,
            ].join("\n"),
          );
        } catch (error: unknown) {
          context.markFailed?.("error");
          await context.reply(formatUserSafeError(error, "Gagal membaca daftar pintasan stiker."));
        }
      },
    },
  ];
}
