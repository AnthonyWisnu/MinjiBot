import { sendLiveEditedText } from "../../../services/group/baileysNative.service";
import {
  ARENA_MAX_BET,
  ARENA_MIN_BET,
  arenaGiveawayShopService,
  type CockfightSide,
  type ColorWheelChoice,
} from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, getDisplayName, resolveSender } from "./arenaContext";
import {
  formatCockfightMessage,
  formatColorWheelCaption,
  formatRaceBoards,
} from "./quickArena.formatter";

function parseColorWheelChoice(raw: string): ColorWheelChoice | null {
  if (raw === "merah" || raw === "biru" || raw === "hijau" || raw === "emas") return raw;
  return null;
}

async function handleRace(context: CommandContext, kind: "kuda" | "siput"): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const lane = context.args[0] ? Number.parseInt(context.args[0], 10) : NaN;
  const bet = parsePositiveBigIntMoneyInput(context.args[1]);
  if (!Number.isInteger(lane) || lane < 1 || lane > 5 || !bet) {
    await context.reply(
      `Format: .balap${kind} <1-5> <taruhan>\nContoh: .balap${kind} 3 500k\nTaruhan: ${formatCompactRupiah(ARENA_MIN_BET)} - ${formatCompactRupiah(ARENA_MAX_BET)} | Menang = +2.8x Profit!`,
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.playRace(context.chatJid, sender, kind, lane, bet);
    const { frames, finalBoard } = formatRaceBoards(res, kind);
    await sendLiveEditedText(context, frames, finalBoard, 550);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal menjalankan balap ${kind}.`));
  }
}

async function handleAduAyam(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  let side: CockfightSide = "merah";
  let betArg = context.args[0];

  const firstLower = (context.args[0] ?? "").trim().toLowerCase();
  if (firstLower === "merah" || firstLower === "putih") {
    side = firstLower;
    betArg = context.args[1];
  }

  const bet = parsePositiveBigIntMoneyInput(betArg);
  if (!bet) {
    await context.reply(
      "Format: .aduayam [merah|putih] <taruhan>\nContoh: .aduayam merah 1jt atau .aduayam 1jt",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.playCockfight(context.chatJid, sender, side, bet);
    await context.reply(formatCockfightMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses adu ayam."));
  }
}

async function handleTebakWarna(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsedColor = parseColorWheelChoice((context.args[0] ?? "").trim().toLowerCase());
  const bet = parsePositiveBigIntMoneyInput(context.args[1]);
  if (!parsedColor || !bet) {
    await context.reply(
      [
        "Format: .tebakwarna <merah|biru|hijau|emas> <taruhan>",
        "Contoh: .tebakwarna emas 500k",
        "Payout: merah/biru (+0.8x) | hijau (+1.5x) | emas (+5x JACKPOT!)",
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.playColorWheel(
      context.chatJid,
      sender,
      parsedColor,
      bet,
    );
    const caption = formatColorWheelCaption(res);

    if (res.isJackpotGold) {
      await sendEventBannerOrReply(context, {
        scene: "jackpot_sultan",
        headline: "JACKPOT WARNA EMAS 6X!",
        subjectName: getDisplayName(context, sender),
        details: [
          `Profit: +${formatCompactRupiah(res.netDelta)}`,
          `Dompet: ${formatCompactRupiah(res.currentMoney)}`,
          `Bonus XP: +${String(res.xpGained)} XP`,
        ],
        targetUserJid: sender,
        avatarAltJids: context.senderAltJids,
        caption,
        mentions: [sender],
      });
      return;
    }

    await context.reply(caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memutar roda tebak warna."));
  }
}

export const quickArenaCommands: CommandDefinition[] = [
  { name: "balapkuda", aliases: ["kuda"], execute: (ctx) => handleRace(ctx, "kuda") },
  { name: "balapsiput", aliases: ["siput"], execute: (ctx) => handleRace(ctx, "siput") },
  { name: "aduayam", aliases: ["sabungayam"], execute: handleAduAyam },
  { name: "tebakwarna", aliases: ["twarna"], execute: handleTebakWarna },
];
