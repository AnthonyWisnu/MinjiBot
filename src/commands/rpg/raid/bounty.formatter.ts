import type {
  BountyEntry,
  HuntBountyResult,
  PostBountyResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { tagOf } from "./raidContext";

export function formatPostBountyMessage(senderJid: string, res: PostBountyResult): string {
  return [
    uiHeader("SAYEMBARA BURONAN BARU"),
    uiField("Target Buronan", tagOf(res.targetJid)),
    uiField("Hadiah Ditambah", `+${formatRupiah(res.addedAmount)}`),
    uiBoldField("Total Bounty", formatRupiah(res.totalBounty)),
    uiField("Pemasang", tagOf(senderJid)),
    uiField("Dompetmu", formatRupiah(res.posterMoney)),
    "",
    uiQuickNav([".burubounty @target", ".listbounty"]),
  ].join("\n");
}

export function formatListBountyMessage(
  list: BountyEntry[],
  nowMs: number,
): { text: string; mentions: string[] } {
  const mentions = list.map((b) => b.targetJid);
  const lines = list.map(
    (b, idx) =>
      `${String(idx + 1)}. ${tagOf(b.targetJid)}: *${formatCompactRupiah(b.amount)}* (${String(b.postersCount)} pemasang | ${formatRemainingDuration(Math.max(0, b.expiresAt - nowMs))})`,
  );

  const text = [
    uiHeader("PAPAN BURONAN GRUP"),
    uiBoldField("Target Aktif", `${String(list.length)} buronan`),
    "Max Rp 5 Jt/target · Pajak klaim 20% · Kuota mingguan antarpemain berlaku",
    "",
    ...lines,
    "",
    uiQuickNav([".burubounty @target", ".bounty @user <uang>"]),
  ].join("\n");

  return { text, mentions };
}

export function formatHuntBountyWinCaption(res: HuntBountyResult): string {
  const targetNote = res.targetProtectedByBpjs
    ? "Target selamat dari UGD berkat *Asuransi BPJS*."
    : res.targetSentToUgd
      ? "Target dilarikan ke *UGD selama 5 menit*."
      : "";

  return [
    uiHeader("BURONAN TERTANGKAP"),
    uiField("Pemburu", `${tagOf(res.hunterJid)} (Power: *${String(res.hunterPower)}*)`),
    uiField("Buronan", `${tagOf(res.targetJid)} (Power: *${String(res.targetPower)}*)`),
    uiField(
      "Hadiah",
      `*+${formatRupiah(res.netReward)}* (Pajak kas: ${formatCompactRupiah(res.taxPaid)})`,
    ),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    ...(targetNote ? [targetNote] : []),
    uiField("Dompetmu", formatRupiah(res.hunterMoneyAfter)),
  ].join("\n");
}

export function formatHuntBountyFailMessage(res: HuntBountyResult): string {
  return [
    uiHeader("PERBURUAN GAGAL"),
    uiField("Pemburu", `${tagOf(res.hunterJid)} (Power: ${String(res.hunterPower)})`),
    uiField("Target", `${tagOf(res.targetJid)} (Power: *${String(res.targetPower)}*)`),
    "Buronan berhasil meloloskan diri! Bounty tetap aktif di papan.",
    uiField(
      "Denda",
      `-${formatRupiah(res.failPenaltyPaid)} | HP Kamu: ${String(res.hunterHpAfter)}/100`,
    ),
    uiField("Bonus", `+${String(res.xpGained)} XP pengalaman`),
    uiBullet("Cek buronan lain lewat .listbounty"),
  ].join("\n");
}
