import { duelService } from "../../../services/rpg/duel.service";
import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  formatCompactRupiah,
  parseBigIntAmountOrAll,
  parsePositiveBigIntMoneyInput,
} from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCasinoCaption,
  formatDuelChallengeMessage,
  formatDuelResultMessage,
} from "./pvpAndCasino.formatter";
import {
  ensureActiveGroup,
  isBotTarget,
  phoneTag,
  resolveCanonicalSender,
  resolveDisplayName,
  resolveTargetMemberJid,
} from "./rpgContext";

async function handleCasino(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const parsedBet = parseBigIntAmountOrAll(context.args[0]);
  if (parsedBet === null) {
    await context.reply(
      uiUsage("KASINO", ".casino <jumlah|all>", [".casino 50rb", ".judi 100rb"]),
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.playCasino(context.chatJid, senderJid, parsedBet);
    const casinoCaption = formatCasinoCaption(res);

    if (res.outcome === "jackpot") {
      const winnerName = resolveDisplayName(context, senderJid, "Sultan");
      await sendEventBannerOrReply(context, {
        scene: "jackpot_sultan",
        headline: "JACKPOT DOUBLE 6!",
        subjectName: winnerName,
        details: [
          `Profit: +${formatCompactRupiah(res.netDelta)}`,
          `Dompet: ${formatCompactRupiah(res.currentMoney)}`,
          `Bonus XP: +${String(res.xpGained)} XP`,
        ],
        targetUserJid: senderJid,
        avatarAltJids: context.senderAltJids,
        caption: casinoCaption,
        mentions: [senderJid],
      });
      return;
    }

    await context.reply(casinoCaption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal bermain casino."));
  }
}

async function handleAcceptDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await duelService.acceptChallenge(context.chatJid, senderJid);
    await context.reply(formatDuelResultMessage(res), {
      mentions: [res.challengerJid, res.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerima tantangan duel."));
  }
}

async function handleRejectDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const cancelled = duelService.rejectChallenge(context.chatJid, senderJid);
    await context.reply(
      `Tantangan duel antara ${phoneTag(cancelled.challengerJid)} dan ${phoneTag(cancelled.opponentJid)} dibatalkan.`,
      { mentions: [cancelled.challengerJid, cancelled.opponentJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membatalkan duel."));
  }
}

async function handleDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const firstArg = (context.args[0] ?? "").toLowerCase();
  if (firstArg === "terima" || firstArg === "acc" || firstArg === "accept") {
    await handleAcceptDuel(context);
    return;
  }
  if (firstArg === "tolak" || firstArg === "batal" || firstArg === "cancel") {
    await handleRejectDuel(context);
    return;
  }

  const targetJid = await resolveTargetMemberJid(context);
  const rawBetArg =
    context.mentionedJids.length > 0
      ? context.args.find((a) => !a.startsWith("@"))
      : context.quoted?.participantJid
        ? context.args[0]
        : context.args[1];
  const betAmount = parsePositiveBigIntMoneyInput(rawBetArg);

  if (!targetJid || betAmount === null) {
    await context.reply(
      uiUsage(
        "DUEL PVP",
        ".duel @anggota <taruhan>",
        [".duel @anggota 50rb"],
        "Terima duel: *.terimaduel* · Tolak: *.tolakduel*",
      ),
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    if (isBotTarget(context, targetJid)) {
      await context.reply("Tidak bisa duel melawan bot. Gunakan .casino untuk melawan bandar!");
      return;
    }

    const pending = await duelService.createChallenge(
      context.chatJid,
      senderJid,
      targetJid,
      betAmount,
    );

    await context.reply(formatDuelChallengeMessage(pending), {
      mentions: [pending.challengerJid, pending.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat tantangan duel."));
  }
}

export const pvpAndCasinoCommands: CommandDefinition[] = [
  { name: "casino", aliases: ["judi"], execute: handleCasino },
  { name: "duel", execute: handleDuel },
  { name: "terimaduel", execute: handleAcceptDuel },
  { name: "tolakduel", execute: handleRejectDuel },
];
