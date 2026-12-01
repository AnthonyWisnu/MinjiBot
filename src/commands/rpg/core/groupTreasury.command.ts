import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatBansosMessage,
  formatIndividualTaxFailMessage,
  formatIndividualTaxSuccessMessage,
  formatTreasuryOverviewMessage,
} from "./groupTreasury.formatter";
import {
  ensureActiveGroup,
  isBotTarget,
  resolveCanonicalSender,
  resolveTargetMemberJid,
} from "./rpgContext";
import { handleTopWealthTax } from "./wealthTax.command";
import { parseTaxPercent } from "./wealthTax.parser";

async function handleTax(context: CommandContext): Promise<void> {
  // Private chat (.pajak <kode> <persen>) selalu diarahkan ke Pajak Top 10 Owner/Super Owner
  if (!context.isGroup) {
    await handleTopWealthTax(context);
    return;
  }

  // Di dalam grup: jika tanpa @mention/reply & argumen berbentuk persentase / <kode> <persen> -> Pajak Top 10
  const hasExplicitTarget =
    context.mentionedJids.length > 0 || Boolean(context.quoted?.participantJid);
  if (!hasExplicitTarget && context.args.length > 0) {
    const firstPct = parseTaxPercent(context.args[0]);
    const secondPct = parseTaxPercent(context.args[1]);
    const looksLikeSinglePct = context.args.length === 1 && firstPct !== null && firstPct <= 100;
    const looksLikeCodeAndPct =
      context.args.length >= 2 && secondPct !== null && !/^\d{8,15}$/.test(context.args[0] ?? "");
    if (looksLikeSinglePct || looksLikeCodeAndPct) {
      await handleTopWealthTax(context);
      return;
    }
  }

  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const targetJid = await resolveTargetMemberJid(context);
    if (!targetJid) {
      const treasury = await rpgEconomyService.getGroupTreasury(context.chatJid);
      await context.reply(formatTreasuryOverviewMessage(treasury));
      return;
    }

    const senderJid = await resolveCanonicalSender(context);
    if (isBotTarget(context, targetJid)) {
      await context.reply("Bot bebas pajak ya, cari member sultan lain!");
      return;
    }

    const res = await rpgEconomyService.collectTax(context.chatJid, senderJid, targetJid);
    if (!res.success) {
      await context.reply(formatIndividualTaxFailMessage(targetJid, res), {
        mentions: [senderJid, targetJid],
      });
      return;
    }

    await context.reply(formatIndividualTaxSuccessMessage(senderJid, targetJid, res), {
      mentions: [senderJid, targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses pajak."));
  }
}

async function handleBansos(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.claimBansos(context.chatJid, senderJid);
    await context.reply(formatBansosMessage(senderJid, res), {
      mentions: [senderJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencairkan bansos."));
  }
}

export const groupTreasuryCommands: CommandDefinition[] = [
  { name: "pajak", aliases: ["kas"], execute: handleTax },
  { name: "bansos", aliases: ["bansosharian"], execute: handleBansos },
];
