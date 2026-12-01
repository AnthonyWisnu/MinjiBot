import { MARRIAGE_XP_BONUS } from "../../../services/fun/socialEconomy.service";
import { formatRupiah } from "../../../utils/currency";
import { tagOf } from "./socialEconomyContext";

export function formatProposalMessage(
  proposerJid: string,
  targetJid: string,
  dowry: bigint,
): string {
  return [
    "*── [ LAMARAN PERNIKAHAN ] ──*",
    `${tagOf(proposerJid)} melamar ${tagOf(targetJid)}!`,
    `Mahar : *${formatRupiah(dowry)}*`,
    "",
    `${tagOf(targetJid)}, ketik *.terimanikah* untuk menerima atau *.tolaknikah* untuk menolak (berlaku 10 menit).`,
  ].join("\n");
}

export function formatMarriageAcceptedCaption(
  userJid: string,
  spouseJid: string,
  dowryAmount: bigint,
  xpBonus?: number,
): string {
  const effectiveXp = xpBonus ?? MARRIAGE_XP_BONUS;
  return [
    "*── [ SAH! RESMI MENIKAH ] ──*",
    `Selamat menempuh hidup baru ${tagOf(userJid)} & ${tagOf(spouseJid)}!`,
    `Mahar : ${formatRupiah(dowryAmount)}`,
    effectiveXp > 0
      ? `Bonus : +${String(effectiveXp)} XP untuk kedua mempelai!`
      : "Bonus : _(Cooldown bonus nikah 7 hari belum selesai)_",
  ].join("\n");
}

export function formatBukuNikahCaption(userJid: string, spouseJid: string): string {
  return `*BUKU NIKAH:* ${tagOf(userJid)} & ${tagOf(spouseJid)}`;
}
