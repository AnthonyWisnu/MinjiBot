import type { TenantGroup } from "@prisma/client";

import {
  TOP_WEALTH_TAX_MAX_PERCENT,
  TOP_WEALTH_TAX_MIN_PERCENT,
  type TopWealthTaxResult,
} from "../../../services/rpg/rpgEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { phoneTag } from "./rpgContext";

/** Memformat panduan penggunaan perintah pajak Top 10 di private chat. */
export function formatTopTaxDmUsageMessage(): string {
  return `Format: *.pajak <kode grup> <persen>* atau *.pajaktop <kode grup> <persen>*\nRentang pajak: ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% - ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%\nContoh: *.pajak GRP01 15*`;
}

/** Memformat panduan penggunaan perintah pajak Top 10 di dalam grup. */
export function formatTopTaxGroupUsageMessage(): string {
  return `Format: *.pajaktop <persen>* (di grup) atau *.pajaktop <kode grup> <persen>*\nRentang pajak: ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% - ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%\nContoh: *.pajaktop 15*`;
}

/** Memformat pesan validasi rentang persentase pajak Top 10. */
export function formatTopTaxInvalidPercentMessage(): string {
  return `Persentase pajak harus bilangan bulat antara *${String(TOP_WEALTH_TAX_MIN_PERCENT)}%* sampai *${String(TOP_WEALTH_TAX_MAX_PERCENT)}%*.\nContoh: *.pajaktop 15*`;
}

/** Memformat caption pengumuman pajak kekayaan Top 10 untuk grup target. */
export function formatTopTaxBroadcastCaption(
  targetTenant: TenantGroup,
  res: TopWealthTaxResult,
): string {
  const memberLines = res.taxedMembers.map((m) => {
    const breakdownParts: string[] = [];
    if (m.walletTax > 0n) breakdownParts.push(`Dompet ${formatCompactRupiah(m.walletTax)}`);
    if (m.bankTax > 0n) breakdownParts.push(`ATM ${formatCompactRupiah(m.bankTax)}`);
    if (m.depositoTax > 0n) breakdownParts.push(`Deposito ${formatCompactRupiah(m.depositoTax)}`);
    const detail = breakdownParts.length > 0 ? ` (${breakdownParts.join(" + ")})` : "";
    return `${String(m.rank)}. ${phoneTag(m.userJid)}: *-${formatCompactRupiah(m.totalTax)}*${detail}`;
  });

  const groupName = targetTenant.name ?? targetTenant.tenantCode;
  return [
    uiHeader("PAJAK SULTAN TOP 10 NET WORTH"),
    uiField("Grup", groupName),
    uiField("Tarif", `*${String(res.percent)}%* (Dompet + Bank + Deposito, tembus asuransi)`),
    "",
    uiSection("Daftar Sultan Terkena Pajak"),
    ...memberLines,
    "",
    uiBoldField("Total Terkumpul", formatRupiah(res.totalCollected)),
    uiField("Kas Negara Baru", formatRupiah(res.treasuryBalance)),
  ].join("\n");
}

/** Memformat laporan ringkas eksekusi pajak Top 10 bagi pengirim lintas chat. */
export function formatTopTaxOwnerSummary(
  targetTenant: TenantGroup,
  res: TopWealthTaxResult,
): string {
  const groupName = targetTenant.name ?? targetTenant.tenantCode;
  return [
    uiHeader("PAJAK TOP 10 TERKIRIM"),
    uiField("Grup Target", `${groupName} (${targetTenant.tenantCode})`),
    uiField("Tarif Pajak", `${String(res.percent)}%`),
    uiField("Jumlah Sultan", `${String(res.taxedMembers.length)} member ditag di grup`),
    uiBoldField("Total Terkumpul", formatRupiah(res.totalCollected)),
    uiField("Kas Negara Baru", formatRupiah(res.treasuryBalance)),
  ].join("\n");
}
