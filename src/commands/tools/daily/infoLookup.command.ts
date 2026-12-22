import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";

function parseKursAmount(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) {
    return Number.parseFloat(cleaned.replace(/,/g, ""));
  }
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(cleaned)) {
    return Number.parseFloat(cleaned.replace(/\./g, "").replace(",", "."));
  }
  if (/^\d+,\d+$/.test(cleaned)) {
    return Number.parseFloat(cleaned.replace(",", "."));
  }
  return Number.parseFloat(cleaned);
}

async function handleKurs(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const rawAmount = context.args[0];
  const from = context.args[1];
  const to = context.args[2];
  if (!rawAmount || !from || !to) {
    await context.reply(
      "Format: .kurs <jumlah> <dari> <ke>\nContoh: .kurs 100 USD IDR atau .kurs 1000 JPY IDR",
    );
    return;
  }
  const amount = parseKursAmount(rawAmount);
  try {
    const res = await dailyUtilityService.convertCurrency(amount, from, to);
    await context.reply(
      [
        "*── [ KONVERSI KURS ] ──*",
        `${res.amount.toLocaleString("id-ID", { maximumFractionDigits: 4 })} *${res.from}* =`,
        `*${res.converted.toLocaleString("id-ID", { maximumFractionDigits: 2 })} ${res.to}*`,
        "",
        `Kurs   : 1 ${res.from} = ${res.rate.toLocaleString("id-ID", { maximumFractionDigits: 4 })} ${res.to}`,
        `Sumber : ${res.source} (${res.date})`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil kurs mata uang."));
  }
}

async function handleBerita(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const feed = await dailyUtilityService.getNews(context.args[0]);
    const lines = feed.articles.map(
      (a, idx) => `${String(idx + 1)}. *${a.title}*${a.link ? `\n   ${a.link}` : ""}`,
    );
    await context.reply(
      [
        `*── [ BERITA ${feed.category.toUpperCase()} ] ──*`,
        `_Sumber: ${feed.source}_`,
        "",
        ...lines,
        "",
        "Kategori: nasional, ekonomi, teknologi, olahraga, hiburan, internasional, antara",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil berita terkini."));
  }
}

async function handleKamusEn(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const word = context.args[0]?.trim();
  if (!word) {
    await context.reply("Format: .kamusen <kata_inggris>\nContoh: .kamusen resilience");
    return;
  }
  try {
    const res = await dailyUtilityService.lookupEnglishWord(word);
    const blocks = res.meanings.map((m, idx) => {
      const lines = [`${String(idx + 1)}. *(${m.partOfSpeech})* ${m.definition}`];
      if (m.example) lines.push(`   Contoh: _"${m.example}"_`);
      if (m.synonyms.length > 0) lines.push(`   Sinonim: ${m.synonyms.join(", ")}`);
      return lines.join("\n");
    });

    await context.reply(
      [
        `*── [ KAMUS EN: ${res.word.toUpperCase()} ] ──*`,
        `Fonetik: ${res.phonetic}`,
        "",
        ...blocks,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari arti kata Bahasa Inggris."));
  }
}

export const infoLookupCommands: CommandDefinition[] = [
  { name: "kurs", execute: handleKurs },
  { name: "berita", aliases: ["news"], execute: handleBerita },
  { name: "kamusen", aliases: ["dict"], execute: handleKamusEn },
];
