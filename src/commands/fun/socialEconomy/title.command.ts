import {
  CUSTOM_TITLE_PRICE,
  PRESET_TITLES,
  socialEconomyService,
} from "../../../services/fun/socialEconomy.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureGroup, resolveSender, tagOf } from "./socialEconomyContext";

export async function handleBeliGelar(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const title = context.argsText.trim();
    if (!title) {
      await context.reply(
        [
          "╭─〔 TOKO GELAR SULTAN 〕─╮",
          `│ Harga : *${formatCompactRupiah(CUSTOM_TITLE_PRICE)}*`,
          "│ Tampil langsung di `.profile`!",
          "╰────────────────────────╯",
          "",
          "*Perintah Cepat:*",
          "• `.beligelar <nama gelar>`",
          "• `.gelar` (lihat inspirasi & gelar aktif)",
        ].join("\n"),
      );
      return;
    }

    const sender = await resolveSender(context);
    const res = await socialEconomyService.buyCustomTitle(context.chatJid, sender, title);
    await context.reply(
      [
        "*── [ GELAR BARU AKTIF! ] ──*",
        `Pemilik : ${tagOf(sender)}`,
        `Gelar   : *${res.title}*`,
        `Sisa Dompet: ${formatRupiah(res.remainingMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli gelar."));
  }
}

export async function handleGelar(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const current = await socialEconomyService.getCurrentTitle(context.chatJid, sender);
    await context.reply(
      [
        "╭─〔 GELAR SULTAN 〕─╮",
        `│ Gelar : *${current ?? "Belum punya"}*`,
        `│ Harga : *${formatCompactRupiah(CUSTOM_TITLE_PRICE)}*`,
        "╰───────────────────╯",
        "",
        "*Inspirasi Gelar:*",
        ...PRESET_TITLES.map((t, i) => {
          const branch = i === PRESET_TITLES.length - 1 ? "└" : "├";
          return `  ${branch} ${String(i + 1)}. ${t}`;
        }),
        "",
        "*Perintah Cepat:*",
        "• `.beligelar <nama>` | `.hapusgelar`",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membaca gelar."));
  }
}

export async function handleHapusGelar(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    await socialEconomyService.clearCustomTitle(context.chatJid, sender);
    await context.reply("Gelar custom di profilmu berhasil dihapus.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghapus gelar."));
  }
}
