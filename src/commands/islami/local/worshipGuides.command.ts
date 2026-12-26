import { islamiLocalService } from "../../../services/islami/islamiLocal.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleDoaHarian(context: CommandContext): Promise<void> {
  try {
    const res = islamiLocalService.getDoa(context.argsText);
    if (res.mode === "list" && res.list) {
      const lines = res.list.map((d, idx) => `${String(idx + 1)}. *${d.id}* - ${d.title}`);
      await context.reply(
        [
          uiHeader("DAFTAR DOA HARIAN"),
          ...lines,
          "",
          "Baca doa: *.doaharian <kode>* (contoh: *.doaharian tidur*)",
        ].join("\n"),
      );
      return;
    }

    const item = res.item;
    if (!item) return;
    await context.reply(
      [
        uiHeader(item.title.toUpperCase()),
        item.arabic,
        "",
        `_${item.latin}_`,
        "",
        `Artinya: "${item.meaning}"`,
        "",
        "_Ketik *.doaharian list* untuk melihat semua doa._",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil doa harian."));
  }
}

async function handleNiatShalat(context: CommandContext): Promise<void> {
  try {
    const res = islamiLocalService.getNiatShalat(context.argsText);
    if (res.mode === "list" && res.list) {
      const lines = res.list.map(
        (n, idx) => `${String(idx + 1)}. *${n.id}* - ${n.title} (${n.rakaat})`,
      );
      await context.reply(
        [
          uiHeader("NIAT SHALAT"),
          ...lines,
          "",
          "Baca lengkap: *.niatshalat <waktu>* (contoh: *.niatshalat subuh*)",
        ].join("\n"),
      );
      return;
    }

    const item = res.item;
    if (!item) return;
    await context.reply(
      [
        uiHeader(item.title.toUpperCase()),
        uiField("Jumlah", item.rakaat),
        "",
        item.arabic,
        "",
        `_${item.latin}_`,
        "",
        `Artinya: "${item.meaning}"`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil niat shalat."));
  }
}

async function handleDzikir(context: CommandContext): Promise<void> {
  const list = islamiLocalService.getDzikir();
  const blocks = list.map((d, idx) =>
    [
      `${String(idx + 1)}. *${d.title}* (${d.count})`,
      d.arabic,
      `_${d.latin}_`,
      `Arti: ${d.meaning}`,
    ].join("\n"),
  );

  await context.reply(
    [uiHeader("PANDUAN DZIKIR"), ...blocks.flatMap((b) => [b, ""])].join("\n").trim(),
  );
}

export const worshipGuidesCommands: CommandDefinition[] = [
  { name: "doaharian", aliases: ["doa"], execute: handleDoaHarian },
  { name: "niatshalat", aliases: ["niat"], execute: handleNiatShalat },
  { name: "dzikir", aliases: ["zikir"], execute: handleDzikir },
];
