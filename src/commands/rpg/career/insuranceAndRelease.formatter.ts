import type {
  InsuranceOverview,
  ReleaseStatusResult,
} from "../../../services/rpg/careerPrestige.service";
import {
  JAIL_BAIL_COST,
  UGD_VIP_RELEASE_COST,
  type InsuranceSpec,
  type InsuranceType,
} from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatInsuranceOverviewMessage(sender: string, info: InsuranceOverview): string {
  const lines = info.items.map((item, idx) => {
    const stateText =
      item.remainingMs > 0
        ? `*AKTIF* (${formatRemainingDuration(item.remainingMs)})`
        : "_Belum aktif_";
    return [
      `*${String(idx + 1)}. ${item.spec.name}* (\`${item.spec.id}\`)`,
      `  ├ Premi   : *${formatCompactRupiah(item.spec.price)}*/24 jam`,
      `  ├ Status  : ${stateText}`,
      `  └ Manfaat : ${item.spec.benefit}`,
    ].join("\n");
  });

  return [
    "╭─〔 ASURANSI & PROTEKSI 〕─╮",
    `│ Pemilik : ${tagOf(sender)}`,
    `│ Dompet  : *${formatCompactRupiah(info.moneyBalance)}*`,
    "╰──────────────────────────╯",
    "",
    ...lines,
    "",
    "*Perintah Cepat:*",
    "• `.beliasuransi <brankas|bpjs|pengacara|all>`",
    `• \`.bebaspenjara\` (${formatCompactRupiah(JAIL_BAIL_COST)} / gratis Pengacara)`,
    `• \`.bebasugd\` (${formatCompactRupiah(UGD_VIP_RELEASE_COST)} / gratis BPJS)`,
  ].join("\n");
}

export function formatAllInsurancesBoughtMessage(
  sender: string,
  res: {
    specs: InsuranceSpec[];
    totalCost: bigint;
    expiresAtByType: Record<InsuranceType, number>;
    currentMoney: bigint;
  },
): string {
  const nowMs = Date.now();
  const lines = res.specs.map(
    (spec, idx) =>
      `  ${idx === res.specs.length - 1 ? "└" : "├"} *${spec.name}* (${formatRemainingDuration(Math.max(0, res.expiresAtByType[spec.id] - nowMs))})`,
  );
  return [
    "*── [ SEMUA POLIS ASURANSI AKTIF! ] ──*",
    `Pemilik : ${tagOf(sender)}`,
    ...lines,
    `Total   : -${formatRupiah(res.totalCost)}`,
    `Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatSingleInsuranceBoughtMessage(
  sender: string,
  res: { spec: InsuranceSpec; currentMoney: bigint },
): string {
  return [
    "*── [ POLIS ASURANSI AKTIF ] ──*",
    `Pemilik : ${tagOf(sender)}`,
    `Paket   : *${res.spec.name}*`,
    `Manfaat : ${res.spec.benefit}`,
    `Biaya   : -${formatRupiah(res.spec.price)}`,
    `Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

function formatReleaseMessage(
  sender: string,
  res: ReleaseStatusResult,
  opts: { header: string; action: string; insuranceName: string; paidLabel: string },
): string {
  const sourceDetail =
    res.bankPaid > 0n
      ? ` (Dompet: ${formatCompactRupiah(res.walletPaid)} + Auto-debit ATM: ${formatCompactRupiah(res.bankPaid)})`
      : "";
  const note = res.coveredByInsurance
    ? `Ditanggung penuh oleh *${opts.insuranceName}* (Gratis!)`
    : `${opts.paidLabel}: -${formatRupiah(res.costPaid)}${sourceDetail}`;
  return [
    opts.header,
    `${tagOf(sender)} ${opts.action}`,
    note,
    `Dompet: ${formatRupiah(res.currentMoney)} | ATM: ${formatRupiah(res.currentBank)}`,
  ].join("\n");
}

export function formatJailReleaseMessage(sender: string, res: ReleaseStatusResult): string {
  return formatReleaseMessage(sender, res, {
    header: "*── [ BEBAS DARI PENJARA ] ──*",
    action: "resmi keluar dari sel tahanan!",
    insuranceName: "Pengacara Elit",
    paidLabel: "Uang tebusan dibayar",
  });
}

export function formatUgdReleaseMessage(sender: string, res: ReleaseStatusResult): string {
  return formatReleaseMessage(sender, res, {
    header: "*── [ PULIH DARI UGD ] ──*",
    action: "sembuh total (HP 100/100) dan keluar dari UGD!",
    insuranceName: "BPJS Sultan VIP",
    paidLabel: "Biaya perawatan VIP",
  });
}
