import {
  dailyUtilityService,
  parseDateDmy,
} from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah, parseBigIntAmountOrAll } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleHitungUmur(context: CommandContext): Promise<void> {
  const raw = context.args[0];
  const birth = raw ? parseDateDmy(raw) : null;
  if (!birth) {
    await context.reply(uiUsage("KALKULATOR UMUR", ".hitungumur <dd-mm-yyyy>", [".hitungumur 17-08-2000"]));
    return;
  }
  try {
    const res = dailyUtilityService.calculateAge(birth);
    await context.reply(
      [
        uiHeader("KALKULATOR UMUR"),
        uiField("Lahir", `${res.birthWeekday}, ${raw ?? ""}`),
        uiBoldField("Umur", `${String(res.years)} tahun, ${String(res.months)} bulan, ${String(res.days)} hari`),
        uiField("Total", `${res.totalDaysLived.toLocaleString("id-ID")} hari hidup`),
        uiField("Ulang Tahun", `${String(res.daysUntilNextBirthday)} hari lagi`),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung umur."));
  }
}

async function handleBmi(context: CommandContext): Promise<void> {
  const w = Number.parseFloat((context.args[0] ?? "").replace(",", "."));
  const h = Number.parseFloat((context.args[1] ?? "").replace(",", "."));
  if (!Number.isFinite(w) || !Number.isFinite(h)) {
    await context.reply(uiUsage("KALKULATOR BMI", ".bmi <berat_kg> <tinggi_cm>", [".bmi 65 170"]));
    return;
  }
  try {
    const res = dailyUtilityService.calculateBmi(w, h);
    await context.reply(
      [
        uiHeader("KALKULATOR BMI"),
        uiField("Data", `${String(w)} kg · ${String(h)} cm`),
        uiBoldField("BMI", res.bmi.toFixed(1)),
        uiBoldField("Status", res.category),
        uiField("Berat Ideal", `${res.idealMinKg.toFixed(1)} kg - ${res.idealMaxKg.toFixed(1)} kg`),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung BMI."));
  }
}

async function handleDiskon(context: CommandContext): Promise<void> {
  const parsedPrice = parseBigIntAmountOrAll(context.args[0]);
  const pct = Number.parseFloat((context.args[1] ?? "").replace("%", "").replace(",", "."));
  if (!parsedPrice || parsedPrice === "all" || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    await context.reply(uiUsage("HITUNG DISKON", ".diskon <harga> <persen>", [".diskon 250k 30"]));
    return;
  }
  const discount = (parsedPrice * BigInt(Math.round(pct * 100))) / 10_000n;
  const finalPrice = parsedPrice - discount;
  await context.reply(
    [
      uiHeader("HITUNG DISKON"),
      uiField("Harga Awal", formatRupiah(parsedPrice)),
      uiField("Diskon", `${String(pct)}% (-${formatRupiah(discount)})`),
      uiBoldField("Harga Akhir", formatRupiah(finalPrice)),
    ].join("\n"),
  );
}

async function handleSplitBill(context: CommandContext): Promise<void> {
  const total = parseBigIntAmountOrAll(context.args[0]);
  const people = Number.parseInt(context.args[1] ?? "", 10);
  const taxPct = context.args[2]
    ? Number.parseFloat(context.args[2].replace("%", "").replace(",", "."))
    : 0;

  if (
    !total ||
    total === "all" ||
    !Number.isInteger(people) ||
    people < 1 ||
    people > 500 ||
    !Number.isFinite(taxPct) ||
    taxPct < 0 ||
    taxPct > 100
  ) {
    await context.reply(
      uiUsage("SPLIT BILL PATUNGAN", ".splitbill <total> <jumlah_orang> [pajak%]", [
        ".splitbill 350k 5 11",
      ]),
    );
    return;
  }

  const taxAmount = (total * BigInt(Math.round(taxPct * 100))) / 10_000n;
  const grandTotal = total + taxAmount;
  const perPerson = grandTotal / BigInt(people);
  await context.reply(
    [
      uiHeader("SPLIT BILL PATUNGAN"),
      uiField("Subtotal", formatRupiah(total)),
      ...(taxPct > 0 ? [uiField("Pajak/PB1", `${String(taxPct)}% (+${formatRupiah(taxAmount)})`)] : []),
      uiField("Total Akhir", formatRupiah(grandTotal)),
      uiField("Peserta", `${String(people)} orang`),
      uiBoldField("Per Orang", formatRupiah(perPerson)),
    ].join("\n"),
  );
}

export const financeHealthCommands: CommandDefinition[] = [
  { name: "hitungumur", aliases: ["umur"], execute: handleHitungUmur },
  { name: "bmi", execute: handleBmi },
  { name: "diskon", execute: handleDiskon },
  { name: "splitbill", execute: handleSplitBill },
];
