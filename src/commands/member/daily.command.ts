import type { CommandContext, CommandDefinition } from "../../types/command";
import { DuplicateOperationError } from "../../types/memberEconomy";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { dailyClaimService } from "../../services/member/dailyClaim.service";
import type { DailyClaimResult } from "../../services/member/dailyClaim.service";
import { formatRupiah } from "../../utils/currency";
import { uiBalanceBlock, uiBoldField, uiField, uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../formatters/wealthTax.formatter";

function formatDailyResult(result: DailyClaimResult): string {
  const lines: string[] = [
    uiHeader("BONUS HARIAN"),
    uiBoldField("Uang Diperoleh", `+${formatRupiah(result.moneyGained)}`),
    uiField("Poin Diperoleh", `+${result.pointsGained.toLocaleString("id-ID")} Poin`),
    uiField("XP Diperoleh", `+${result.xpGained.toLocaleString("id-ID")} XP`),
  ];

  if (result.bonusLimitGained > 0) {
    lines.push(uiBoldField("Bonus Limit", `+${String(result.bonusLimitGained)} Limit`));
  }

  lines.push(uiField("Streak Harian", `${String(result.currentStreak)} hari`));
  if (result.autoWealthTaxPaid > 0n) {
    lines.push(
      uiField(
        "Pajak Kekayaan",
        `-${formatRupiah(result.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`,
      ),
    );
  }
  lines.push(
    "",
    uiBalanceBlock([
      { label: "Dompet", value: formatRupiah(result.currentMoney) },
      { label: "Poin", value: `${result.currentPoints.toLocaleString("id-ID")} Poin` },
      { label: "Limit", value: `${String(result.currentLimit)} Limit` },
    ]),
  );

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
