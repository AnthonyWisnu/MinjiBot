import type { CommandContext, CommandDefinition } from "../../types/command";
import { InsufficientPointsError, InvalidAmountError } from "../../types/memberEconomy";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import {
  limitPurchaseService,
  LIMIT_PRICE_POINTS,
} from "../../services/member/limitPurchase.service";
import type { LimitPurchaseResult } from "../../services/member/limitPurchase.service";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

function formatPurchaseResult(result: LimitPurchaseResult): string {
  return [
    uiHeader("BELI LIMIT BERHASIL"),
    uiBoldField("Limit dibeli", `${String(result.limitsBought)} Limit`),
    uiField("Poin digunakan", `${result.pointsSpent.toLocaleString("id-ID")} Poin`),
    uiField("Sisa Poin", `${result.currentPoints.toLocaleString("id-ID")} Poin`),
    uiField("Total Limit", `${String(result.currentLimit)} Limit`),
  ].join("\n");
}

async function executeLimitPurchase(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    context.markFailed?.("rejected");
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const rawAmount = context.args[0];
  if (!rawAmount) {
    context.markFailed?.("rejected");
    await context.reply(
      uiUsage(
        "BELI LIMIT",
        ".belilimit <jumlah>",
        [".belilimit 2", ".buyall"],
        `Harga: ${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} Poin per 1 Limit.`,
      ),
    );
    return;
  }

  const amount = parseInt(rawAmount, 10);

  try {
    const senderJid = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.senderUserJid,
      context.senderAltJids,
    );
    const result = await limitPurchaseService.buyLimit(
      context.chatJid,
      senderJid || context.senderUserJid,
      amount,
    );
    await context.reply(formatPurchaseResult(result));
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage("BELI LIMIT", ".belilimit <jumlah>", [".belilimit 2"], "Masukkan bilangan bulat positif."),
      );
      return;
    }
    if (error instanceof InsufficientPointsError) {
      context.markFailed?.("rejected");
      await context.reply(
        error.message ||
          `Poin tidak cukup. Harga ${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} Poin per limit.`,
      );
      return;
    }
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal membeli limit. Silakan coba lagi."));
  }
}

async function executeBuyAllLimits(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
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
    const result = await limitPurchaseService.buyAllLimits(
      context.chatJid,
      senderJid || context.senderUserJid,
    );
    await context.reply(formatPurchaseResult(result));
  } catch (error: unknown) {
    if (error instanceof InsufficientPointsError) {
      context.markFailed?.("rejected");
      await context.reply(
        error.message ||
          `Poin tidak cukup. Harga ${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} Poin per limit.`,
      );
      return;
    }
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal membeli limit. Silakan coba lagi."));
  }
}

export const limitPurchaseCommand: CommandDefinition = {
  name: "belilimit",
  aliases: ["buy"],
  execute: executeLimitPurchase,
};

export const limitPurchaseCommands: CommandDefinition[] = [
  limitPurchaseCommand,
  {
    name: "buyall",
    aliases: ["belilimitall"],
    execute: executeBuyAllLimits,
  },
];
