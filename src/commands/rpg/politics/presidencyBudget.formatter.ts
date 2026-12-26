import {
  COUP_COST,
  COUP_MIN_LEVEL,
  type CoupResult,
  type DistributeBudgetResult,
  type PresidentStatusSnapshot,
} from "../../../services/rpg/politicsClanAnalytics.service";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import type { SendEventBannerOptions } from "../../../utils/eventBannerSender";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./politicsContext";

export function formatPresidentStatusMessage(
  snap: PresidentStatusSnapshot,
): { text: string; mentions?: string[] } {
  if (!snap.president) {
    return {
      text: [
        uiHeader("ISTANA PRESIDEN GRUP"),
        uiBoldField("Status", "Kursi Kosong"),
        uiBoldField("Kas", formatCompactRupiah(snap.treasuryBalance)),
        uiField(
          "Pemilu",
          snap.hasActiveElection ? `Aktif (${formatRemainingDuration(snap.electionRemainingMs)})` : "Belum dimulai",
        ),
        "",
        uiQuickNav([".pemilu"]),
      ].join("\n"),
    };
  }

  const p = snap.president;
  return {
    text: [
      uiHeader("ISTANA PRESIDEN GRUP"),
      uiField("Presiden", `${tagOf(p.presidentJid)}${p.viaCoup ? " [KUDETA]" : ""}`),
      uiField("Slogan", `_"${p.slogan}"_`),
      uiField("Sisa Masa", formatRemainingDuration(snap.termRemainingMs)),
      uiBoldField("Kas Grup", formatCompactRupiah(snap.treasuryBalance)),
      "",
      uiSection("Catatan Pemerintahan"),
      uiBullet(`Tersalurkan: ${formatCompactRupiah(p.totalDistributed)}`),
      uiBullet(`Kudeta Gagal: ${String(p.coupsRepelled)}x`),
      uiBullet(`Anggaran CD: ${snap.budgetCooldownMs > 0 ? formatRemainingDuration(snap.budgetCooldownMs) : "*SIAP* (.bagianggaran)"}`),
      uiBullet(`Kudeta CD: ${snap.coupCooldownMs > 0 ? formatRemainingDuration(snap.coupCooldownMs) : `*TERBUKA* (Lv.${String(COUP_MIN_LEVEL)}, ${formatCompactRupiah(COUP_COST)})`}`),
      "",
      uiQuickNav([".bagianggaran", ".danarakyat", ".kudeta"]),
    ].join("\n"),
    mentions: [p.presidentJid],
  };
}

export function formatBudgetDistributionText(
  title: string,
  recipientSuffix: string,
  res: DistributeBudgetResult,
): { text: string; mentions: string[] } {
  const previewTags = res.recipients.slice(0, 10).map((jid) => tagOf(jid)).join(", ");
  const extraCount = Math.max(0, res.recipients.length - 10);
  const cleanTitle = title
    .replace(/^\*(?:──\s*)?\[\s*/, "")
    .replace(/\s*\](?:\s*──)?\*$/, "")
    .replace(/^\*+/, "")
    .replace(/\*+$/, "")
    .trim();

  return {
    text: [
      uiHeader(cleanTitle),
      uiField("Presiden", tagOf(res.presidentJid)),
      uiBoldField("Total Cair", formatRupiah(res.distributedTotal)),
      uiField("Penerima", `${String(res.recipients.length)} ${recipientSuffix}`),
      uiBoldField("Per Warga", `+${formatRupiah(res.perMember)}`),
      uiField("Sisa Kas", formatRupiah(res.remainingTreasury)),
      "",
      `Warga Penerima: ${previewTags}${extraCount > 0 ? ` (+${String(extraCount)} lainnya)` : ""}`,
    ].join("\n"),
    mentions: Array.from(new Set([res.presidentJid, ...res.recipients])),
  };
}

export function buildCoupBannerOptions(res: CoupResult): SendEventBannerOptions {
  const mentions = [res.challengerJid, res.formerPresidentJid];

  if (res.success) {
    const caption = [
      uiHeader("KUDETA BERHASIL - REZIM BERGANTI"),
      uiField("Presiden Baru", tagOf(res.challengerJid)),
      uiField("Digulingkan", tagOf(res.formerPresidentJid)),
      uiField("Biaya Aksi", `-${formatRupiah(res.costPaid)} (ke Kas Negara)`),
      uiField("Bonus", `+${String(res.xpGained)} XP`),
      uiField("Masa Jabatan", "7 Hari"),
      "",
      uiQuickNav([".presiden", ".bagianggaran"]),
    ].join("\n");

    return {
      scene: "istana_presiden",
      headline: "KUDETA BERHASIL",
      subjectName: tagOf(res.challengerJid),
      targetUserJid: res.challengerJid,
      details: [
        `Menggulingkan ${tagOf(res.formerPresidentJid)}`,
        `Biaya: ${formatCompactRupiah(res.costPaid)} | +${String(res.xpGained)} XP`,
      ],
      caption,
      mentions,
    };
  }

  const failCaption = [
    uiHeader("KUDETA GAGAL - MASUK PENJARA"),
    uiField("Pelaku", tagOf(res.challengerJid)),
    uiField("Presiden Aman", `${tagOf(res.formerPresidentJid)} (${String(res.coupsRepelled)}x lolos kudeta)`),
    uiField("Dana Hangus", `-${formatRupiah(res.costPaid)} (masuk Kas Negara)`),
    uiField("Hukuman", `Dipenjara *${String(res.jailMinutes)} menit*`),
    "",
    uiQuickNav([".bebaspenjara"]),
  ].join("\n");

  return {
    scene: "penjara_ronda",
    headline: "KUDETA GAGAL - MASUK SEL",
    subjectName: tagOf(res.challengerJid),
    targetUserJid: res.challengerJid,
    details: [
      `Dana ${formatCompactRupiah(res.costPaid)} disita negara`,
      `Hukuman Penjara: ${String(res.jailMinutes)} Menit`,
    ],
    caption: failCaption,
    mentions,
  };
}
