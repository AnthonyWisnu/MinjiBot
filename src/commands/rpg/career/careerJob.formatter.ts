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
import { uiBoldField, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatCareerOverviewMessage(sender: string, info: CareerOverview): string {
  const statusBlock = info.current
    ? [
        uiBoldField("Profesi", `${info.current.spec.title} (Lv.${String(info.current.level)}/${String(CAREER_MAX_LEVEL)})`),
        uiField("Shift", `${String(info.current.shiftsDone)}x selesai`),
        uiField(
          "Status",
          info.current.shiftCooldownMs > 0
            ? `CD ${formatRemainingDuration(info.current.shiftCooldownMs)}`
            : "*Siap .shift*",
        ),
        ...(info.current.nextPromoteCost
          ? [
              uiField(
                "Promosi",
                `${formatCompactRupiah(info.current.nextPromoteCost)}${info.current.requiredShiftsForPromote ? ` (min ${String(info.current.requiredShiftsForPromote)} shift)` : ""} · .promosi`,
              ),
            ]
          : [uiBoldField("Jabatan", "MAX LEVEL")]),
      ]
    : [uiField("Profesi", "_Belum bekerja_")];

  const listLines = info.catalog.map((c, idx) =>
    [
      `• *${String(idx + 1)}. ${c.title}* (${c.id})`,
      `  • Syarat: Min Lv.${String(c.minLevel)} · Gaji: *${formatCompactRupiah(c.basePay)}*/shift`,
    ].join("\n"),
  );

  return [
    uiHeader("PUSAT KARIR GRUP"),
    uiField("Pemain", `${tagOf(sender)} (Lv.${String(info.playerLevel)} · Prestige ${String(info.prestige)})`),
    ...statusBlock,
    uiDivider(),
    uiSection("Daftar Lowongan Profesi"),
    listLines.join("\n\n"),
    uiQuickNav([".lamar <kode>", ".shift", ".promosi", ".resign"]),
  ].join("\n");
}

export function formatCareerAppliedMessage(sender: string, spec: CareerSpec): string {
  return [
    uiHeader("DITERIMA KERJA"),
    `${tagOf(sender)} resmi bekerja sebagai *${spec.title}*.`,
    uiField("Gaji Awal", `${formatRupiah(spec.basePay)} / shift`),
    uiField("Bonus", `+${String(spec.baseXp)} XP | +${String(spec.basePoints)} Poin`),
    "",
    uiQuickNav([".shift", ".karir"]),
  ].join("\n");
}

export function formatCareerShiftCaption(sender: string, res: CareerShiftResult): string {
  const debtLines =
    res.debtSeized > 0n
      ? [
          "",
          uiSection("RAZIA DEBT COLLECTOR PINJOL"),
          `Disita otomatis: -${formatRupiah(res.debtSeized)} (Sisa utang: ${formatRupiah(res.remainingDebt)})`,
        ]
      : [];

  return [
    uiHeader("GAJI SHIFT KARIR"),
    uiField("Pekerja", tagOf(sender)),
    uiBoldField("Profesi", `${res.spec.title} (Lv.${String(res.careerLevel)})`),
    uiField("Diterima", `+${formatRupiah(res.moneyEarned)}`),
    uiField("Bonus", `+${String(res.xpEarned)} XP | +${String(res.pointsEarned)} Poin`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    ...debtLines,
  ].join("\n");
}

export function formatCareerPromoteMessage(
  sender: string,
  res: { spec: CareerSpec; newLevel: number; costPaid: bigint; currentMoney: bigint },
): string {
  return [
    uiHeader("PROMOSI JABATAN"),
    `${tagOf(sender)} naik pangkat di profesi *${res.spec.title}*.`,
    uiBoldField("Level Baru", `Lv.${String(res.newLevel)}/${String(CAREER_MAX_LEVEL)} (+15% gaji shift)`),
    uiField("Biaya", `-${formatRupiah(res.costPaid)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatCareerResignMessage(sender: string, prevTitle: string): string {
  return `${tagOf(sender)} resmi mengundurkan diri dari profesi *${prevTitle}*. Cari profesi baru di .karir.`;
}
