import { casinoPackService } from "../../services/game/casinoPack.service";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatRupiah } from "../../utils/currency";
import { isBotUserJid } from "../../utils/jid";
import { uiBoldField, uiBullet, uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  parseSuitChoice,
  resolveCasinoBetArg,
  resolveCasinoSender,
  tagOf,
} from "./casinoPack.helpers";

export async function handleSuit(context: CommandContext): Promise<void> {
  try {
    if (!context.isGroup) {
      const choice = parseSuitChoice(context.args[0]);
      if (!choice) {
        await context.reply("Kirim pilihanmu di DM: *.suit batu*, *.suit gunting*, atau *.suit kertas*");
        return;
      }
      const candidates = [context.senderUserJid, context.senderJid, ...context.senderAltJids].filter(
        Boolean,
      );
      const res = await casinoPackService.submitSuitPvpChoice(candidates, choice);
      await context.reply(res.dmReply);
      if (res.groupBroadcast) {
        await context.socket.sendMessage(res.groupBroadcast.groupJid, {
          text: res.groupBroadcast.text,
          mentions: res.groupBroadcast.mentions,
        });
      }
      return;
    }

    if (!context.tenantGroup) {
      await context.reply("Game .suit hanya bisa dimainkan di grup aktif.");
      return;
    }

    const sender = await resolveCasinoSender(context);
    const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;

    if (rawTarget) {
      const opponent = await identityResolverService.resolveCanonicalUserJid(
        context.socket,
        context.chatJid,
        rawTarget,
      );
      if (isBotUserJid(context.socket, rawTarget, opponent)) {
        await context.reply(
          "Untuk suit melawan bot, langsung ketik *.suit batu*, *.suit gunting*, atau *.suit kertas* tanpa tag bot ya!",
        );
        return;
      }
      const nonTagArgs = context.args.filter((a) => !a.startsWith("@"));
      const bet = await resolveCasinoBetArg(context.chatJid, sender, nonTagArgs[0]);
      if (bet === null) {
        await context.reply("Nominal taruhan tidak valid. Contoh: .suit @lawan 50rb");
        return;
      }

      const ch = await casinoPackService.createSuitPvp(context.chatJid, sender, opponent, bet);
      await context.reply(
        [
          uiHeader("TANTANGAN SUIT PVP"),
          `${tagOf(ch.challengerJid)} menantang ${tagOf(ch.opponentJid)}.`,
          uiBoldField("Taruhan", formatRupiah(ch.bet)),
          "",
          "Kedua pemain silakan kirim DM rahasia ke bot: *.suit batu*, *.suit gunting*, atau *.suit kertas*.",
        ].join("\n"),
        { mentions: [ch.challengerJid, ch.opponentJid] },
      );
      return;
    }

    const choice = parseSuitChoice(context.args[0]);
    if (!choice) {
      await context.reply(
        [
          uiHeader("CARA MAIN SUIT"),
          uiBullet("Lawan Bot: *.suit <batu|gunting|kertas> [taruhan]*"),
          uiBullet("Lawan Teman: *.suit @lawan [taruhan]* (pilih rahasia lewat DM bot)"),
          "",
          "Contoh: *.suit batu 25rb* atau *.suit @lawan 50rb*",
        ].join("\n"),
      );
      return;
    }

    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[1]);
    if (bet === null) {
      await context.reply("Nominal taruhan tidak valid. Contoh: *.suit batu 25rb*");
      return;
    }

    const out = await casinoPackService.playSuitVsBot(context.chatJid, sender, choice, bet);
    await context.reply(out);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses game Suit."));
  }
}

export const suitPackCommand: CommandDefinition = {
  name: "suit",
  execute: handleSuit,
};
