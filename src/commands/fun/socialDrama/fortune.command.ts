import { socialDramaService } from "../../../services/fun/socialDrama.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureDramaGroup, resolveSingleTarget, tagOf } from "./socialDramaContext";

export async function handleFaktaMember(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".fakta"))) return;
  const target = await resolveSingleTarget(context);
  const fact = socialDramaService.getMemberFact(target);
  await context.reply(
    ["*── [ FAKTA MEMBER ] ──*", `Target: ${tagOf(target)}`, "", `"${fact}"`].join("\n"),
    { mentions: [target] },
  );
}

export async function handleRamalan(context: CommandContext): Promise<void> {
  const target = context.isGroup ? await resolveSingleTarget(context) : context.senderUserJid;
  const r = socialDramaService.getDailyRamalan(target);
  await context.reply(
    [
      "*── [ RAMALAN HARIAN ] ──*",
      `Untuk      : ${tagOf(target)}`,
      `Rezeki     : ${r.rezeki}`,
      `Asmara     : ${r.asmara}`,
      `Karier     : ${r.karier}`,
      `Angka Hoki : *${String(r.angkaHoki)}*`,
      `Warna Hoki : *${r.warnaHoki}*`,
    ].join("\n"),
    { mentions: [target] },
  );
}

export async function handleZodiak(context: CommandContext): Promise<void> {
  try {
    const z = socialDramaService.getZodiak(context.args[0] ?? "");
    await context.reply(
      [
        `*── [ ZODIAK: ${z.name.toUpperCase()} ] ──*`,
        `Tanggal : ${z.dateRange}`,
        `Elemen  : ${z.element}`,
        `Sifat   : ${z.traits}`,
        `Cocok   : ${z.compatibleWith}`,
        `Warna   : ${z.luckyColor}`,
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
        `*── [ SHIO TAHUN ${String(s.year)} ] ──*`,
        `Shio    : *${s.shio}*`,
        `Elemen  : ${s.element}`,
        `Karakter: ${s.traits}`,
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
        "*── [ KALKULATOR WETON ] ──*",
        `Tanggal : ${w.dateLabel}`,
        `Weton   : *${w.wetonLabel}*`,
        `Neptu   : ${String(w.dayNeptu)} (${w.dayName}) + ${String(w.pasaranNeptu)} (${w.pasaran}) = *${String(w.totalNeptu)}*`,
        `Watak   : ${w.watak}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung weton Jawa."));
  }
}
