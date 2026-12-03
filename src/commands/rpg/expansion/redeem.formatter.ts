import type { GlobalRedeemCode } from "@prisma/client";

import {
  formatCompactRewardSummary,
  parseRewardCratesMap,
  parseRewardItemsMap,
} from "../../../services/redeem/globalRedeem.catalog";
import type {
  RedeemCodeSummary,
  RedeemResult,
} from "../../../services/rpg/rpgExpansion.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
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
    uiField("Hadiah", `+${String(created.rewardLimit)} Limit | +${formatRupiah(created.rewardMoney)}`),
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
    uiBoldField("Hadiah", `+${String(res.rewardLimit)} Limit | +${formatRupiah(res.rewardMoney)}`),
    "",
    uiField("Dompet", formatRupiah(res.currentMoney)),
    uiField("Limit", String(res.currentLimit)),
  ].join("\n");
}

export function formatCombinedRedeemListReply(
  groupList: RedeemCodeSummary[],
  globalList: GlobalRedeemCode[],
): string {
  const lines: string[] = [uiHeader("DAFTAR KODE REDEEM")];
  if (groupList.length > 0) {
    lines.push(uiSection("Kode Grup"));
    for (const item of groupList) {
      const status =
        item.claimsUsed >= item.maxClaims ? "HABIS" : `Sisa ${String(item.maxClaims - item.claimsUsed)}`;
      lines.push(
        uiBullet(`*${item.code}* (${status}) | +${String(item.rewardLimit)} Limit, +${formatCompactRupiah(item.rewardMoney)}`),
      );
    }
  }
  if (globalList.length > 0) {
    lines.push(uiSection("Event Super Owner"));
    for (const item of globalList) {
      const remaining = Math.max(0, item.maxClaims - item.claimedCount);
      const summary = formatCompactRewardSummary(
        {
          limit: item.rewardLimit,
          money: item.rewardMoney,
          points: item.rewardPoints,
          xp: item.rewardXp,
          crates: parseRewardCratesMap(item.rewardCrates),
          items: parseRewardItemsMap(item.rewardItems),
        },
        item.isMystery,
      );
      lines.push(uiBullet(`*${item.code}* (Sisa ${String(remaining)}) | ${summary}`));
    }
  }
  return lines.join("\n");
}
