import {
  BANSOS_POVERTY_BONUS,
  type BansosResult,
  type TaxResult,
} from "../../../services/rpg/rpgEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { phoneTag } from "./rpgContext";

/** Memformat ringkasan saldo kas negara grup beserta perintah cepatnya. */
export function formatTreasuryOverviewMessage(treasury: bigint): string {
  return [
    uiHeader("KAS NEGARA GRUP"),
    uiField("Saldo", `*${formatCompactRupiah(treasury)}*`),
    uiField("Exact", formatRupiah(treasury)),
    "",
    uiSection("Perintah Cepat"),
    uiBullet("`.pajak @user` | Tarik pajak sultan"),
    uiBullet("`.bansos` | Klaim bantuan sosial"),
    uiBullet("`.korupsi` | Tilap kas (awas KPK!)"),
    uiBullet("`.sedekah <uang>` | Donasi ke kas"),
  ].join("\n");
}

/** Memformat pesan kegagalan penagihan pajak individual. */
export function formatIndividualTaxFailMessage(targetJid: string, res: TaxResult): string {
  const lines = [
    uiHeader("PENAGIHAN PAJAK GAGAL"),
    `${phoneTag(targetJid)} ${res.story}`,
  ];
  if (res.failFinePaid && res.failFinePaid > 0n) {
    lines.push(uiField("Denda Gagal (5%, masuk kas)", `-${formatRupiah(res.failFinePaid)}`));
    lines.push(uiField("Dompet Kamu", formatRupiah(res.collectorMoney)));
  }
  lines.push(uiField("Saldo Kas Grup", formatRupiah(res.treasuryBalance)));
  return lines.join("\n");
}

/** Memformat pesan keberhasilan penagihan pajak individual terhadap member. */
export function formatIndividualTaxSuccessMessage(
  senderJid: string,
  targetJid: string,
  res: TaxResult,
): string {
  return [
    uiHeader("TARIK PAJAK SULTAN"),
    `Petugas ${phoneTag(senderJid)} memajaki ${phoneTag(targetJid)}.`,
    res.story,
    "",
    uiBullet(`Total Pajak: ${formatRupiah(res.taxCollected)}`),
    uiBullet(`Insentif Kamu: +${formatRupiah(res.collectorShare)}`),
    uiBullet(`Masuk Kas Grup: +${formatRupiah(res.treasuryShare)}`),
    uiBullet(`Saldo Kas Grup: ${formatRupiah(res.treasuryBalance)}`),
  ].join("\n");
}

/** Memformat pesan pencairan dana bantuan sosial grup. */
export function formatBansosMessage(senderJid: string, res: BansosResult): string {
  const notes: string[] = [];
  if (res.povertyBonus) {
    notes.push(`Dapat tambahan subsidi warga dompet tipis (+${formatRupiah(BANSOS_POVERTY_BONUS)}).`);
  }
  if (res.wasSkimmed) {
    notes.push("Dananya sempat disunat oknum jadi cair setengah saja.");
  }

  return [
    uiHeader("BANTUAN SOSIAL GRUP"),
    `${phoneTag(senderJid)} mencairkan dana bansos.`,
    ...notes,
    "",
    uiBullet(`Bansos Diterima: +${formatRupiah(res.moneyGained)}`),
    uiBullet(`Dompet saat ini: ${formatRupiah(res.currentMoney)}`),
    uiBullet(`Sisa Kas Grup: ${formatRupiah(res.treasuryBalance)}`),
    uiQuickNav([".kasnegara", ".pajak @user"]),
  ].join("\n");
}
