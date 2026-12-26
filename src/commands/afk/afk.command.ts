import { afkService } from "../../services/afk/afk.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiBoldField, uiField, uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const afkCommands: CommandDefinition[] = [
  {
    name: "afk",
    execute: handleAfk,
  },
];

async function handleAfk(context: CommandContext): Promise<void> {
  try {
    if (!context.isGroup) {
      context.markFailed?.("rejected");
      await context.reply("Perintah ini hanya dapat digunakan di dalam grup.");
      return;
    }

    const status = await afkService.setAfkStatus(
      context.chatJid,
      context.senderUserJid,
      context.argsText,
    );

    await context.reply(
      [
        uiHeader("AFK DIAKTIFKAN"),
        uiBoldField("Status", "Aktif"),
        uiField("Alasan", status.reason),
        "",
        "Panggilan dari anggota lain akan dicatat. Kirim pesan apa pun di grup untuk mematikan mode AFK.",
      ].join("\n"),
      { mentions: [] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Status AFK gagal diproses."));
  }
}
