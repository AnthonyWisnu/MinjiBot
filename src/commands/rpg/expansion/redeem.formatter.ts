import type { GlobalRedeemCode } from "@prisma/client";

import { parseClaimedJids } from "../../../repositories/globalRedeemCode.repository";
import {
  formatRewardLines,
  parseRewardCratesMap,
  parseRewardItemsMap,
} from "../../../services/redeem/globalRedeem.catalog";
import type { RedeemCodeSummary, RedeemResult } from "../../../services/rpg/rpgExpansion.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";

export function formatGroupRedeemCreatedReply(created: {
  code: string;
  rewardLimit: number;
  rewardMoney: bigint;
  maxClaims: number;
}): string {
  return [
    uiHeader("KODE REDEEM DIBUAT"),
    uiBoldField("Kode", created.code),
    uiField("Hadiah", `+${String(created.rewardLimit)} Limit · +${formatRupiah(created.rewardMoney)}`),
    uiField("Kuota", `${String(created.maxClaims)} member`),
    "",
    `Klaim dengan: .redeem ${created.code}`,
  ].join("\n");
}

export function formatGroupRedeemSuccessReply(senderTag: string, res: RedeemResult): string {
  return [
    uiHeader("REDEEM BERHASIL"),
    uiField("Penerima", senderTag),
    uiField("Kode", `*${res.code}* (${String(res.claimsUsed)}/${String(res.maxClaims)})`),
    uiBoldField("Hadiah", `+${String(res.rewardLimit)} Limit · +${formatRupiah(res.rewardMoney)}`),
    "",
    uiField("Dompet", formatRupiah(res.currentMoney)),
    uiField("Limit", String(res.currentLimit)),
  ].join("\n");
}

export function formatCombinedRedeemListReply(
  groupList: RedeemCodeSummary[],
  globalList: GlobalRedeemCode[],
  viewerCandidates: readonly string[] = [],
  now = new Date(),
): string {
  const normViewer = new Set(viewerCandidates.map(normalizeUserJid).filter(Boolean));
  const nowMs = now.getTime();
  const lines: string[] = [uiHeader("DAFTAR KODE REDEEM AKTIF")];

  if (globalList.length > 0) {
    lines.push(uiSection("Kode Event Resmi"));
    for (const item of globalList) {
      const remaining = Math.max(0, item.maxClaims - item.claimedCount);
      const claimedSet = new Set(parseClaimedJids(item.claimedByJids).map(normalizeUserJid).filter(Boolean));
      const alreadyClaimed = Array.from(normViewer).some((j) => claimedSet.has(j));
      const badge = alreadyClaimed ? "[SUDAH KLAIM]" : remaining > 0 ? "[SIAP KLAIM]" : "[HABIS]";
      const expText = item.expiresAt
        ? item.expiresAt.getTime() > nowMs
          ? formatRemainingDuration(item.expiresAt.getTime() - nowMs)
          : "Habis"
        : "Permanen";
      const minLv = item.minLevel > 0 ? `Lv.${String(item.minLevel)}+` : "Bebas";
      const rewards = {
        limit: item.rewardLimit,
        money: item.rewardMoney,
        points: item.rewardPoints,
        xp: item.rewardXp,
        crates: parseRewardCratesMap(item.rewardCrates),
        items: parseRewardItemsMap(item.rewardItems),
      };
      const rewardLines = formatRewardLines(rewards, item.isMystery).map((l) =>
        l.replace(/^•\s*/, "").trim(),
      );
      lines.push(
        uiBullet(`*${item.code}* ${badge} (${String(remaining)}/${String(item.maxClaims)} kuota)`),
        `  Sisa: ${expText} · Syarat: ${minLv}`,
        ...rewardLines.map((rl) => `  ${rl}`),
        `  Klaim: *.redeem ${item.code}*`,
      );
    }
  }

  if (groupList.length > 0) {
    lines.push(uiSection("Kode Grup Ini"));
    for (const item of groupList) {
      const status =
        item.claimsUsed >= item.maxClaims ? "HABIS" : `Sisa ${String(item.maxClaims - item.claimsUsed)}`;
      lines.push(
        uiBullet(`*${item.code}* (${status}) · +${String(item.rewardLimit)} Limit, +${formatCompactRupiah(item.rewardMoney)}`),
      );
    }
  }

  return lines.join("\n");
}
