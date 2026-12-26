import { arenaGiveawayShopService } from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, isAdminRole, resolveSender } from "./arenaContext";
import {
  formatJackpotOverviewMessage,
  formatLotteryBuyMessage,
  formatLotteryConsolationMessage,
  formatLotteryJackpotCaption,
  formatLotteryOverview,
  formatLotteryRolloverMessage,
} from "./lottery.formatter";

async function handleLotere(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const state = await arenaGiveawayShopService.loadLotteryOverview(context.chatJid);
  const { text, mentions } = formatLotteryOverview(state);
  await context.reply(text, { mentions });
}

async function handleBeliTiket(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const raw = context.args[0];
  if (!raw || !/^\d{1,2}$/.test(raw.trim())) {
    await context.reply(uiUsage("BELI TIKET LOTERE", ".belitiket <00-99>", [".belitiket 07", ".belitiket 88"]));
    return;
  }

  try {
    const sender = await resolveSender(context);
    const num = Number.parseInt(raw.trim(), 10);
    const res = await arenaGiveawayShopService.buyLotteryTicket(context.chatJid, sender, num);
    await context.reply(formatLotteryBuyMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli tiket lotere."));
  }
}

async function handleUndiLotere(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.drawLottery(
      context.chatJid,
      sender,
      isAdminRole(context),
    );
    const numStr = String(res.winningNumber).padStart(2, "0");
    const winnerMentions = Array.from(new Set(res.winners.map((w) => w.userJid)));

    if (res.outcome === "jackpot" && res.winners.length > 0) {
      const topWinner = res.winners[0];
      await sendEventBannerOrReply(context, {
        scene: "jackpot_sultan",
        headline: `JACKPOT LOTERE [${numStr}]!`,
        subjectName: topWinner ? (topWinner.userJid.split("@")[0] ?? "Sultan") : "Pemenang",
        details: [
          `Total Cair: ${formatCompactRupiah(res.totalPaid)}`,
          `Pemenang: ${String(res.winners.length)} Tiket Tepat`,
          `Ronde #${String(res.roundNumber)} Selesai`,
        ],
        targetUserJid: topWinner?.userJid ?? sender,
        caption: formatLotteryJackpotCaption(res),
        mentions: winnerMentions,
      });
      return;
    }

    if (res.outcome === "consolation" && res.winners.length > 0) {
      await context.reply(formatLotteryConsolationMessage(res), { mentions: winnerMentions });
      return;
    }

    await context.reply(formatLotteryRolloverMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengundi lotere."));
  }
}

async function handleJackpot(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const state = await arenaGiveawayShopService.loadLotteryOverview(context.chatJid);
  await context.reply(formatJackpotOverviewMessage(state), { mentions: state.lastWinners });
}

export const lotteryCommands: CommandDefinition[] = [
  { name: "lotere", aliases: ["togelgrup", "undian"], execute: handleLotere },
  { name: "belitiket", aliases: ["tiketlotere"], execute: handleBeliTiket },
  { name: "undilotere", aliases: ["drawlotere"], execute: handleUndiLotere },
  { name: "jackpot", execute: handleJackpot },
];
