import {
  BANSOS_POVERTY_BONUS,
  type BansosResult,
  type TaxResult,
} from "../../../services/rpg/rpgEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { phoneTag } from "./rpgContext";

/** Memformat ringkasan saldo kas negara grup beserta perintah cepatnya. */
export function formatTreasuryOverviewMessage(treasury: bigint): string {
  return [
    "╭─〔 KAS NEGARA GRUP 〕─╮",
    `│ Saldo : *${formatCompactRupiah(treasury)}*`,
    `│ Exact : ${formatRupiah(treasury)}`,
    "╰──────────────────────╯",
    "",
    "*Perintah Cepat:*",
    "• `.pajak @user` — Tarik pajak sultan",
    "• `.bansos` — Klaim bantuan sosial",
    "• `.korupsi` — Tilap kas (awas KPK!)",
    "• `.sedekah <uang>` — Donasi ke kas",
  ].join("\n");
}

/** Memformat pesan kegagalan penagihan pajak individual. */
export function formatIndividualTaxFailMessage(targetJid: string, res: TaxResult): string {
  return [
    "*─── [ PENAGIHAN PAJAK GAGAL ] ───*",
    "",
    `${phoneTag(targetJid)} ${res.story}`,
  ].join("\n");
}

/** Memformat pesan keberhasilan penagihan pajak individual terhadap member. */
export function formatIndividualTaxSuccessMessage(
  senderJid: string,
  targetJid: string,
  res: TaxResult,
): string {
  return [
    "*─── [ TARIK PAJAK SULTAN ] ───*",
    "",
    `Petugas ${phoneTag(senderJid)} memajaki ${phoneTag(targetJid)}!`,
    res.story,
    "",
    `• Total Pajak     : ${formatRupiah(res.taxCollected)}`,
    `• Insentif Kamu   : +${formatRupiah(res.collectorShare)}`,
    `• Masuk Kas Grup  : +${formatRupiah(res.treasuryShare)}`,
    `• Saldo Kas Grup  : ${formatRupiah(res.treasuryBalance)}`,
  ].join("\n");
}

/** Memformat pesan pencairan dana bantuan sosial grup. */
export function formatBansosMessage(senderJid: string, res: BansosResult): string {
  const notes: string[] = [];
  if (res.povertyBonus) {
    notes.push(`Dapat tambahan subsidi warga dompet tipis (+${formatRupiah(BANSOS_POVERTY_BONUS)})!`);
  }
  if (res.wasSkimmed) {
    notes.push("Aduh! Dananya sempat disunat oknum jadi cair setengah saja.");
  }

  return [
    "*─── [ BANTUAN SOSIAL GRUP ] ───*",
    "",
    `${phoneTag(senderJid)} mencairkan dana bansos!`,
    ...notes,
    "",
    `• Bansos Diterima : +${formatRupiah(res.moneyGained)}`,
    `• Dompet saat ini : ${formatRupiah(res.currentMoney)}`,
    `• Sisa Kas Grup   : ${formatRupiah(res.treasuryBalance)}`,
  ].join("\n");
}
