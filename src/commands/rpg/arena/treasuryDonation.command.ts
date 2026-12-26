import {
  arenaGiveawayShopService,
  SEDEKAH_MIN_AMOUNT,
} from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRupiah,
  parsePositiveBigIntMoneyInput,
} from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./arenaContext";

async function handleSedekah(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const amount = parsePositiveBigIntMoneyInput(context.args[0]);
  if (!amount) {
    context.markFailed?.("rejected");
    await context.reply(
      `Format: .sedekah <uang>\nContoh: .sedekah 5jt (min ${formatCompactRupiah(SEDEKAH_MIN_AMOUNT)})\nDibagikan acak hingga 10 warga di luar Top 10 Net Worth dan naikkan peringkatmu di *.topdermawan*.`,
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.donateToTreasury(context.chatJid, sender, amount);
    const recipientLines = res.recipients.map(
      (r) => `- ${tagOf(r.userJid)}: *+${formatRupiah(r.amount)}*`,
    );
    const mentions = Array.from(new Set([sender, ...res.recipients.map((r) => r.userJid)]));
    await context.reply(
      [
        "*[ SEDEKAH ACAK NON-TOP-10 ]*",
        `Dermawan: ${tagOf(sender)}`,
        `Disumbangkan: *${formatRupiah(res.amountDonated)}*`,
        `Berkah XP: *+${String(res.xpGained)} XP*`,
        `Total Amalmu: *${formatCompactRupiah(res.totalDonatedAllTime)}* (Cek *.topdermawan*)`,
        `Sisa Dompet: *${formatRupiah(res.currentMoney)}*`,
        "",
        `Penerima Beruntung (${String(res.recipients.length)} warga):`,
        ...recipientLines,
        ...(res.recipients.length < 2 && res.amountDonated >= 10_000_000n
          ? [
              "",
              "_Catatan: Saat ini baru tersedia 1 warga non-Top-10 Net Worth yang tercatat di grup ini._",
            ]
          : []),
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memproses sedekah."));
  }
}

export const treasuryDonationCommands: CommandDefinition[] = [
  { name: "sedekah", aliases: ["donasi", "amal"], execute: handleSedekah },
];
