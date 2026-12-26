import { islamiService } from "../../services/islami/islami.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { ensureMediaCommandAllowed } from "../../utils/dmAccess";
import { uiBullet, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

async function handleAlQuran(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const surahArg = context.args[0]?.trim();
    if (!surahArg) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage(
          "AL-QURAN",
          ".alquran <surah> [ayat]",
          [
            ".alquran 1 (Al-Fatihah ayat 1-3)",
            ".alquran 2 255 (Ayat Kursi)",
            ".alquran yasin 1-5 (Maks 5 ayat)",
          ],
        ),
      );
      return;
    }

    let surahInput = surahArg;
    let ayatSpec = context.args[1];
    if (context.args.length >= 3) {
      const last = context.args[context.args.length - 1] ?? "";
      if (/^\d+(?:-\d+)?$/.test(last)) {
        surahInput = context.args.slice(0, -1).join(" ");
        ayatSpec = last;
      } else {
        surahInput = context.args.join(" ");
        ayatSpec = undefined;
      }
    } else if (context.args.length === 2 && ayatSpec && !/^\d+(?:-\d+)?$/.test(ayatSpec)) {
      surahInput = context.args.join(" ");
      ayatSpec = undefined;
    }

    const res = await islamiService.getAlQuran(surahInput, ayatSpec);
    const blocks = res.ayatList.map((a) =>
      [
        `*Ayat ${String(a.nomorAyat)}:*`,
        a.teksArab,
        `_${a.teksLatin}_`,
        `Artinya: "${a.teksIndonesia}"`,
      ].join("\n"),
    );

    await context.reply(
      [
        uiHeader(`${res.surahNameLatin.toUpperCase()} (${String(res.surahNumber)})`),
        `${res.surahNameArabic} · ${res.meaning}`,
        `Turun: ${res.revelation} · Total: *${String(res.totalAyat)} ayat*`,
        "",
        ...blocks.flatMap((b) => [b, ""]),
        "_Sumber: Kemenag RI_",
      ]
        .join("\n")
        .trim(),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil ayat Al-Quran."));
  }
}

async function handleJadwalShalat(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const city = context.argsText.trim();
    if (!city) {
      context.markFailed?.("rejected");
      await context.reply(uiUsage("JADWAL SHALAT", ".jadwalshalat <kota>", [".jadwalshalat bandung"]));
      return;
    }

    const jadwal = await islamiService.getJadwalShalat(city);
    await context.reply(
      [
        uiHeader("JADWAL SHALAT"),
        `Kota: *${jadwal.lokasi}*`,
        `Daerah: ${jadwal.daerah}`,
        `Tanggal: ${jadwal.tanggal}`,
        "",
        uiBullet(`Imsak: *${jadwal.imsak}*`),
        uiBullet(`Subuh: *${jadwal.subuh}*`),
        uiBullet(`Terbit: *${jadwal.terbit}*`),
        uiBullet(`Dhuha: *${jadwal.dhuha}*`),
        uiBullet(`Dzuhur: *${jadwal.dzuhur}*`),
        uiBullet(`Ashar: *${jadwal.ashar}*`),
        uiBullet(`Maghrib: *${jadwal.maghrib}*`),
        uiBullet(`Isya: *${jadwal.isya}*`),
        "",
        "_Sumber: Kemenag RI_",
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil jadwal shalat."));
  }
}

async function handleAsmaulHusna(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const arg0 = (context.args[0] ?? "").trim().toLowerCase();

    if (arg0 === "list" || arg0 === "daftar") {
      const page = Number.parseInt(context.args[1] ?? "1", 10);
      const data = islamiService.getAsmaulHusnaPage(Number.isNaN(page) ? 1 : page);
      const lines = data.items.map(
        (item) => `${String(item.number)}. *${item.latin}* (${item.arabic})\n   ${item.meaning}`,
      );
      await context.reply(
        [
          uiHeader(`ASMAUL HUSNA (${String(data.page)}/${String(data.totalPages)})`),
          ...lines,
          "",
          "_Halaman lain: *.asmaulhusna list 2* · Detail: *.asmaulhusna <1-99>*_",
        ].join("\n"),
      );
      return;
    }

    const item =
      arg0 && /^\d+$/.test(arg0)
        ? islamiService.getAsmaulHusnaByNumber(Number.parseInt(arg0, 10))
        : islamiService.getRandomAsmaulHusna();

    await context.reply(
      [
        uiHeader("ASMAUL HUSNA"),
        `Nomor: *#${String(item.number)} / 99*`,
        `Arab: ${item.arabic}`,
        `Latin: *${item.latin}*`,
        `Arti: ${item.meaning}`,
        "",
        "_Cek lain: *.asmaulhusna <1-99>* · Daftar: *.asmaulhusna list 1*_",
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal menampilkan Asmaul Husna."));
  }
}

async function handleAyatKursi(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const data = islamiService.getAyatKursi();
  await context.reply(
    [
      uiHeader("AYAT KURSI"),
      `${data.surah} Ayat ${String(data.ayatNumber)}`,
      "",
      data.arabic,
      "",
      `_${data.latin}_`,
      "",
      `*Artinya:*\n"${data.translation}"`,
    ].join("\n"),
  );
}

export const islamiCommands: CommandDefinition[] = [
  { name: "alquran", aliases: ["quran", "surat"], execute: handleAlQuran },
  { name: "jadwalshalat", aliases: ["sholat", "shalat"], execute: handleJadwalShalat },
  { name: "asmaulhusna", aliases: ["asmaul"], execute: handleAsmaulHusna },
  { name: "ayatkursi", execute: handleAyatKursi },
];
