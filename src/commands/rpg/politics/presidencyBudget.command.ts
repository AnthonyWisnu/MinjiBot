import {
  BUDGET_DEFAULT_AMOUNT,
  BUDGET_MAX_AMOUNT,
  BUDGET_MIN_AMOUNT,
  DANARAKYAT_DEFAULT_AMOUNT,
  DANARAKYAT_MAX_AMOUNT,
  DANARAKYAT_MIN_AMOUNT,
  type DistributeBudgetResult,
  politicsClanAnalyticsService,
} from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./politicsContext";
import {
  buildCoupBannerOptions,
  formatBudgetDistributionText,
  formatPresidentStatusMessage,
} from "./presidencyBudget.formatter";

interface BudgetDistributionConfig {
  defaultAmount: bigint;
  invalidAmountMessage: string;
  title: string;
  recipientSuffix: string;
  fallbackErrorMessage: string;
  distribute: (chatJid: string, senderJid: string, amount: bigint) => Promise<DistributeBudgetResult>;
}

async function handlePresiden(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const snap = await politicsClanAnalyticsService.getPresidentStatus(context.chatJid);
    const formatted = formatPresidentStatusMessage(snap);
    if (formatted.mentions) {
      await context.reply(formatted.text, { mentions: formatted.mentions });
      return;
    }
    await context.reply(formatted.text);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memeriksa status Presiden Grup."));
  }
}

async function executeBudgetDistribution(
  context: CommandContext,
  config: BudgetDistributionConfig,
): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  let amount = config.defaultAmount;
  if (context.args[0]) {
    const parsed = parsePositiveBigIntMoneyInput(context.args[0]);
    if (parsed === null) {
      await context.reply(config.invalidAmountMessage);
      return;
    }
    amount = parsed;
  }

  try {
    const res = await config.distribute(context.chatJid, senderJid, amount);
    const { text, mentions } = formatBudgetDistributionText(
      config.title,
      config.recipientSuffix,
      res,
    );
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, config.fallbackErrorMessage));
  }
}

async function handleBagiAnggaran(context: CommandContext): Promise<void> {
  await executeBudgetDistribution(context, {
    defaultAmount: BUDGET_DEFAULT_AMOUNT,
    invalidAmountMessage: `Nominal tidak valid (${formatCompactRupiah(BUDGET_MIN_AMOUNT)} - ${formatCompactRupiah(BUDGET_MAX_AMOUNT)}).\nContoh: .bagianggaran 1jt`,
    title: "*── [ PENCAIRAN ANGGARAN PRESIDEN ] ──*",
    recipientSuffix: "warga aktif",
    fallbackErrorMessage: "Gagal mencairkan anggaran Presiden.",
    distribute: (chatJid, senderJid, amount) =>
      politicsClanAnalyticsService.distributeBudget(chatJid, senderJid, amount),
  });
}

async function handleDanaRakyat(context: CommandContext): Promise<void> {
  await executeBudgetDistribution(context, {
    defaultAmount: DANARAKYAT_DEFAULT_AMOUNT,
    invalidAmountMessage: `Nominal tidak valid (${formatCompactRupiah(DANARAKYAT_MIN_AMOUNT)} - ${formatCompactRupiah(DANARAKYAT_MAX_AMOUNT)}).\nContoh: .danarakyat 2jt (harian WIB, khusus Non-Top-10 Net Worth)`,
    title: "*── [ DANA RAKYAT KAS NEGARA (NON-TOP-10) ] ──*",
    recipientSuffix: "warga di luar Top 10 Net Worth",
    fallbackErrorMessage: "Gagal mencairkan Dana Rakyat.",
    distribute: (chatJid, senderJid, amount) =>
      politicsClanAnalyticsService.distributePeopleSubsidy(chatJid, senderJid, amount),
  });
}

async function handleKudeta(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await politicsClanAnalyticsService.attemptCoup(context.chatJid, senderJid);
    await sendEventBannerOrReply(context, buildCoupBannerOptions(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan aksi kudeta."));
  }
}

export const presidencyBudgetCommands: CommandDefinition[] = [
  {
    name: "presiden",
    aliases: ["istana", "cekpresiden"],
    execute: handlePresiden,
  },
  {
    name: "bagianggaran",
    aliases: ["subsidi", "anggaran"],
    execute: handleBagiAnggaran,
  },
  {
    name: "danarakyat",
    aliases: ["subsidirakyat", "subsidikas", "bansospresiden"],
    execute: handleDanaRakyat,
  },
  {
    name: "kudeta",
    aliases: ["gulingkan", "rebuttahta"],
    execute: handleKudeta,
  },
];
