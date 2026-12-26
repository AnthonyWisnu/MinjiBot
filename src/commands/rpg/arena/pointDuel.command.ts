import {
  arenaGiveawayShopService,
  POINT_DUEL_MIN_BET,
} from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { isBotUserJid } from "../../../utils/jid";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  extractTargetedAmountArg,
  resolveSender,
  resolveTargetMember,
} from "./arenaContext";
import {
  formatPointDuelCancelledMessage,
  formatPointDuelChallengeMessage,
  formatPointDuelResultMessage,
} from "./pointDuel.formatter";

async function handleDuelPoin(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const targetJid = await resolveTargetMember(context);
  const rawPtsArg = extractTargetedAmountArg(context);
  const betPoints = rawPtsArg ? Number.parseInt(rawPtsArg, 10) : NaN;

  if (!targetJid || !Number.isInteger(betPoints)) {
    await context.reply(
      uiUsage(
        "DUEL POIN",
        ".duelpoin @anggota <poin>",
        [`.duelpoin @teman 100 (min ${String(POINT_DUEL_MIN_BET)} Poin)`],
        "Terima: *.terimaduelpoin* · Tolak: *.tolakduelpoin*",
      ),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    if (
      isBotUserJid(
        context.socket,
        context.mentionedJids[0],
        context.quoted?.participantJid,
        targetJid,
      )
    ) {
      await context.reply("Tidak bisa duel poin melawan bot! Tag member lain di grup.");
      return;
    }

    const pending = await arenaGiveawayShopService.createPointDuel(
      context.chatJid,
      sender,
      targetJid,
      betPoints,
    );
    await context.reply(formatPointDuelChallengeMessage(pending), {
      mentions: [pending.challengerJid, pending.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat tantangan duel poin."));
  }
}

async function handleTerimaDuelPoin(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.acceptPointDuel(context.chatJid, sender);
    await context.reply(formatPointDuelResultMessage(res), {
      mentions: [res.challengerJid, res.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerima duel poin."));
  }
}

async function handleTolakDuelPoin(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const cancelled = arenaGiveawayShopService.rejectPointDuel(context.chatJid, sender);
    await context.reply(formatPointDuelCancelledMessage(cancelled), {
      mentions: [cancelled.challengerJid, cancelled.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membatalkan duel poin."));
  }
}

export const pointDuelCommands: CommandDefinition[] = [
  { name: "duelpoin", execute: handleDuelPoin },
  { name: "terimaduelpoin", execute: handleTerimaDuelPoin },
  { name: "tolakduelpoin", execute: handleTolakDuelPoin },
];
