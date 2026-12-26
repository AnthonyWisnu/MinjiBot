import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, getPushOrPhone, resolveSender } from "./careerContext";
import {
  formatPrestigeOverviewMessage,
  formatRebirthCaption,
  formatTopPrestigeMessage,
} from "./prestigeAndRebirth.formatter";

async function handlePrestige(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const info = await careerPrestigeService.getPrestigeOverview(context.chatJid, sender);
    await context.reply(formatPrestigeOverviewMessage(sender, info), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat info prestige."));
  }
}

async function handleRebirth(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.performRebirth(context.chatJid, sender);
    const caption = formatRebirthCaption(sender, res);

    await sendEventBannerOrReply(context, {
      scene: "jackpot_sultan",
      headline: `PRESTIGE BINTANG ${String(res.newPrestige)} UNLOCKED!`,
      subjectName: getPushOrPhone(context, sender),
      details: [
        `Boost XP Musiman: +${String(res.newBoostPercent)}% XP (+Legacy Star)`,
        `Bonus: +${String(res.limitBonus)} Limit & +${String(res.pointsBonus)} Poin`,
        `Biaya: ${formatCompactRupiah(res.costPaid)}`,
      ],
      targetUserJid: sender,
      avatarAltJids: context.senderAltJids,
      caption,
      mentions: [sender],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melakukan rebirth."));
  }
}

async function handleTopRebirth(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const rows = await careerPrestigeService.listTopPrestige(context.chatJid, 10);
    if (rows.length === 0) {
      await context.reply(
        "Belum ada member yang mencapai Prestige. Ketik *.prestige* untuk melihat syaratnya!",
      );
      return;
    }
    const mentions = rows.map((r) => r.userJid);
    await context.reply(formatTopPrestigeMessage(rows), { mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat top prestige."));
  }
}

export const prestigeAndRebirthCommands: CommandDefinition[] = [
  { name: "prestige", execute: handlePrestige },
  { name: "rebirth", execute: handleRebirth },
  { name: "toprebirth", execute: handleTopRebirth },
];
