import type { GlobalRedeemCode } from "@prisma/client";

import {
  formatCompactRewardSummary,
  formatRewardLines,
  GLOBAL_REDEEM_PRESETS,
  parseRewardCratesMap,
  parseRewardItemsMap,
} from "../../services/redeem/globalRedeem.catalog";
import type {
  GlobalRedeemBroadcastReport,
  GlobalRedeemResult,
  GlobalRedeemRewards,
} from "../../services/redeem/globalRedeem.types";
import { formatRemainingDuration, formatRupiah } from "../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiSection } from "../../utils/mobileUi";

function formatScopeLabel(scope: string, targetTenantCode: string | null): string {
  if (scope === "GROUP") return `Grup ${targetTenantCode ?? "-"}`;
  if (scope === "NON_GLOBAL") return "Grup Khusus";
  return "Semua Grup Aktif";
}

export function formatSuperRedeemHelp(): string {
  const presetLines = Object.values(GLOBAL_REDEEM_PRESETS).map((p) =>
    uiBullet(`*${p.id}*: ${p.summary}`),
  );
  return [
    uiHeader("EVENT KODE REDEEM SUPER OWNER"),
    "Buat kode dari Private Chat atau Grup (otomatis broadcast tanpa tag all).",
    uiSection("Cara Praktis (Anti-Typo di HP)"),
    uiBullet(".koderedeem wizard (panduan tanya-jawab + preview)"),
    uiBullet(".koderedeem form (template siap salin & edit)"),
    uiBullet(".koderedeem katalog (lihat semua ID peti & item)"),
    uiSection("Kontrol & Revisi"),
    uiBullet(".koderedeem buat <KODE> [opsi...] (atau preset:<nama>)"),
    uiBullet(".koderedeem edit <KODE> [kuota:50] [durasi:48j] [...]"),
    uiBullet(".koderedeem list · info <KODE> · bc <KODE> · stop <KODE>"),
    uiSection("Preset Siap Pakai"),
    ...presetLines,
    uiSection("ID Populer"),
    uiBullet("Peti: common, uncommon, mythic, legendary"),
    uiBullet("Item: batutempa, jampasir, elixir, kapsulpet, makananpet, berlian"),
    uiBullet("Opsi: limit: uang: poin: xp: kuota: minlv: durasi: target: nobc hidetag"),
  ].join("\n");
}

export function formatGlobalCodeCreatedReply(
  record: GlobalRedeemCode,
  rewards: GlobalRedeemRewards,
  report: GlobalRedeemBroadcastReport | null,
  broadcastError?: string,
  now = new Date(),
): string {
  const expText = record.expiresAt
    ? `${formatRemainingDuration(Math.max(0, record.expiresAt.getTime() - now.getTime()))} lagi`
    : "Permanen";
  const rewardLines = formatRewardLines(rewards, record.isMystery);

  let bcStatus = "Tidak dikirim (nobc / bc:off)";
  if (broadcastError) {
    bcStatus = `Gagal auto-broadcast (${broadcastError}). Jalankan ulang: .koderedeem bc ${record.code}`;
  } else if (report) {
    bcStatus = report.useHidetag
      ? `Terkirim ke *${String(report.sentCount)}/${String(report.totalGroups)}* grup (${String(report.totalMentioned)} member ter-hidetag)`
      : `Terkirim ke *${String(report.sentCount)}/${String(report.totalGroups)}* grup (broadcast tanpa tag)`;
  }

  return [
    uiHeader("KODE REDEEM EVENT DIBUAT"),
    uiBoldField("Kode", record.code),
    uiField("Target", formatScopeLabel(record.scope, record.targetTenantCode)),
    uiField("Kuota", `${String(record.maxClaims)} klaim (1x/akun global)`),
    uiField("Min Level", record.minLevel > 0 ? `Lv.${String(record.minLevel)}+` : "Semua level"),
    uiField("Berlaku", expText),
    uiSection("Hadiah"),
    ...rewardLines,
    uiDivider(),
    uiField("Broadcast", bcStatus),
    `Klaim member: .redeem ${record.code}`,
  ].join("\n");
}

export function formatGlobalCodeListReply(records: GlobalRedeemCode[], now = new Date()): string {
  if (records.length === 0) {
    return "Belum ada kode redeem event Super Owner. Buat lewat .koderedeem buat <KODE> preset:weekend";
  }

  const nowMs = now.getTime();
  const lines = records.map((rec) => {
    const expired = rec.expiresAt !== null && rec.expiresAt.getTime() <= nowMs;
    const status = !rec.isActive
      ? "NONAKTIF"
      : expired
        ? "EXPIRED"
        : rec.claimedCount >= rec.maxClaims
          ? "HABIS"
          : `AKTIF ${String(rec.claimedCount)}/${String(rec.maxClaims)}`;
    const summary = formatCompactRewardSummary(
      {
        limit: rec.rewardLimit,
        money: rec.rewardMoney,
        points: rec.rewardPoints,
        xp: rec.rewardXp,
        crates: parseRewardCratesMap(rec.rewardCrates),
        items: parseRewardItemsMap(rec.rewardItems),
      },
      rec.isMystery,
    );
    return uiBullet(`*${rec.code}* [${status}] · ${formatScopeLabel(rec.scope, rec.targetTenantCode)}\n  ${summary}`);
  });

  return [uiHeader("DAFTAR KODE EVENT SUPER OWNER"), "", ...lines].join("\n");
}

export function formatGlobalCodeInfoReply(rec: GlobalRedeemCode, now = new Date()): string {
  const nowMs = now.getTime();
  const expText = !rec.isActive
    ? "Dinonaktifkan"
    : rec.expiresAt === null
      ? "Permanen"
      : rec.expiresAt.getTime() <= nowMs
        ? "Kedaluwarsa"
        : `${formatRemainingDuration(rec.expiresAt.getTime() - nowMs)} lagi`;
  const rewards: GlobalRedeemRewards = {
    limit: rec.rewardLimit,
    money: rec.rewardMoney,
    points: rec.rewardPoints,
    xp: rec.rewardXp,
    crates: parseRewardCratesMap(rec.rewardCrates),
    items: parseRewardItemsMap(rec.rewardItems),
  };

  return [
    uiHeader(`INFO KODE ${rec.code}`),
    uiField("Status", rec.isActive ? "Aktif" : "Nonaktif"),
    uiField("Target", formatScopeLabel(rec.scope, rec.targetTenantCode)),
    uiField("Klaim", `${String(rec.claimedCount)}/${String(rec.maxClaims)}`),
    uiField("Min Level", rec.minLevel > 0 ? `Lv.${String(rec.minLevel)}+` : "Bebas"),
    uiField("Sisa Waktu", expText),
    uiSection("Rincian Hadiah"),
    ...formatRewardLines(rewards, rec.isMystery),
  ].join("\n");
}

export function formatBroadcastReportReply(report: GlobalRedeemBroadcastReport): string {
  const lines = [
    uiHeader("LAPORAN BROADCAST REDEEM"),
    uiBoldField("Kode", report.code),
    uiField("Grup Terkirim", `${String(report.sentCount)}/${String(report.totalGroups)}`),
    uiField("Total Hidetag", `${String(report.totalMentioned)} member`),
    uiField("Gagal", String(report.failedCount)),
  ];
  if (report.failures.length > 0) {
    lines.push(uiSection("Detail Gagal"));
    for (const fail of report.failures.slice(0, 5)) {
      lines.push(uiBullet(`${fail.tenantCode}: ${fail.reason}`));
    }
  }
  return lines.join("\n");
}

export function formatGlobalRedeemSuccessReply(senderTag: string, res: GlobalRedeemResult): string {
  const rewardLines = formatRewardLines(res.rewards, false);
  return [
    uiHeader(res.mysteryTierLabel ? `REDEEM MYSTERY (${res.mysteryTierLabel})` : "REDEEM EVENT BERHASIL"),
    uiField("Penerima", senderTag),
    uiField("Kode", `*${res.code}* (${String(res.claimsUsed)}/${String(res.maxClaims)})`),
    uiSection("Hadiah Diterima"),
    ...rewardLines,
    uiDivider(),
    uiBoldField("Dompet", formatRupiah(res.currentMoney)),
    uiBoldField("Poin", res.currentPoints.toLocaleString("id-ID")),
    uiBoldField("Limit", String(res.currentLimit)),
    uiBoldField("Level", `Lv.${String(res.currentLevel)}`),
  ].join("\n");
}
