import type { CorruptionResult, RobResult } from "../../../services/rpg/rpgEconomy.service";
import { absBigInt, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiHeader } from "../../../utils/mobileUi";
import { phoneTag } from "./rpgContext";

/** Memformat pesan keberhasilan korupsi kas grup. */
export function formatCorruptionSuccessMessage(
  senderJid: string,
  res: CorruptionResult,
  mega: boolean,
): string {
  const title = mega ? "MEGAKORUPSI GRUP BERHASIL" : "KORUPSI KAS GRUP BERHASIL";
  const darkLootParts: string[] = [];
  if (res.crateGained) darkLootParts.push(`+1 *${res.crateGained}* crate`);
  if (res.itemsGained && res.itemsGained.length > 0) {
    for (const item of res.itemsGained) {
      darkLootParts.push(`+${String(item.qty)} ${item.label}`);
    }
  }

  return [
    uiHeader(title),
    "",
    `${phoneTag(senderJid)} ${res.story}`,
    "",
    uiBullet(`Hasil Korupsi: +${formatRupiah(res.amountDelta)}`),
    uiBullet(`XP Didapat: +${String(res.xpGained)} XP`),
    ...(darkLootParts.length > 0 ? [uiBullet(`Barang Gelap: ${darkLootParts.join(" | ")}`)] : []),
    ...(res.perkNote ? [uiBullet(`Bonus Sindikat: ${res.perkNote}`)] : []),
    uiBullet(`Dompetmu: ${formatRupiah(res.currentMoney)}`),
    uiBullet(`Sisa Kas Grup: ${formatRupiah(res.treasuryBalance)}`),
  ].join("\n");
}

/** Memformat caption banner OTT KPK saat korupsi gagal. */
export function formatCorruptionOttCaption(senderJid: string, res: CorruptionResult): string {
  return [
    uiHeader("OTT KPK GRUP"),
    "",
    `${phoneTag(senderJid)} ${res.story}`,
    "",
    uiBullet(`Denda Disita: -${formatRupiah(absBigInt(res.amountDelta))}${res.lawyerDiscounted ? " _(Diskon -35% Pengacara)_" : ""}`),
    uiBullet(`Masa Tahanan: ${String(res.jailMinutes)} menit`),
    uiBullet(`XP Pelajaran: +${String(res.xpGained)} XP`),
    ...(res.perkNote ? [uiBullet(`Bantuan Pet: ${res.perkNote}`)] : []),
    uiBullet(`Sisa Dompet: ${formatRupiah(res.currentMoney)}`),
    uiBullet(`Kas Negara: ${formatRupiah(res.treasuryBalance)}`),
    "",
    "_Pakai .bebaspenjara atau asuransi Pengacara untuk langsung bebas._",
  ].join("\n");
}

/** Memformat pesan keberhasilan aksi maling terhadap member lain. */
export function formatRobSuccessMessage(
  senderJid: string,
  targetJid: string,
  res: RobResult,
): string {
  return [
    uiHeader("AKSI MALING SUKSES"),
    "",
    `${phoneTag(senderJid)} menyikat dompet ${phoneTag(targetJid)}.`,
    res.story,
    "",
    uiBoldField("Uang Dicuri", `+${formatRupiah(res.amountMoved)}`),
    uiBullet(`Dompet Maling: ${formatRupiah(res.thiefMoney)}`),
    uiBullet(`Dompet Korban: ${formatRupiah(res.victimMoney)}`),
    "",
    "_Tips: Simpan uangmu di .atm agar aman dari maling._",
  ].join("\n");
}

/** Memformat caption banner penangkapan ronda saat maling gagal. */
export function formatRobArrestCaption(
  senderJid: string,
  targetJid: string,
  res: RobResult,
): string {
  return [
    uiHeader("MALING KETANGKAP RONDA"),
    "",
    `${phoneTag(senderJid)} gagal merampok ${phoneTag(targetJid)}.`,
    res.story,
    "",
    uiBullet(`Denda Dibayar: -${formatRupiah(res.amountMoved)}`),
    uiBullet(`Masa Tahanan: ${String(res.jailMinutes)} menit`),
    uiBullet(`Sisa Dompet: ${formatRupiah(res.thiefMoney)}`),
  ].join("\n");
}
