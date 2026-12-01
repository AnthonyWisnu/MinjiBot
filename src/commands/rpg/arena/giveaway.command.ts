import { arenaGiveawayShopService } from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, getDisplayName, resolveSender } from "./arenaContext";
import {
  formatDanaKagetCaption,
  formatDanaKagetClaimMessage,
  formatPoinKagetCaption,
  formatPoinKagetClaimMessage,
  formatTraktirCaption,
} from "./giveaway.formatter";

async function handleDanaKaget(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const amount = parsePositiveBigIntMoneyInput(context.args[0]);
  const quota = context.args[1] ? Number.parseInt(context.args[1], 10) : NaN;
  if (!amount || !Number.isInteger(quota)) {
    await context.reply(
      "Format: .danakaget <uang> <kuota>\nContoh: .danakaget 10jt 5\nAnggota lain rebutan pakai *.ambilkaget*!",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const drop = await arenaGiveawayShopService.createDanaKaget(
      context.chatJid,
      sender,
      amount,
      quota,
    );
    await sendEventBannerOrReply(context, {
      scene: "dana_kaget",
      headline: "DANA KAGET DIBUKA!",
      subjectName: getDisplayName(context, sender),
      details: [
        `Total Hadiah: ${formatCompactRupiah(drop.totalAmount)}`,
        `Kuota: ${String(drop.totalQuota)} Penerima Tercepat`,
        "Ketik .ambilkaget sekarang!",
      ],
      targetUserJid: sender,
      avatarAltJids: context.senderAltJids,
      caption: formatDanaKagetCaption(sender, drop),
      mentions: [sender],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat Dana Kaget."));
  }
}

async function handleAmbilKaget(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.claimDanaKaget(context.chatJid, sender);
    await context.reply(formatDanaKagetClaimMessage(sender, res), {
      mentions: [sender, res.creatorJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil Dana Kaget."));
  }
}

async function handlePoinKaget(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const totalPoints = context.args[0] ? Number.parseInt(context.args[0], 10) : NaN;
  const quota = context.args[1] ? Number.parseInt(context.args[1], 10) : NaN;
  if (!Number.isInteger(totalPoints) || !Number.isInteger(quota)) {
    await context.reply(
      "Format: .poinkaget <poin> <kuota>\nContoh: .poinkaget 300 5\nAnggota lain rebutan pakai *.ambilpoin*!",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const drop = await arenaGiveawayShopService.createPoinKaget(
      context.chatJid,
      sender,
      totalPoints,
      quota,
    );
    await sendEventBannerOrReply(context, {
      scene: "dana_kaget",
      headline: "POIN KAGET DIBUKA!",
      subjectName: getDisplayName(context, sender),
      details: [
        `Total: ${drop.totalPoints.toLocaleString("id-ID")} Poin Game`,
        `Kuota: ${String(drop.totalQuota)} Penerima Tercepat`,
        "Ketik .ambilpoin sekarang!",
      ],
      targetUserJid: sender,
      avatarAltJids: context.senderAltJids,
      caption: formatPoinKagetCaption(sender, drop),
      mentions: [sender],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat Poin Kaget."));
  }
}

async function handleAmbilPoin(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.claimPoinKaget(context.chatJid, sender);
    await context.reply(formatPoinKagetClaimMessage(sender, res), {
      mentions: [sender, res.creatorJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil Poin Kaget."));
  }
}

async function handleTraktir(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const amount = parsePositiveBigIntMoneyInput(context.args[0]);
  if (!amount) {
    await context.reply("Format: .traktir <uang>\nContoh: .traktir 20jt\nMembagi uang ke hingga 10 member aktif terakhir!");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.treatActiveMembers(context.chatJid, sender, amount);
    await sendEventBannerOrReply(context, {
      scene: "dana_kaget",
      headline: "TRAKTIRAN SULTAN!",
      subjectName: getDisplayName(context, sender),
      details: [
        `Total Traktir: ${formatCompactRupiah(res.totalSpent)}`,
        `Dibagi ke ${String(res.recipients.length)} Member Aktif`,
        `Masing-masing: +${formatCompactRupiah(res.shareEach)}`,
      ],
      targetUserJid: sender,
      avatarAltJids: context.senderAltJids,
      caption: formatTraktirCaption(sender, res),
      mentions: [sender, ...res.recipients],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses traktiran grup."));
  }
}

export const giveawayCommands: CommandDefinition[] = [
  { name: "danakaget", aliases: ["daget", "angpao"], execute: handleDanaKaget },
  { name: "ambilkaget", aliases: ["klaimkaget", "rebutkaget"], execute: handleAmbilKaget },
  { name: "poinkaget", aliases: ["droppoin"], execute: handlePoinKaget },
  { name: "ambilpoin", aliases: ["klaimpoin"], execute: handleAmbilPoin },
  { name: "traktir", execute: handleTraktir },
];
