import type {
  InsuranceOverview,
  ReleaseStatusResult,
} from "../../../services/rpg/careerPrestige.service";
import {
  BAIL_RATE_PER_MINUTE,
  MIN_DYNAMIC_BAIL_COST,
  type InsuranceSpec,
  type InsuranceType,
} from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatInsuranceOverviewMessage(sender: string, info: InsuranceOverview): string {
  const lines = info.items.map((item, idx) => {
    const stateText =
      item.remainingMs > 0
        ? `*AKTIF* (${formatRemainingDuration(item.remainingMs)})`
        : "_Belum aktif_";
    return [
      `*${String(idx + 1)}. ${item.spec.name}* (\`${item.spec.id}\`)`,
      uiBullet(`Premi: *${formatCompactRupiah(item.spec.price)}*/24 jam`),
      uiBullet(`Status: ${stateText}`),
      uiBullet(`Manfaat: ${item.spec.benefit}`),
    ].join("\n");
  });

  const dynamicRate = `${formatCompactRupiah(BAIL_RATE_PER_MINUTE)}/mnt (min ${formatCompactRupiah(MIN_DYNAMIC_BAIL_COST)})`;
  return [
    uiHeader("ASURANSI & PROTEKSI"),
    uiField("Pemilik", tagOf(sender)),
    uiBoldField("Dompet", formatCompactRupiah(info.moneyBalance)),
    "",
    ...lines,
    "",
    uiSection("Perintah Cepat"),
    uiBullet("`.beliasuransi <brankas|bpjs|pengacara|all>`"),
    uiBullet(`\`.bebaspenjara\` (${dynamicRate} / gratis Pengacara)`),
    uiBullet(`\`.bebasugd\` (${dynamicRate} / gratis BPJS)`),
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
  const lines = res.specs.map((spec) =>
    uiBullet(`*${spec.name}* (${formatRemainingDuration(Math.max(0, res.expiresAtByType[spec.id] - nowMs))})`),
  );
  return [
    uiHeader("SEMUA POLIS ASURANSI AKTIF"),
    uiField("Pemilik", tagOf(sender)),
    ...lines,
    uiField("Total", `-${formatRupiah(res.totalCost)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    uiQuickNav([".asuransi", ".status"]),
  ].join("\n");
}

export function formatSingleInsuranceBoughtMessage(
  sender: string,
  res: { spec: InsuranceSpec; currentMoney: bigint },
): string {
  return [
    uiHeader("POLIS ASURANSI AKTIF"),
    uiField("Pemilik", tagOf(sender)),
    uiBoldField("Paket", res.spec.name),
    uiField("Manfaat", res.spec.benefit),
    uiField("Biaya", `-${formatRupiah(res.spec.price)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    uiQuickNav([".asuransi", ".status"]),
  ].join("\n");
}

function formatReleaseMessage(
  sender: string,
  res: ReleaseStatusResult,
  opts: { header: string; action: string; insuranceName: string; paidLabel: string },
): string {
  const sourceDetail =
    res.bankPaid > 0n
      ? ` (Dompet: ${formatCompactRupiah(res.walletPaid)} + ATM: ${formatCompactRupiah(res.bankPaid)})`
      : "";
  const note = res.coveredByInsurance
    ? `Ditanggung penuh oleh *${opts.insuranceName}* (Gratis)`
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
    header: uiHeader("BEBAS DARI PENJARA"),
    action: "resmi keluar dari sel tahanan.",
    insuranceName: "Pengacara Elit",
    paidLabel: "Uang tebusan dibayar",
  });
}

export function formatUgdReleaseMessage(sender: string, res: ReleaseStatusResult): string {
  return formatReleaseMessage(sender, res, {
    header: uiHeader("PULIH DARI UGD"),
    action: "sembuh total (HP 100/100) dan keluar dari UGD.",
    insuranceName: "BPJS Sultan VIP",
    paidLabel: "Biaya perawatan VIP",
  });
}
