import type { TenantGroup } from "@prisma/client";

import type {
  AdminResult,
  MaxAccountResult,
  MemberInfo,
  MoneyAdminResult,
} from "../../../services/member/memberAdmin.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";

function formatTargetMention(targetJid: string): string {
  return `@${normalizeUserJid(targetJid).split("@")[0] ?? targetJid}`;
}

export function formatAdminResult(result: AdminResult): string {
  return [
    "Koreksi berhasil.",
    "",
    `Target      : ${formatTargetMention(result.targetJid)}`,
    `Aset        : ${result.asset}`,
    `Sebelum     : ${result.before.toLocaleString("id-ID")}`,
    `Sesudah     : ${result.after.toLocaleString("id-ID")}`,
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
    `Poin    : ${profile.pointsBalance.toLocaleString("id-ID")}`,
    `Limit   : ${String(profile.limitBalance)}`,
    `XP      : ${profile.experience.toLocaleString("id-ID")}`,
    `Rank    : ${rank}`,
    `Streak  : ${String(profile.currentStreak)} hari`,
    `Menang  : ${winRate} game`,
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
    `Grup         : ${groupName}`,
    `Kode Grup    : ${targetTenant.tenantCode}`,
    `Tambahan     : +${String(amount)} limit`,
    `Total Member : ${String(affectedCount)} member`,
  ].join("\n");
}

export function formatMoneyMutationReply(title: string, res: MoneyAdminResult): string {
  return [
    title,
    "",
    `Target  : ${formatTargetMention(res.targetJid)}`,
    `Aset    : ${res.asset}`,
    `Sebelum : ${formatRupiah(res.before)}`,
    `Sesudah : ${formatRupiah(res.after)}`,
  ].join("\n");
}

export function formatMaxAkunReply(res: MaxAccountResult): string {
  return [
    "*[ AKUN MAXIMAL BERHASIL (SKALA V3) ]*",
    `Target: ${formatTargetMention(res.targetJid)}`,
    `Level: Lv.*${String(res.level)}* (${res.experience.toLocaleString("id-ID")} XP | Immortal [MAX])`,
    `Dompet: ${formatCompactRupiah(res.moneyBalance)} | Bank: ${formatCompactRupiah(res.bankBalance)}`,
    `Deposito: ${formatCompactRupiah(res.depositoPrincipal)} (0,6%/hr)`,
    "Investasi: Portofolio Saham (Rp 2 M) & Kripto (Rp 1 M) penuh",
    `Properti: ${String(res.propertiesCount)} unit (Semua Tier Max)`,
    `Poin/Limit: ${res.pointsBalance.toLocaleString("id-ID")} Poin | ${res.limitBalance.toLocaleString("id-ID")} Limit`,
    "RPG V3: 3 Prestige, 5 Skill 150/150, 6 Pet Stage 4 Lv.50, 4 Alat Lv.50 Divine, Slot Waifu 4/4",
  ].join("\n");
}
