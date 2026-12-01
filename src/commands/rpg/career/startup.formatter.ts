import type {
  StartupDividendResult,
  StartupOverview,
  TopStartupEntry,
} from "../../../services/rpg/careerPrestige.service";
import {
  STARTUP_CREATE_COST,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STARTUP_MIN_PLAYER_LEVEL,
  STARTUP_RECRUIT_COST,
} from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatStartupOverviewMessage(sender: string, info: StartupOverview): string {
  if (!info.startup) {
    return [
      "╭─〔 STARTUP & PERUSAHAAN 〕─╮",
      `│ Founder : ${tagOf(sender)}`,
      "│ Status  : Belum punya startup",
      `│ Syarat  : Min Lv.${String(STARTUP_MIN_PLAYER_LEVEL)}`,
      `│ Modal   : *${formatCompactRupiah(STARTUP_CREATE_COST)}*`,
      `│ Dompet  : ${formatCompactRupiah(info.moneyBalance)}`,
      "╰───────────────────────────╯",
      "",
      "*Perintah Cepat:*",
      "• `.buatstartup <nama>`",
      "• `.topstartup` (peringkat valuasi)",
    ].join("\n");
  }

  const s = info.startup;
  return [
    "╭─〔 DASHBOARD STARTUP 〕─╮",
    `│ Nama     : *${s.name}*`,
    `│ Founder  : ${tagOf(sender)}`,
    `│ Level    : Lv.${String(s.level)} / 10`,
    `│ Karyawan : ${String(s.employees)} / ${String(s.maxEmployees)} org`,
    `│ Valuasi  : *${formatCompactRupiah(s.valuation)}*`,
    `│ Dividen  : *${formatCompactRupiah(s.dividendPayout)}* / ${formatRemainingDuration(STARTUP_DIVIDEND_COOLDOWN_MS)}`,
    `│ Status   : ${s.dividendCooldownMs > 0 ? `CD ${formatRemainingDuration(s.dividendCooldownMs)}` : "*Siap `.dividen`!*"}`,
    ...(s.nextUpgradeCost
      ? [`│ Upgrade  : ${formatCompactRupiah(s.nextUpgradeCost)}`]
      : ["│ Upgrade  : *MAX LEVEL*"]),
    "╰────────────────────────╯",
    "",
    "*Perintah Cepat:*",
    "• `.dividen` | `.rekruit [jml]`",
    "• `.upgradestartup` | `.topstartup`",
  ].join("\n");
}

export function formatStartupCreatedMessage(
  sender: string,
  res: { name: string; costPaid: bigint; currentMoney: bigint },
): string {
  return [
    "*── [ STARTUP RESMI BERDIRI! ] ──*",
    `Founder    : ${tagOf(sender)}`,
    `Perusahaan : *${res.name}* (Lv.1 | 1 Karyawan)`,
    `Modal      : -${formatRupiah(res.costPaid)}`,
    `Dompet     : ${formatRupiah(res.currentMoney)}`,
    "",
    "Tarik profit rutin dengan *.dividen*, tambah tim lewat *.rekruit*, dan naikkan level lewat *.upgradestartup*!",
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
    "*── [ REKRUIT KARYAWAN ] ──*",
    `Perusahaan : *${res.startupName}*`,
    `Direkrut   : +${String(res.added)} orang (${formatCompactRupiah(STARTUP_RECRUIT_COST)}/org)`,
    `Total Tim  : ${String(res.totalEmployees)} karyawan`,
    `Biaya      : -${formatRupiah(res.costPaid)}`,
    `Dompet     : ${formatRupiah(res.currentMoney)}`,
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
    "*── [ UPGRADE STARTUP ] ──*",
    `Perusahaan: *${res.startupName}*`,
    `Level Baru: *Lv.${String(res.newLevel)}* (Kapasitas ${String(res.maxEmployees)} karyawan)`,
    `Biaya     : -${formatRupiah(res.costPaid)}`,
    `Dompet    : ${formatRupiah(res.currentMoney)}`,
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
          "*RAZIA DEBT COLLECTOR PINJOL!*",
          `Disita: -${formatRupiah(res.debtSeized)} (Sisa utang: ${formatRupiah(res.remainingDebt)})`,
        ]
      : [];

  return [
    "*── [ PENCAIRAN DIVIDEN ] ──*",
    `Founder    : ${tagOf(sender)}`,
    `Perusahaan : *${res.startupName}* (Lv.${String(res.level)} | ${String(res.employees)} karyawan)`,
    `Dividen    : +${formatRupiah(res.dividendGross)}`,
    `Bonus XP   : +${String(res.xpEarned)} XP`,
    `Dompet     : ${formatRupiah(res.currentMoney)}`,
    ...debtLines,
  ].join("\n");
}

export function formatTopStartupMessage(rows: readonly TopStartupEntry[]): string {
  const lines = rows.map((r, idx) =>
    [
      `*${String(idx + 1)}. ${r.startupName}* (Lv.${String(r.level)})`,
      `  ├ Founder : ${tagOf(r.userJid)}`,
      `  └ Valuasi : *${formatCompactRupiah(r.valuation)}*`,
    ].join("\n"),
  );
  return [
    "╭─〔 TOP STARTUP GRUP 〕─╮",
    `│ Peringkat ${String(rows.length)} Perusahaan Terbesar`,
    "╰───────────────────────╯",
    "",
    ...lines,
  ].join("\n");
}
