import type { CorruptionResult, RobResult } from "../../../services/rpg/rpgEconomy.service";
import { absBigInt, formatRupiah } from "../../../utils/currency";
import { phoneTag } from "./rpgContext";

/** Memformat pesan keberhasilan korupsi kas grup. */
export function formatCorruptionSuccessMessage(
  senderJid: string,
  res: CorruptionResult,
  mega: boolean,
): string {
  const title = mega ? "MEGAKORUPSI GRUP" : "KORUPSI KAS GRUP";
  const darkLootParts: string[] = [];
  if (res.crateGained) {
    darkLootParts.push(`+1 *${res.crateGained}* crate`);
  }
  if (res.itemsGained && res.itemsGained.length > 0) {
    for (const item of res.itemsGained) {
      darkLootParts.push(`+${String(item.qty)} ${item.label}`);
    }
  }

  return [
    `*─── [ ${title} BERHASIL ] ───*`,
    "",
    `${phoneTag(senderJid)} ${res.story}`,
    "",
    `• Hasil Korupsi : +${formatRupiah(res.amountDelta)}`,
    `• XP Didapat    : +${String(res.xpGained)} XP`,
    ...(darkLootParts.length > 0 ? [`• Barang Gelap  : ${darkLootParts.join(" · ")}`] : []),
    ...(res.perkNote ? [`• Bonus Sindikat: ${res.perkNote}`] : []),
    `• Dompetmu      : ${formatRupiah(res.currentMoney)}`,
    `• Sisa Kas Grup : ${formatRupiah(res.treasuryBalance)}`,
  ].join("\n");
}

/** Memformat caption banner OTT KPK saat korupsi gagal. */
export function formatCorruptionOttCaption(
  senderJid: string,
  res: CorruptionResult,
): string {
  return [
    `*─── [ OTT KPK GRUP ] ───*`,
    "",
    `${phoneTag(senderJid)} ${res.story}`,
    "",
    `• Denda Disita  : -${formatRupiah(absBigInt(res.amountDelta))}${res.lawyerDiscounted ? " _(Diskon -35% Pengacara)_" : ""}`,
    `• Masa Tahanan  : ${String(res.jailMinutes)} menit`,
    `• XP Pelajaran  : +${String(res.xpGained)} XP`,
    ...(res.perkNote ? [`• Bantuan Pet   : ${res.perkNote}`] : []),
    `• Sisa Dompet   : ${formatRupiah(res.currentMoney)}`,
    `• Kas Negara    : ${formatRupiah(res.treasuryBalance)}`,
    "",
    "_Pakai .bebaspenjara atau asuransi Pengacara untuk langsung bebas!_",
  ].join("\n");
}

/** Memformat pesan keberhasilan aksi maling terhadap member lain. */
export function formatRobSuccessMessage(
  senderJid: string,
  targetJid: string,
  res: RobResult,
): string {
  return [
    "*─── [ AKSI MALING SUKSES ] ───*",
    "",
    `${phoneTag(senderJid)} menyikat dompet ${phoneTag(targetJid)}!`,
    res.story,
    "",
    `• Uang Dicuri     : +${formatRupiah(res.amountMoved)}`,
    `• Dompet Maling   : ${formatRupiah(res.thiefMoney)}`,
    `• Dompet Korban   : ${formatRupiah(res.victimMoney)}`,
    "",
    "_Tips: Simpan uangmu di .atm agar aman dari maling!_",
  ].join("\n");
}

/** Memformat caption banner penangkapan ronda saat maling gagal. */
export function formatRobArrestCaption(
  senderJid: string,
  targetJid: string,
  res: RobResult,
): string {
  return [
    "*─── [ MALING KETANGKAP RONDA ] ───*",
    "",
    `${phoneTag(senderJid)} gagal merampok ${phoneTag(targetJid)}!`,
    res.story,
    "",
    `• Denda Dibayar : -${formatRupiah(res.amountMoved)}`,
    `• Masa Tahanan  : ${String(res.jailMinutes)} menit`,
    `• Sisa Dompet   : ${formatRupiah(res.thiefMoney)}`,
  ].join("\n");
}
