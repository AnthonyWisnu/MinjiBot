import type {
  BountyEntry,
  HuntBountyResult,
  PostBountyResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./raidContext";

export function formatPostBountyMessage(senderJid: string, res: PostBountyResult): string {
  return [
    "*── [ SAYEMBARA BURONAN BARU! ] ──*",
    `Target Buronan : ${tagOf(res.targetJid)}`,
    `Hadiah Ditambah: +${formatRupiah(res.addedAmount)}`,
    `Total Bounty   : *${formatRupiah(res.totalBounty)}*`,
    `Pemasang       : ${tagOf(senderJid)}`,
    `Dompetmu       : ${formatRupiah(res.posterMoney)}`,
    "",
    "Siapa berani menangkapnya? Ketik *.burubounty @target*!",
  ].join("\n");
}

export function formatListBountyMessage(
  list: BountyEntry[],
  nowMs: number,
): { text: string; mentions: string[] } {
  const mentions = list.map((b) => b.targetJid);
  const lines = list.map((b, idx) =>
    [
      `*${String(idx + 1)}.* ${tagOf(b.targetJid)}`,
      `  ├ Bounty : *${formatCompactRupiah(b.amount)}* (${String(b.postersCount)} pemasang)`,
      `  └ Sisa   : ${formatRemainingDuration(Math.max(0, b.expiresAt - nowMs))}`,
    ].join("\n"),
  );

  const text = [
    "╭─〔 PAPAN BURONAN GRUP 〕─╮",
    `│ Target Aktif : *${String(list.length)}* buronan`,
    "╰─────────────────────────╯",
    "",
    ...lines,
    "",
    "*Perintah Cepat:*",
    "• `.burubounty @target` | `.bounty @user <uang>`",
  ].join("\n");

  return { text, mentions };
}

export function formatHuntBountyWinCaption(res: HuntBountyResult): string {
  const targetNote = res.targetProtectedByBpjs
    ? "Target selamat dari UGD berkat *Asuransi BPJS*!"
    : res.targetSentToUgd
      ? "Target dilarikan ke *UGD selama 5 menit*!"
      : "";

  return [
    "*── [ BURONAN TERTANGKAP!! ] ──*",
    `Pemburu   : ${tagOf(res.hunterJid)} (Power: *${String(res.hunterPower)}*)`,
    `Buronan   : ${tagOf(res.targetJid)} (Power: *${String(res.targetPower)}*)`,
    `Hadiah    : *+${formatRupiah(res.netReward)}* (Pajak kas: ${formatCompactRupiah(res.taxPaid)})`,
    `Bonus XP  : +${String(res.xpGained)} XP`,
    ...(targetNote ? [targetNote] : []),
    `Dompetmu  : ${formatRupiah(res.hunterMoneyAfter)}`,
  ].join("\n");
}

export function formatHuntBountyFailMessage(res: HuntBountyResult): string {
  return [
    "*── [ PERBURUAN GAGAL! ] ──*",
    `Pemburu : ${tagOf(res.hunterJid)} (Power: ${String(res.hunterPower)})`,
    `Target  : ${tagOf(res.targetJid)} (Power: *${String(res.targetPower)}*)`,
    "Buronan berhasil meloloskan diri! Bounty tetap aktif di papan.",
    `Denda   : -${formatRupiah(res.failPenaltyPaid)} | HP Kamu: ${String(res.hunterHpAfter)}/100`,
    `Bonus   : +${String(res.xpGained)} XP pengalaman`,
  ].join("\n");
}
