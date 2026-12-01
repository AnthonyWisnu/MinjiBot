import { avatarService } from "../../../services/media/avatar.service";
import { eventBannerService } from "../../../services/media/eventBanner.service";
import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  getPushOrPhone,
  resolveOptionalTarget,
  resolveSender,
} from "./careerContext";
import { formatBlackCardCaption, formatNetWorthMessage } from "./wealthFlex.formatter";

async function handleFlex(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const target = await resolveOptionalTarget(context);
    const summary = await careerPrestigeService.getAssetSummary(context.chatJid, target);
    const memberName =
      target === (await resolveSender(context))
        ? getPushOrPhone(context, target)
        : (target.split("@")[0] ?? "Sultan");

    const avatarBuffer = await avatarService
      .getAvatarWithFallback(context.socket, target, [])
      .catch(() => null);

    const cardPng = await eventBannerService.renderSultanBlackCard({
      memberName,
      customTitle: summary.customTitle,
      rank: summary.rank,
      level: summary.level,
      prestige: summary.prestige,
      netWorth: summary.netWorth,
      cashBalance: summary.moneyBalance,
      bankBalance: summary.bankBalance + summary.depositoValue,
      investAndAssetValue:
        summary.stocksValue + summary.cryptoValue + summary.propertyValue + summary.startupValuation,
      wealthPosition: summary.wealthPosition,
      avatarBuffer,
      themeId: summary.profileTheme,
      featuredPet: summary.featuredPet
        ? { label: summary.featuredPet.label, level: summary.featuredPet.level }
        : null,
    });

    const caption = formatBlackCardCaption(target, summary);

    const rawSocket = (context as { socket?: unknown }).socket as {
      sendMessage?: (
        chatJid: string,
        content: { image: Buffer; caption: string; mentions?: string[] },
        opts?: { quoted?: unknown },
      ) => Promise<unknown>;
    };

    if (typeof rawSocket.sendMessage === "function") {
      await rawSocket.sendMessage(
        context.chatJid,
        { image: cardPng, caption, mentions: [target] },
        { quoted: context.message },
      );
      return;
    }

    await context.reply(caption, { mentions: [target] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencetak Black Card Sultan."));
  }
}

async function handleCekAset(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const target = await resolveOptionalTarget(context);
    const summary = await careerPrestigeService.getAssetSummary(context.chatJid, target);
    await context.reply(formatNetWorthMessage(target, summary), { mentions: [target] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung kekayaan bersih."));
  }
}

export const wealthFlexCommands: CommandDefinition[] = [
  { name: "flex", aliases: ["sultancard", "blackcard"], execute: handleFlex },
  { name: "networth", aliases: ["cekaset"], execute: handleCekAset },
];
