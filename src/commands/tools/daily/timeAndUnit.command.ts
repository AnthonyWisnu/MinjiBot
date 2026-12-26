import {
  dailyUtilityService,
  parseDateDmy,
} from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiBullet, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleCountdown(context: CommandContext): Promise<void> {
  const rawDate = context.args[0];
  const target = rawDate ? parseDateDmy(rawDate) : null;
  if (!target) {
    await context.reply(
      uiUsage("COUNTDOWN ACARA", ".countdown <dd-mm-yyyy> [nama acara]", [
        ".countdown 01-01-2027 Tahun Baru",
      ]),
    );
    return;
  }
  const eventName = context.args.slice(1).join(" ").trim() || "Target Acara";
  const diffMs = target.getTime() - Date.now();
  const absDays = Math.floor(Math.abs(diffMs) / 86_400_000);
  const absHours = Math.floor((Math.abs(diffMs) % 86_400_000) / 3_600_000);
  const statusLine =
    diffMs >= 0
      ? uiBoldField("Sisa Waktu", `${String(absDays)} hari ${String(absHours)} jam lagi`)
      : uiBoldField("Sudah Berlalu", `${String(absDays)} hari ${String(absHours)} jam lalu`);

  await context.reply(
    [
      uiHeader("COUNTDOWN ACARA"),
      uiBoldField("Acara", eventName),
      uiField("Tanggal", rawDate ?? ""),
      statusLine,
    ].join("\n"),
  );
}

async function handleJamDunia(context: CommandContext): Promise<void> {
  try {
    const clocks = dailyUtilityService.getWorldClocks(context.argsText);
    const lines = clocks.map((c) => uiBullet(uiBoldField(c.label, c.timeText)));
    await context.reply([uiHeader("JAM DUNIA"), ...lines].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat jam dunia."));
  }
}

async function handleKonversi(context: CommandContext): Promise<void> {
  const val = Number.parseFloat((context.args[0] ?? "").replace(",", "."));
  const from = context.args[1];
  const to = context.args[2];
  if (!Number.isFinite(val) || !from || !to) {
    await context.reply(
      uiUsage("KONVERSI SATUAN", ".konversi <nilai> <asal> <tujuan>", [
        ".konversi 100 c f",
        ".konversi 5 km m",
        ".konversi 2 gb mb",
      ]),
    );
    return;
  }
  try {
    const res = dailyUtilityService.convertUnit(val, from, to);
    const formatted = Number.isInteger(res.result)
      ? res.result.toLocaleString("id-ID")
      : res.result.toLocaleString("id-ID", { maximumFractionDigits: 4 });
    await context.reply(
      [
        uiHeader(`KONVERSI ${res.group}`),
        `${String(val)} ${from.toLowerCase()} = *${formatted} ${to.toLowerCase()}*`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengonversi satuan."));
  }
}

export const timeAndUnitCommands: CommandDefinition[] = [
  { name: "countdown", execute: handleCountdown },
  { name: "jamdunia", execute: handleJamDunia },
  { name: "konversi", execute: handleKonversi },
];
