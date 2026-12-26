import { politicsClanAnalyticsService } from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { isBotUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatComparePlayersMessage,
  formatPlayerStatisticsMessage,
  formatTargetRankMessage,
} from "./analytics.formatter";
import { ensureActiveGroup, resolveSender, resolveTargetMember } from "./politicsContext";

async function handleBandingkan(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);
  const targetJid = await resolveTargetMember(context);

  if (!targetJid) {
    await context.reply(
      "Tag atau reply pesan lawan yang ingin dibandingkan.\nContoh: *.bandingkan @anggota*",
    );
    return;
  }
  if (isBotUserJid(context.socket, context.mentionedJids[0], targetJid)) {
    await context.reply("Jangan bandingkan dengan Minji dong, Minji kan asisten grupnya sendiri!");
    return;
  }

  try {
    const res = await politicsClanAnalyticsService.comparePlayers(
      context.chatJid,
      senderJid,
      targetJid,
    );
    await context.reply(formatComparePlayersMessage(res), {
      mentions: [res.left.userJid, res.right.userJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membandingkan profil pemain."));
  }
}

async function handleTargetRank(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await politicsClanAnalyticsService.getTargetRank(context.chatJid, senderJid);
    await context.reply(formatTargetRankMessage(res), { mentions: [res.userJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung target rank."));
  }
}

async function handleStatistik(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const target = (await resolveTargetMember(context)) ?? (await resolveSender(context));
  if (isBotUserJid(context.socket, context.mentionedJids[0], target)) {
    await context.reply("Statistik Minji: 100% Online, 0% Tidur!");
    return;
  }

  try {
    const s = await politicsClanAnalyticsService.getPlayerStatistics(context.chatJid, target);
    await context.reply(formatPlayerStatisticsMessage(s), { mentions: [s.userJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat statistik pemain."));
  }
}

export const analyticsCommands: CommandDefinition[] = [
  {
    name: "bandingkan",
    aliases: ["compare", "versus", "vs"],
    execute: handleBandingkan,
  },
  {
    name: "targetrank",
    aliases: ["cekrank", "nextrank"],
    execute: handleTargetRank,
  },
  {
    name: "statistik",
    aliases: ["statku", "mystat"],
    execute: handleStatistik,
  },
];
