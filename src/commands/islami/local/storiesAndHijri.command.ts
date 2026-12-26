import { islamiLocalService } from "../../../services/islami/islamiLocal.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleHadits(context: CommandContext): Promise<void> {
  try {
    const item = islamiLocalService.getHadits(context.argsText);
    await context.reply(
      [
        uiHeader(`HADITS PILIHAN #${String(item.number)}`),
        uiBoldField("Tema", item.topic),
        uiField("Perawi", item.narrator),
        "",
        `"${item.text}"`,
        "",
        "_Ketik *.hadits* atau *.hadits <1-15>* untuk membaca hadits lainnya._",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat hadits pilihan."));
  }
}

async function handleKisahNabi(context: CommandContext): Promise<void> {
  try {
    const res = islamiLocalService.getKisahNabi(context.argsText);
    if (res.mode === "list" && res.list) {
      const lines = res.list.map((k, idx) => `${String(idx + 1)}. *${k.id}* - ${k.name}`);
      await context.reply(
        [
          uiHeader("KISAH TELADAN NABI"),
          ...lines,
          "",
          "Baca kisah: *.kisahnabi <nama>* (contoh: *.kisahnabi yusuf*)",
        ].join("\n"),
      );
      return;
    }

    const item = res.item;
    if (!item) return;
    await context.reply(
      [
        uiHeader(item.name.toUpperCase()),
        `_${item.title}_`,
        "",
        item.summary,
        "",
        uiField("Hikmah", item.lesson),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil kisah nabi."));
  }
}

async function handleKalenderHijriah(context: CommandContext): Promise<void> {
  try {
    const rawDate = context.args[0]?.trim();
    let targetDate = new Date();
    if (rawDate) {
      const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(rawDate);
      if (!match) {
        await context.reply(
          uiUsage("KALENDER HIJRIAH", ".kalenderhijriah [dd-mm-yyyy]", [
            ".kalenderhijriah",
            ".kalenderhijriah 17-08-1945",
          ]),
        );
        return;
      }
      const day = Number.parseInt(match[1] ?? "1", 10);
      const month = Number.parseInt(match[2] ?? "1", 10);
      const year = Number.parseInt(match[3] ?? "2026", 10);
      targetDate = new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
      if (
        Number.isNaN(targetDate.getTime()) ||
        targetDate.getUTCDate() !== day ||
        targetDate.getUTCMonth() !== month - 1
      ) {
        await context.reply("Tanggal yang kamu masukkan tidak valid.");
        return;
      }
    }

    const info = islamiLocalService.getHijriDate(targetDate);
    const lines = [
      uiHeader("KALENDER HIJRIAH"),
      uiField("Masehi", info.gregorianLabel),
      uiBoldField("Hijriah", info.hijriLabel),
    ];
    if (info.specialNote) {
      lines.push(uiBoldField("Catatan", info.specialNote));
    }
    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung kalender Hijriah."));
  }
}

export const storiesAndHijriCommands: CommandDefinition[] = [
  { name: "hadits", aliases: ["hadis"], execute: handleHadits },
  { name: "kisahnabi", execute: handleKisahNabi },
  { name: "kalenderhijriah", aliases: ["hijriah"], execute: handleKalenderHijriah },
];
