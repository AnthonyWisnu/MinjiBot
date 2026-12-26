import type { CommandContext, CommandDefinition } from "../../types/command";
import { DuplicateOperationError } from "../../types/memberEconomy";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { dailyClaimService } from "../../services/member/dailyClaim.service";
import type { DailyClaimResult } from "../../services/member/dailyClaim.service";
import { formatRupiah } from "../../utils/currency";
import { formatUserSafeError } from "../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../formatters/wealthTax.formatter";

function formatDailyResult(result: DailyClaimResult): string {
  const lines: string[] = [
    "*[ BONUS HARIAN ]*",
    `Uang diperoleh: +${formatRupiah(result.moneyGained)}`,
    `Poin diperoleh: +${result.pointsGained.toLocaleString("id-ID")} Poin`,
    `XP diperoleh: +${result.xpGained.toLocaleString("id-ID")} XP`,
  ];

  if (result.bonusLimitGained > 0) {
    lines.push(`Bonus limit: +${String(result.bonusLimitGained)} Limit`);
  }

  lines.push(`Streak harian: ${String(result.currentStreak)} hari`);
  if (result.autoWealthTaxPaid > 0n) {
    lines.push(`Pajak kekayaan: -${formatRupiah(result.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`);
  }
  lines.push(`Dompet: ${formatRupiah(result.currentMoney)} | Poin: ${result.currentPoints.toLocaleString("id-ID")} Poin | Limit: ${String(result.currentLimit)} Limit`);

  return lines.join("\n");
}

async function executeDaily(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    context.markFailed?.("rejected");
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  try {
    const senderJid = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.senderUserJid,
      context.senderAltJids,
    );
    const result = await dailyClaimService.claimDaily(
      context.chatJid,
      senderJid || context.senderUserJid,
    );
    await context.reply(formatDailyResult(result));
  } catch (error: unknown) {
    if (error instanceof DuplicateOperationError) {
      context.markFailed?.("rejected");
      await context.reply("Bonus harian sudah diambil hari ini. Coba lagi besok.");
      return;
    }
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil bonus harian. Silakan coba lagi."));
  }
}

export const dailyCommand: CommandDefinition = {
  name: "daily",
  aliases: ["claim"],
  execute: executeDaily,
};
