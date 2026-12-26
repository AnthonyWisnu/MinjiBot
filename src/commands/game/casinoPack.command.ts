import { casinoPackService } from "../../services/game/casinoPack.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  ensureCasinoGroup,
  resolveCasinoBetArg,
  resolveCasinoSender,
} from "./casinoPack.helpers";
import { suitPackCommand } from "./casinoSuitPack.command";
import { casinoTablePackCommands } from "./casinoTablePack.command";

async function handleBlackjack(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const sender = await resolveCasinoSender(context);
    const arg0 = (context.args[0] ?? "").trim().toLowerCase();

    if (arg0 === "hit" || arg0 === "stand" || arg0 === "double") {
      const res = await casinoPackService.actionBlackjack(context.chatJid, sender, arg0);
      const sent = await context.socket.sendMessage(
        context.chatJid,
        { text: res.text },
        { quoted: context.message },
      );
      if (sent?.key.id && !res.finished) {
        casinoPackService.setBlackjackMessageId(context.chatJid, sender, sent.key.id);
      }
      return;
    }

    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[0]);
    if (bet === null) {
      await context.reply(uiUsage("BLACKJACK", ".blackjack <taruhan|all>", [".bj 50rb", ".bj all"]));
      return;
    }

    const started = await casinoPackService.startBlackjack(context.chatJid, sender, bet);
    const sent = await context.socket.sendMessage(
      context.chatJid,
      { text: started.text },
      { quoted: context.message },
    );
    if (sent?.key.id && !started.finished) {
      casinoPackService.setBlackjackMessageId(context.chatJid, sender, sent.key.id);
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses Blackjack."));
  }
}

async function handleHiLow(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const sender = await resolveCasinoSender(context);
    const arg0 = (context.args[0] ?? "").trim().toLowerCase();

    if (arg0 === "tinggi" || arg0 === "high" || arg0 === "rendah" || arg0 === "low") {
      const guess = arg0 === "tinggi" || arg0 === "high" ? "tinggi" : "rendah";
      const text = await casinoPackService.resolveHiLow(context.chatJid, sender, guess);
      await context.reply(text);
      return;
    }

    if (arg0 === "batal" || arg0 === "cancel") {
      const text = await casinoPackService.cancelHiLow(context.chatJid, sender);
      await context.reply(text);
      return;
    }

    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[0]);
    if (bet === null) {
      await context.reply(uiUsage("HI-LOW", ".hilow <taruhan|all>", [".hilow 50rb", ".hilow all"]));
      return;
    }

    const started = await casinoPackService.startHiLow(context.chatJid, sender, bet);
    const sent = await context.socket.sendMessage(
      context.chatJid,
      { text: started.text },
      { quoted: context.message },
    );
    if (sent?.key.id) {
      casinoPackService.setHiLowMessageId(context.chatJid, sender, sent.key.id);
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses Hi-Low."));
  }
}

export const casinoPackCommands: CommandDefinition[] = [
  { name: "blackjack", aliases: ["bj"], execute: handleBlackjack },
  suitPackCommand,
  { name: "hilow", execute: handleHiLow },
  ...casinoTablePackCommands,
];
