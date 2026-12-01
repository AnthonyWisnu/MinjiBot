import { groupEconomyControlService } from "../../../services/rpg/groupEconomyControl.service";
import type { CommandContext } from "../../../types/command";
import { absBigInt, formatCompactRupiah, formatRemainingDuration } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, tagOf, canManageGroupEconomyControl } from "./groupEconomyContext";

// ==================== 1. DASHBOARD EKONOMI & INFLASI GRUP ====================

export async function handleEkonomiGrup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const allowed = await canManageGroupEconomyControl(context);
  if (!allowed) {
    await context.reply(
      "Dashboard *.ekonomigrup* hanya bisa diakses oleh Admin Grup, Tenant Admin, atau Owner.",
    );
    return;
  }

  try {
    const rep = await groupEconomyControlService.getGroupEconomyReport(context.chatJid);
    const netSign = rep.netFlow24h >= 0n ? "+" : "-";
    const top3Lines =
      rep.top3Holders.length > 0
        ? rep.top3Holders.map(
            (h, i) => `${String(i + 1)}. ${tagOf(h.userJid)}, *${formatCompactRupiah(h.wealth)}*`,
          )
        : ["Belum ada data kekayaan member."];
    const mentions = rep.top3Holders.map((h) => h.userJid);

    const xpLine = rep.activeXpEvent
      ? `*AKTIF ${String(rep.activeXpEvent.multiplier)}x XP* (sisa ${formatRemainingDuration(Math.max(0, rep.activeXpEvent.endsAt - Date.now()))})`
      : "Tidak aktif (.eventxp <durasi>)";

    await context.reply(
      [
        "*── [ EKONOMI & INFLASI GRUP ] ──*",
        `Status       : *${rep.healthStatus}*`,
        `Member       : ${String(rep.totalMembers)} total (${String(rep.activeMembers7d)} aktif 7 hari)`,
        `Kas Negara   : *${formatCompactRupiah(rep.treasuryBalance)}*`,
        "",
        "*Peredaran Uang (M2 Grup):*",
        `• Total Beredar : *${formatCompactRupiah(rep.totalMoneySupply)}*`,
        `• Dompet Warga  : ${formatCompactRupiah(rep.totalWallet)}`,
        `• Bank / ATM    : ${formatCompactRupiah(rep.totalBank)}`,
        `• Deposito      : ${formatCompactRupiah(rep.totalDeposito)}`,
        `• Kas Geng      : ${formatCompactRupiah(rep.totalClanTreasury)}`,
        `• Total Utang   : ${formatCompactRupiah(rep.totalLoanDebt)}`,
        `• Poin / Limit  : ${rep.totalPoints.toLocaleString("id-ID")} Poin | ${rep.totalLimits.toLocaleString("id-ID")} Limit`,
        "",
        "*Distribusi & Kesenjangan:*",
        `• Rata-rata     : ${formatCompactRupiah(rep.averageWealth)} / member`,
        `• Median        : ${formatCompactRupiah(rep.medianWealth)}`,
        `• Porsi Top 3   : *${String(rep.top3ConcentrationPercent)}%* dari total uang beredar`,
        ...top3Lines,
        "",
        `*Arus Uang 24 Jam (${String(rep.txCount24h)} transaksi):*`,
        `• Uang Masuk    : +${formatCompactRupiah(rep.inflow24h)}`,
        `• Money Sink    : -${formatCompactRupiah(rep.outflow24h)}`,
        `• Net Flow 24j  : *${netSign}${formatCompactRupiah(absBigInt(rep.netFlow24h))}*`,
        `• Event XP      : ${xpLine}`,
        "",
        "*Rekomendasi:*",
        ...rep.recommendations.map((r) => `• ${r}`),
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat dashboard ekonomi grup."));
  }
}
