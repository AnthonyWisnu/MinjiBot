import {
  arenaGiveawayShopService,
  PET_ARENA_MIN_BET,
} from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { isBotUserJid } from "../../../utils/jid";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  extractTargetedAmountArg,
  resolveSender,
  resolveTargetMember,
  tagOf,
} from "./arenaContext";
import {
  formatPetArenaChallengeMessage,
  formatPetArenaResultMessage,
} from "./petArena.formatter";

export async function handleSabungPet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = context.args[0]?.toLowerCase() ?? "";

  if (sub === "terima" || sub === "accept" || sub === "gas" || sub === "ok") {
    try {
      const sender = await resolveSender(context);
      const res = await arenaGiveawayShopService.acceptPetArenaChallenge(context.chatJid, sender);
      await context.reply(formatPetArenaResultMessage(res), {
        mentions: [res.challengerJid, res.opponentJid],
      });
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal menerima tantangan sabung pet."));
    }
    return;
  }

  if (sub === "tolak" || sub === "decline" || sub === "batal" || sub === "cancel") {
    try {
      const sender = await resolveSender(context);
      const cancelled = arenaGiveawayShopService.rejectPetArenaChallenge(context.chatJid, sender);
      await context.reply(
        `Tantangan sabung pet antara ${tagOf(cancelled.challengerJid)} dan ${tagOf(cancelled.opponentJid)} dibatalkan.`,
        { mentions: [cancelled.challengerJid, cancelled.opponentJid] },
      );
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal membatalkan sabung pet."));
    }
    return;
  }

  const targetJid = await resolveTargetMember(context);
  const bet = parsePositiveBigIntMoneyInput(extractTargetedAmountArg(context));

  if (!targetJid || !bet) {
    await context.reply(
      uiUsage(
        "SABUNG PET",
        ".sabungpet @anggota <taruhan>",
        [`.sabungpet @teman 2jt (min ${formatCompactRupiah(PET_ARENA_MIN_BET)})`],
        "Lawan konfirmasi lewat *.sabungpet terima* atau *.sabungpet tolak*. Kedua pemain wajib punya Pet di *.kandang*.",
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
      await context.reply("Pet milik bot terlalu OP untuk dilawan! Tantang pet milik teman grupmu.");
      return;
    }

    const pending = await arenaGiveawayShopService.createPetArenaChallenge(
      context.chatJid,
      sender,
      targetJid,
      bet,
    );
    await context.reply(formatPetArenaChallengeMessage(pending), {
      mentions: [pending.challengerJid, pending.opponentJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat tantangan sabung pet."));
  }
}

export const petArenaCommands: CommandDefinition[] = [
  { name: "sabungpet", aliases: ["adupet", "petfight"], execute: handleSabungPet },
];
