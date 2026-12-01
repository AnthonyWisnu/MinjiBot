import type {
  CareerOverview,
  CareerShiftResult,
} from "../../../services/rpg/careerPrestige.service";
import { CAREER_MAX_LEVEL, type CareerSpec } from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatCareerOverviewMessage(sender: string, info: CareerOverview): string {
  const statusBlock = info.current
    ? [
        `│ Profesi : *${info.current.spec.title}* (Lv.${String(info.current.level)}/${String(CAREER_MAX_LEVEL)})`,
        `│ Shift   : ${String(info.current.shiftsDone)}x selesai`,
        `│ Status  : ${info.current.shiftCooldownMs > 0 ? `CD ${formatRemainingDuration(info.current.shiftCooldownMs)}` : "*Siap `.shift`!*"}`,
        ...(info.current.nextPromoteCost
          ? [`│ Promosi : ${formatCompactRupiah(info.current.nextPromoteCost)} (\`.promosi\`)`]
          : ["│ Jabatan : *MAX LEVEL*"]),
      ]
    : ["│ Profesi : _Belum bekerja_"];

  const listLines = info.catalog.map((c, idx) =>
    [
      `*${String(idx + 1)}. ${c.title}* (\`${c.id}\`)`,
      `  ├ Syarat : Min Lv.${String(c.minLevel)}`,
      `  └ Gaji   : *${formatCompactRupiah(c.basePay)}*/shift`,
    ].join("\n"),
  );

  return [
    "╭─〔 PUSAT KARIR GRUP 〕─╮",
    `│ Pemain  : ${tagOf(sender)} (Lv.${String(info.playerLevel)} | ★${String(info.prestige)})`,
    ...statusBlock,
    "╰───────────────────────╯",
    "",
    "*Daftar Lowongan Profesi:*",
    ...listLines,
    "",
    "*Perintah Cepat:*",
    "• `.lamar <kode>` | `.shift`",
    "• `.promosi` | `.resign`",
  ].join("\n");
}

export function formatCareerAppliedMessage(sender: string, spec: CareerSpec): string {
  return [
    "*── [ DITERIMA KERJA! ] ──*",
    `${tagOf(sender)} resmi bekerja sebagai *${spec.title}*!`,
    `Gaji Awal : ${formatRupiah(spec.basePay)} / shift`,
    `Bonus     : +${String(spec.baseXp)} XP | +${String(spec.basePoints)} Poin`,
    "",
    "Langsung mulai kerja dengan ketik *.shift*!",
  ].join("\n");
}

export function formatCareerShiftCaption(sender: string, res: CareerShiftResult): string {
  const debtLines =
    res.debtSeized > 0n
      ? [
          "",
          "*RAZIA DEBT COLLECTOR PINJOL!*",
          `Disita otomatis: -${formatRupiah(res.debtSeized)} (Sisa utang: ${formatRupiah(res.remainingDebt)})`,
        ]
      : [];

  return [
    "*── [ GAJI SHIFT KARIR ] ──*",
    `Pekerja : ${tagOf(sender)}`,
    `Profesi : *${res.spec.title}* (Lv.${String(res.careerLevel)})`,
    `Diterima: +${formatRupiah(res.moneyEarned)}`,
    `Bonus   : +${String(res.xpEarned)} XP | +${String(res.pointsEarned)} Poin`,
    `Dompet  : ${formatRupiah(res.currentMoney)}`,
    ...debtLines,
  ].join("\n");
}

export function formatCareerPromoteMessage(
  sender: string,
  res: { spec: CareerSpec; newLevel: number; costPaid: bigint; currentMoney: bigint },
): string {
  return [
    "*── [ PROMOSI JABATAN ] ──*",
    `${tagOf(sender)} naik pangkat di profesi *${res.spec.title}*!`,
    `Level Baru: *Lv.${String(res.newLevel)}/${String(CAREER_MAX_LEVEL)}* (+35% gaji shift)`,
    `Biaya     : -${formatRupiah(res.costPaid)}`,
    `Dompet    : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatCareerResignMessage(sender: string, prevTitle: string): string {
  return `${tagOf(sender)} resmi mengundurkan diri dari profesi *${prevTitle}*. Cari profesi baru di *.karir*!`;
}
