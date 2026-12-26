import {
  CUSTOM_TITLE_PRICE,
  PRESET_TITLES,
  socialEconomyService,
} from "../../../services/fun/socialEconomy.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureGroup, resolveSender, tagOf } from "./socialEconomyContext";

export async function handleBeliGelar(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const title = context.argsText.trim();
    if (!title) {
      await context.reply(
        [
          uiHeader("TOKO GELAR SULTAN"),
          uiBoldField("Harga", formatCompactRupiah(CUSTOM_TITLE_PRICE)),
          "Tampil langsung di kartu *.profile* kamu.",
          "",
          uiSection("Perintah Cepat"),
          uiBullet("*.beligelar <nama gelar>*"),
          uiBullet("*.gelar* (lihat inspirasi & gelar aktif)"),
        ].join("\n"),
      );
      return;
    }

    const sender = await resolveSender(context);
    const res = await socialEconomyService.buyCustomTitle(context.chatJid, sender, title);
    await context.reply(
      [
        uiHeader("GELAR BARU AKTIF"),
        uiField("Pemilik", tagOf(sender)),
        uiBoldField("Gelar", res.title),
        uiField("Sisa Dompet", formatRupiah(res.remainingMoney)),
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
        uiHeader("GELAR SULTAN"),
        uiBoldField("Gelar", current ?? "Belum punya"),
        uiField("Harga", formatCompactRupiah(CUSTOM_TITLE_PRICE)),
        "",
        uiSection("Inspirasi Gelar"),
        ...PRESET_TITLES.map((t, i) => `${String(i + 1)}. ${t}`),
        uiQuickNav([".beligelar <nama>", ".hapusgelar"]),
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
    await context.reply("Gelar kustom di profilmu berhasil dihapus.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghapus gelar."));
  }
}
