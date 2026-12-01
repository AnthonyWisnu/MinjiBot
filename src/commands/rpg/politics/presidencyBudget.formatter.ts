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
import { tagOf } from "./politicsContext";

export function formatPresidentStatusMessage(
  snap: PresidentStatusSnapshot,
): { text: string; mentions?: string[] } {
  if (!snap.president) {
    return {
      text: [
        "╭─〔 ISTANA PRESIDEN GRUP 〕─╮",
        "│ Status : *Kursi Kosong*",
        `│ Kas    : *${formatCompactRupiah(snap.treasuryBalance)}*`,
        snap.hasActiveElection
          ? `│ Pemilu : Aktif (${formatRemainingDuration(snap.electionRemainingMs)})`
          : "│ Pemilu : Belum dimulai",
        "╰───────────────────────────╯",
        "",
        "*Mulai Pemilu:* `.pemilu`",
      ].join("\n"),
    };
  }

  const p = snap.president;
  return {
    text: [
      "╭─〔 ISTANA PRESIDEN GRUP 〕─╮",
      `│ Presiden : ${tagOf(p.presidentJid)}${p.viaCoup ? " [KUDETA]" : ""}`,
      `│ Slogan   : _"${p.slogan}"_`,
      `│ Sisa Masa: ${formatRemainingDuration(snap.termRemainingMs)}`,
      `│ Kas Grup : *${formatCompactRupiah(snap.treasuryBalance)}*`,
      "╰───────────────────────────╯",
      "",
      "*Catatan Pemerintahan:*",
      `  ├ Tersalurkan : ${formatCompactRupiah(p.totalDistributed)}`,
      `  ├ Kudeta Gagal: ${String(p.coupsRepelled)}x`,
      `  ├ Anggaran CD : ${snap.budgetCooldownMs > 0 ? formatRemainingDuration(snap.budgetCooldownMs) : "*SIAP* (`.bagianggaran`)"}`,
      `  └ Kudeta CD   : ${snap.coupCooldownMs > 0 ? formatRemainingDuration(snap.coupCooldownMs) : `*TERBUKA* (Lv.${String(COUP_MIN_LEVEL)}, ${formatCompactRupiah(COUP_COST)})`}`,
      "",
      "*Perintah Cepat:* `.bagianggaran` | `.danarakyat` | `.kudeta`",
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

  return {
    text: [
      title,
      `Presiden     : ${tagOf(res.presidentJid)}`,
      `Total Cair   : *${formatRupiah(res.distributedTotal)}*`,
      `Penerima     : ${String(res.recipients.length)} ${recipientSuffix}`,
      `Per Warga    : *+${formatRupiah(res.perMember)}*`,
      `Sisa Kas     : ${formatRupiah(res.remainingTreasury)}`,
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
      "*── [ KUDETA BERHASIL! REZIM BERGANTI ] ──*",
      `Presiden Baru : ${tagOf(res.challengerJid)}`,
      `Digulingkan   : ${tagOf(res.formerPresidentJid)}`,
      `Biaya Aksi    : -${formatRupiah(res.costPaid)} (ke Kas Negara)`,
      `Bonus         : +${String(res.xpGained)} XP`,
      `Masa Jabatan  : 7 Hari`,
      "",
      "Istana kini milikmu! Cek status di *.presiden* atau cairkan subsidi lewat *.bagianggaran*.",
    ].join("\n");

    return {
      scene: "istana_presiden",
      headline: "KUDETA BERHASIL!",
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
    "*── [ KUDETA GAGAL! MASUK PENJARA ] ──*",
    `Pelaku        : ${tagOf(res.challengerJid)}`,
    `Presiden Aman : ${tagOf(res.formerPresidentJid)} (${String(res.coupsRepelled)}x lolos kudeta)`,
    `Dana Hangus   : -${formatRupiah(res.costPaid)} (masuk Kas Negara)`,
    `Hukuman       : Dipenjara *${String(res.jailMinutes)} menit*`,
    "",
    "Ingin bebas cepat? Gunakan *.bebaspenjara*!",
  ].join("\n");

  return {
    scene: "penjara_ronda",
    headline: "KUDETA GAGAL! MASUK SEL",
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
