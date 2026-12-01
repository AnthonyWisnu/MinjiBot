import { politicsClanAnalyticsService } from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatClanBuffMessage,
  formatClanUpgradeMessage,
  formatClanWarMessage,
} from "./clanWar.formatter";
import { ensureActiveGroup, resolveSender } from "./politicsContext";

async function handleGengUpgrade(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await politicsClanAnalyticsService.upgradeClan(context.chatJid, senderJid);
    await context.reply(formatClanUpgradeMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal meng-upgrade level geng."));
  }
}

async function handleGengBuff(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await politicsClanAnalyticsService.claimClanBuff(context.chatJid, senderJid);
    await context.reply(formatClanBuffMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengklaim buff geng."));
  }
}

async function handleGengWar(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);
  const targetName = context.argsText.trim();
  if (!targetName) {
    await context.reply(
      "Sebutkan nama geng lawan.\nContoh: *.gengwar Garuda*\nCek daftar geng: *.geng top*",
    );
    return;
  }

  try {
    const res = await politicsClanAnalyticsService.startClanWar(context.chatJid, senderJid, targetName);
    const { text, mentions } = formatClanWarMessage(res);
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan Perang Geng."));
  }
}

export const clanWarCommands: CommandDefinition[] = [
  {
    name: "gengupgrade",
    aliases: ["upgradegeng", "clanupgrade"],
    execute: handleGengUpgrade,
  },
  {
    name: "gengbuff",
    aliases: ["buffgeng", "clanbuff"],
    execute: handleGengBuff,
  },
  {
    name: "gengwar",
    aliases: ["peranggeng", "clanwar"],
    execute: handleGengWar,
  },
];
