import { socialDramaService } from "../../../services/fun/socialDrama.service";
import type { CommandContext } from "../../../types/command";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureDramaGroup, resolveSingleTarget, tagOf } from "./socialDramaContext";

export async function handleFaktaMember(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".fakta"))) return;
  const target = await resolveSingleTarget(context);
  const fact = socialDramaService.getMemberFact(target);
  await context.reply(
    [uiHeader("FAKTA ANGGOTA"), uiField("Anggota", tagOf(target)), "", `"${fact}"`].join("\n"),
    { mentions: [target] },
  );
}

export async function handleRamalan(context: CommandContext): Promise<void> {
  const target = context.isGroup ? await resolveSingleTarget(context) : context.senderUserJid;
  const r = socialDramaService.getDailyRamalan(target);
  await context.reply(
    [
      uiHeader("RAMALAN HARIAN"),
      uiField("Untuk", tagOf(target)),
      uiField("Rezeki", r.rezeki),
      uiField("Asmara", r.asmara),
      uiField("Karier", r.karier),
      uiBoldField("Angka Hoki", String(r.angkaHoki)),
      uiBoldField("Warna Hoki", r.warnaHoki),
    ].join("\n"),
    { mentions: [target] },
  );
}

export async function handleZodiak(context: CommandContext): Promise<void> {
  try {
    const z = socialDramaService.getZodiak(context.args[0] ?? "");
    await context.reply(
      [
        uiHeader(`ZODIAK: ${z.name}`),
        uiField("Tanggal", z.dateRange),
        uiField("Elemen", z.element),
        uiField("Sifat", z.traits),
        uiField("Cocok", z.compatibleWith),
        uiField("Warna", z.luckyColor),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membaca info zodiak."));
  }
}

export async function handleShio(context: CommandContext): Promise<void> {
  try {
    const year = Number.parseInt(context.args[0] ?? "", 10);
    const s = socialDramaService.getShio(year);
    await context.reply(
      [
        uiHeader(`SHIO TAHUN ${String(s.year)}`),
        uiBoldField("Shio", s.shio),
        uiField("Elemen", s.element),
        uiField("Karakter", s.traits),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung shio."));
  }
}

export async function handleWeton(context: CommandContext): Promise<void> {
  try {
    const w = socialDramaService.calculateWeton(context.args[0] ?? "");
    await context.reply(
      [
        uiHeader("KALKULATOR WETON"),
        uiField("Tanggal", w.dateLabel),
        uiBoldField("Weton", w.wetonLabel),
        uiField(
          "Neptu",
          `${String(w.dayNeptu)} (${w.dayName}) + ${String(w.pasaranNeptu)} (${w.pasaran}) = *${String(w.totalNeptu)}*`,
        ),
        uiField("Watak", w.watak),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung weton Jawa."));
  }
}
