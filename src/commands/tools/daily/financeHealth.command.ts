import {
  dailyUtilityService,
  parseDateDmy,
} from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah, parseBigIntAmountOrAll } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleHitungUmur(context: CommandContext): Promise<void> {
  const raw = context.args[0];
  const birth = raw ? parseDateDmy(raw) : null;
  if (!birth) {
    await context.reply("Format: .hitungumur <dd-mm-yyyy>\nContoh: .hitungumur 17-08-2000");
    return;
  }
  try {
    const res = dailyUtilityService.calculateAge(birth);
    await context.reply(
      [
        "*── [ KALKULATOR UMUR ] ──*",
        `Lahir  : ${res.birthWeekday}, ${raw ?? ""}`,
        `Umur   : *${String(res.years)} tahun, ${String(res.months)} bulan, ${String(res.days)} hari*`,
        `Total  : ${res.totalDaysLived.toLocaleString("id-ID")} hari hidup`,
        `Ultah  : ${String(res.daysUntilNextBirthday)} hari lagi`,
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
    await context.reply("Format: .bmi <berat_kg> <tinggi_cm>\nContoh: .bmi 65 170");
    return;
  }
  try {
    const res = dailyUtilityService.calculateBmi(w, h);
    await context.reply(
      [
        "*── [ KALKULATOR BMI ] ──*",
        `Berat  : ${String(w)} kg | Tinggi: ${String(h)} cm`,
        `BMI    : *${res.bmi.toFixed(1)}*`,
        `Status : *${res.category}*`,
        `Ideal  : ${res.idealMinKg.toFixed(1)} kg - ${res.idealMaxKg.toFixed(1)} kg`,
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
    await context.reply("Format: .diskon <harga> <persen>\nContoh: .diskon 250k 30");
    return;
  }
  const discount = (parsedPrice * BigInt(Math.round(pct * 100))) / 10_000n;
  const finalPrice = parsedPrice - discount;
  await context.reply(
    [
      "*── [ HITUNG DISKON ] ──*",
      `Harga Awal : ${formatRupiah(parsedPrice)}`,
      `Diskon     : ${String(pct)}% (-${formatRupiah(discount)})`,
      `Harga Akhir: *${formatRupiah(finalPrice)}*`,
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
      "Format: .splitbill <total> <jumlah_orang> [pajak%]\nContoh: .splitbill 350k 5 11",
    );
    return;
  }

  const taxAmount = (total * BigInt(Math.round(taxPct * 100))) / 10_000n;
  const grandTotal = total + taxAmount;
  const perPerson = grandTotal / BigInt(people);
  await context.reply(
    [
      "*── [ SPLIT BILL PATUNGAN ] ──*",
      `Subtotal  : ${formatRupiah(total)}`,
      ...(taxPct > 0 ? [`Pajak/PB1 : ${String(taxPct)}% (+${formatRupiah(taxAmount)})`] : []),
      `GrandTotal: ${formatRupiah(grandTotal)}`,
      `Peserta   : ${String(people)} orang`,
      `Per Orang : *${formatRupiah(perPerson)}*`,
    ].join("\n"),
  );
}

export const financeHealthCommands: CommandDefinition[] = [
  { name: "hitungumur", aliases: ["umur"], execute: handleHitungUmur },
  { name: "bmi", execute: handleBmi },
  { name: "diskon", execute: handleDiskon },
  { name: "splitbill", execute: handleSplitBill },
];
