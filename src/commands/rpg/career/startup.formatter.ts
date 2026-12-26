import type {
  StartupDividendResult,
  StartupOverview,
  TopStartupEntry,
} from "../../../services/rpg/careerPrestige.service";
import {
  STARTUP_CORPORATE_TAX_PERCENT,
  STARTUP_CREATE_COST,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STARTUP_DIVIDEND_MAX_CYCLES,
  STARTUP_MAX_LEVEL,
  STARTUP_MIN_PLAYER_LEVEL,
  STARTUP_RECRUIT_COST,
} from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatStartupOverviewMessage(sender: string, info: StartupOverview): string {
  if (!info.startup) {
    return [
      uiHeader("STARTUP & PERUSAHAAN"),
      uiField("Founder", tagOf(sender)),
      uiField("Status", "Belum punya startup"),
      uiField("Syarat", `Min Lv.${String(STARTUP_MIN_PLAYER_LEVEL)}`),
      uiBoldField("Modal", formatCompactRupiah(STARTUP_CREATE_COST)),
      uiField("Dompet", formatCompactRupiah(info.moneyBalance)),
      "",
      uiQuickNav([".buatstartup <nama>", ".topstartup"]),
    ].join("\n");
  }

  const s = info.startup;
  const pendingCycles = s.pendingCycles ?? 0;
  const dividendStatus =
    pendingCycles > 0
      ? `*Siap .dividen* (${String(pendingCycles)}/${String(STARTUP_DIVIDEND_MAX_CYCLES)} siklus)`
      : `CD ${formatRemainingDuration(s.dividendCooldownMs)}`;
  return [
    uiHeader("DASHBOARD STARTUP"),
    uiBoldField("Nama", s.name),
    uiField("Founder", tagOf(sender)),
    uiField("Level", `Lv.${String(s.level)} / ${String(STARTUP_MAX_LEVEL)}`),
    uiField("Karyawan", `${String(s.employees)} / ${String(s.maxEmployees)} org`),
    uiBoldField("Valuasi", formatCompactRupiah(s.valuation)),
    uiField(
      "Dividen",
      `*${formatCompactRupiah(s.dividendPayout)}* / ${formatRemainingDuration(STARTUP_DIVIDEND_COOLDOWN_MS)} (tabung maks ${String(STARTUP_DIVIDEND_MAX_CYCLES)}x)`,
    ),
    uiField("Status", dividendStatus),
    ...(s.nextUpgradeCost
      ? [uiField("Upgrade", formatCompactRupiah(s.nextUpgradeCost))]
      : [uiBoldField("Upgrade", "MAX LEVEL")]),
    "",
    uiQuickNav([".dividen", ".rekruit [jml]", ".upgradestartup", ".topstartup"]),
  ].join("\n");
}

export function formatStartupCreatedMessage(
  sender: string,
  res: { name: string; costPaid: bigint; currentMoney: bigint },
): string {
  return [
    uiHeader("STARTUP RESMI BERDIRI"),
    uiField("Founder", tagOf(sender)),
    uiBoldField("Perusahaan", `${res.name} (Lv.1 · 1 Karyawan)`),
    uiField("Modal", `-${formatRupiah(res.costPaid)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    "",
    uiQuickNav([".dividen", ".rekruit", ".upgradestartup"]),
  ].join("\n");
}

export function formatStartupRecruitMessage(res: {
  startupName: string;
  added: number;
  totalEmployees: number;
  costPaid: bigint;
  currentMoney: bigint;
}): string {
  return [
    uiHeader("REKRUIT KARYAWAN"),
    uiBoldField("Perusahaan", res.startupName),
    uiField("Direkrut", `+${String(res.added)} orang (${formatCompactRupiah(STARTUP_RECRUIT_COST)}/org)`),
    uiField("Total Tim", `${String(res.totalEmployees)} karyawan`),
    uiField("Biaya", `-${formatRupiah(res.costPaid)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatStartupUpgradeMessage(res: {
  startupName: string;
  newLevel: number;
  maxEmployees: number;
  costPaid: bigint;
  currentMoney: bigint;
}): string {
  return [
    uiHeader("UPGRADE STARTUP"),
    uiBoldField("Perusahaan", res.startupName),
    uiBoldField("Level Baru", `Lv.${String(res.newLevel)} (Kapasitas ${String(res.maxEmployees)} karyawan)`),
    uiField("Biaya", `-${formatRupiah(res.costPaid)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatStartupDividendCaption(
  sender: string,
  res: StartupDividendResult,
): string {
  const debtLines =
    res.debtSeized > 0n
      ? [
          "",
          uiSection("Razia Debt Collector Pinjol"),
          `Disita: -${formatRupiah(res.debtSeized)} (Sisa utang: ${formatRupiah(res.remainingDebt)})`,
        ]
      : [];

  const cycles = res.cyclesClaimed ?? 1;
  const corporateTax = res.corporateTax ?? 0n;
  const netReceived = res.dividendNet ?? res.dividendGross;
  return [
    uiHeader("PENCAIRAN DIVIDEN"),
    uiField("Founder", tagOf(sender)),
    uiBoldField("Perusahaan", `${res.startupName} (Lv.${String(res.level)} · ${String(res.employees)} karyawan)`),
    ...(cycles > 1 ? [uiField("Siklus Tabungan", `${String(cycles)} siklus`)] : []),
    uiField("Dividen Kotor", formatRupiah(res.dividendGross)),
    ...(corporateTax > 0n
      ? [uiField(`Pajak Korporasi (${String(STARTUP_CORPORATE_TAX_PERCENT)}%)`, `-${formatRupiah(corporateTax)} (Kas Negara)`)]
      : []),
    uiBoldField("Dividen Bersih", `+${formatRupiah(netReceived)}`),
    uiField("Bonus XP", `+${String(res.xpEarned)} XP`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    ...debtLines,
  ].join("\n");
}

export function formatTopStartupMessage(rows: readonly TopStartupEntry[]): string {
  const lines = rows.map(
    (r, idx) =>
      `${String(idx + 1)}. *${r.startupName}* (Lv.${String(r.level)})\n   ${tagOf(r.userJid)} · Valuasi *${formatCompactRupiah(r.valuation)}*`,
  );
  return [
    uiHeader("TOP STARTUP GRUP", `${String(rows.length)} besar`),
    ...(lines.length > 0 ? lines : [uiBullet("Belum ada perusahaan terdaftar.")]),
  ].join("\n");
}
