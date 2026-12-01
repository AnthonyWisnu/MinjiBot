import { sambungKataService } from "../../../services/game/sambungKata.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { resolveSender } from "./sambungUndercover.helpers";

export async function handleSambungKata(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Game .sambungkata hanya bisa dimainkan di grup aktif.");
    return;
  }

  try {
    const arg = context.argsText.trim();
    const lower = arg.toLowerCase();

    if (lower === "stop" || lower === "batal" || lower === "nyerah") {
      sambungKataService.stopGame(context.chatJid);
      await context.reply("Sesi Sambung Kata dihentikan.");
      return;
    }

    const active = sambungKataService.getSession(context.chatJid);
    if (active && arg.length > 0) {
      const sender = await resolveSender(context);
      const res = await sambungKataService.submitWord(context.chatJid, sender, arg);
      if (res.text) {
        const sent = await context.socket.sendMessage(
          context.chatJid,
          { text: res.text, mentions: res.mentions },
          { quoted: context.message },
        );
        if (sent?.key.id && !res.finished) {
          sambungKataService.setMessageId(context.chatJid, sent.key.id);
        }
      }
      return;
    }

    const started = sambungKataService.startGame(context.chatJid);
    const sent = await context.socket.sendMessage(
      context.chatJid,
      { text: started.text },
      { quoted: context.message },
    );
    if (sent?.key.id) {
      sambungKataService.setMessageId(context.chatJid, sent.key.id);
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses Sambung Kata."));
  }
}
