import { levelService } from "../../services/member/level.service";
import { PeriodicCooldownError, periodicRewardService } from "../../services/member/periodicReward.service";
import { EXCHANGE_MONEY_PER_POINT, walletBankService } from "../../services/member/walletBank.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { InsufficientBankError, InsufficientMoneyError, InvalidAmountError } from "../../types/memberEconomy";
import {
  formatRemainingDuration,
  formatRupiah,
  parseBigIntAmountOrAll,
  parsePositiveMoneyInput,
} from "../../utils/currency";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import { ensureActiveGroup, resolveCanonicalSender } from "./wallet/walletContext";
import { handleTransferMoney } from "./wallet/transfer";
import {
  formatDepositReply,
  formatExchangeReply,
  formatLevelUpStatusReply,
  formatLevelUpSuccessReply,
  formatPeriodicRewardReply,
  formatWithdrawReply,
} from "./wallet/wallet.formatter";

async function handleDeposit(context: CommandContext, forceAll = false): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsed = forceAll ? "all" : parseBigIntAmountOrAll(context.args[0]);
  if (parsed === null) {
    await context.reply(
      uiUsage("SETOR KE BANK", ".atm <jumlah|all>", [".atm 50rb", ".atm all", ".atmall"]),
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await walletBankService.depositToBank(context.chatJid, senderJid, parsed);
    await context.reply(formatDepositReply(result));
  } catch (error: unknown) {
    if (error instanceof InsufficientMoneyError || error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal menyetor uang ke Bank."));
  }
}

async function handleWithdraw(context: CommandContext, forceAll = false): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsed = forceAll ? "all" : parseBigIntAmountOrAll(context.args[0]);
  if (parsed === null) {
    await context.reply(
      uiUsage("TARIK DARI BANK", ".pull <jumlah|all>", [".pull 25rb", ".pull all", ".pullall"]),
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await walletBankService.withdrawFromBank(context.chatJid, senderJid, parsed);
    await context.reply(formatWithdrawReply(result));
  } catch (error: unknown) {
    if (error instanceof InsufficientBankError || error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal menarik uang dari Bank."));
  }
}

async function handleExchangeMoneyToPoints(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const pointsAmount = parsePositiveMoneyInput(context.args[0]);
  if (pointsAmount === null) {
    await context.reply(
      uiUsage(
        "TUKAR POIN",
        ".tukar <jumlah poin>",
        [".tukar 10"],
        `Kurs: ${formatRupiah(EXCHANGE_MONEY_PER_POINT)} = 1 Poin.`,
      ),
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await walletBankService.exchangeMoneyToPoints(context.chatJid, senderJid, pointsAmount);
    await context.reply(formatExchangeReply(result));
  } catch (error: unknown) {
    if (error instanceof InsufficientMoneyError || error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal menukar uang ke poin."));
  }
}

async function handlePeriodicReward(
  context: CommandContext,
  period: "weekly" | "monthly",
): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const label = period === "weekly" ? "MINGGUAN" : "BULANAN";

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result =
      period === "weekly"
        ? await periodicRewardService.claimWeekly(context.chatJid, senderJid)
        : await periodicRewardService.claimMonthly(context.chatJid, senderJid);
    await context.reply(formatPeriodicRewardReply(label, result));
  } catch (error: unknown) {
    if (error instanceof PeriodicCooldownError) {
      const waitStr = formatRemainingDuration(error.remainingMs);
      const periodText = period === "weekly" ? "mingguan" : "bulanan";
      await context.reply(`Bonus ${periodText} sudah diambil. Kamu bisa klaim lagi dalam *${waitStr}*.`);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal mengambil bonus berkala."));
  }
}

async function handleLevelUp(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await levelService.claimLevelUp(context.chatJid, senderJid);
    if (!result.leveledUp) {
      const needed = Math.max(0, result.nextLevelXp - result.currentXp);
      await context.reply(formatLevelUpStatusReply(result, needed));
      return;
    }
    const phone = senderJid.split("@")[0] ?? senderJid;
    await context.reply(formatLevelUpSuccessReply(phone, result), { mentions: [senderJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses level up."));
  }
}

export const walletCommands: CommandDefinition[] = [
  { name: "atm", aliases: ["nabung", "setor", "deposit"], execute: (context) => handleDeposit(context, false) },
  { name: "atmall", execute: (context) => handleDeposit(context, true) },
  { name: "pull", aliases: ["tarik", "withdraw"], execute: (context) => handleWithdraw(context, false) },
  { name: "pullall", execute: (context) => handleWithdraw(context, true) },
  { name: "transfer", aliases: ["tf", "kirimuang"], execute: handleTransferMoney },
  { name: "tukar", aliases: ["tukarpoin", "exchange"], execute: handleExchangeMoneyToPoints },
  { name: "weekly", aliases: ["mingguan"], execute: (context) => handlePeriodicReward(context, "weekly") },
  { name: "monthly", aliases: ["bulanan"], execute: (context) => handlePeriodicReward(context, "monthly") },
  { name: "levelup", aliases: ["lvlup"], execute: handleLevelUp },
];
