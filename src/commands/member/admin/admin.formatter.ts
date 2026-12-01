import type { TenantGroup } from "@prisma/client";

import type {
  AdminResult,
  MaxAccountResult,
  MemberInfo,
  MoneyAdminResult,
} from "../../../services/member/memberAdmin.service";
import { DEPOSITO_DAILY_INTEREST_PERCENT } from "../../../services/rpg/rpgExpansionCatalog";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";

function formatTargetMention(targetJid: string): string {
  return `@${normalizeUserJid(targetJid).split("@")[0] ?? targetJid}`;
}

export function formatAdminResult(result: AdminResult): string {
  return [
    "Koreksi berhasil.",
    "",
    uiField("Target", formatTargetMention(result.targetJid)),
    uiField("Aset", result.asset),
    uiField("Sebelum", result.before.toLocaleString("id-ID")),
    uiField("Sesudah", result.after.toLocaleString("id-ID")),
  ].join("\n");
}

export function formatMemberInfoReply(target: string, info: MemberInfo): string {
  const { profile, rank } = info;
  const winRate =
    profile.totalGamesPlayed > 0
      ? `${String(profile.totalGamesWon)} / ${String(profile.totalGamesPlayed)}`
      : "0 / 0";

  return [
    `Info member: ${formatTargetMention(target)}`,
    "",
    uiField("Poin", profile.pointsBalance.toLocaleString("id-ID")),
    uiField("Limit", String(profile.limitBalance)),
    uiField("XP", profile.experience.toLocaleString("id-ID")),
    uiField("Rank", rank),
    uiField("Streak", `${String(profile.currentStreak)} hari`),
    uiField("Menang", `${winRate} game`),
  ].join("\n");
}

export function formatAddLimitAllReply(
  targetTenant: TenantGroup,
  amount: number,
  affectedCount: number,
): string {
  const groupName = targetTenant.name ?? "-";
  return [
    "Limit berhasil ditambahkan ke semua member.",
    "",
    uiField("Grup", groupName),
    uiField("Kode Grup", targetTenant.tenantCode),
    uiField("Tambahan", `+${String(amount)} limit`),
    uiField("Total Member", `${String(affectedCount)} member`),
  ].join("\n");
}

export function formatMoneyMutationReply(title: string, res: MoneyAdminResult): string {
  return [
    title,
    "",
    uiField("Target", formatTargetMention(res.targetJid)),
    uiField("Aset", res.asset),
    uiField("Sebelum", formatRupiah(res.before)),
    uiField("Sesudah", formatRupiah(res.after)),
  ].join("\n");
}

export function formatMaxAkunReply(res: MaxAccountResult): string {
  const depRate = String(DEPOSITO_DAILY_INTEREST_PERCENT).replace(".", ",");
  return [
    uiHeader("AKUN MAXIMAL BERHASIL (SKALA V3)"),
    uiField("Target", formatTargetMention(res.targetJid)),
    uiBoldField("Level", `Lv.${String(res.level)} (${res.experience.toLocaleString("id-ID")} XP | Immortal [MAX])`),
    `Dompet: ${formatCompactRupiah(res.moneyBalance)} | Bank: ${formatCompactRupiah(res.bankBalance)}`,
    `Deposito: ${formatCompactRupiah(res.depositoPrincipal)} (${depRate}%/hr)`,
    "Investasi: Portofolio Saham (Rp 2 M) & Kripto (Rp 1 M) penuh",
    uiField("Properti", `${String(res.propertiesCount)} unit (Semua Tier Max)`),
    `Poin/Limit: ${res.pointsBalance.toLocaleString("id-ID")} Poin | ${res.limitBalance.toLocaleString("id-ID")} Limit`,
    "RPG V3: 3 Prestige, 5 Skill 150/150, 6 Pet Stage 4 Lv.50, 4 Alat Lv.50 Divine, Slot Waifu 4/4",
  ].join("\n");
}
