import {
  BOUNTY_MAX_AMOUNT,
  BOUNTY_MIN_AMOUNT,
  raidFarmBuffBountyService,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRupiah,
  parsePositiveBigIntMoneyInput,
} from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { isBotUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatHuntBountyFailMessage,
  formatHuntBountyWinCaption,
  formatListBountyMessage,
  formatPostBountyMessage,
} from "./bounty.formatter";
import {
  ensureActiveGroup,
  getDisplayName,
  resolveSender,
  resolveTargetMember,
} from "./raidContext";

async function handleBounty(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);
  const targetJid = await resolveTargetMember(context);

  if (!targetJid) {
    await context.reply(
      `Format: *.bounty @anggota <uang>* (atau reply pesan target).\nRentang: ${formatRupiah(BOUNTY_MIN_AMOUNT)} - ${formatRupiah(BOUNTY_MAX_AMOUNT)}\nContoh: *.bounty @anggota 2jt*`,
    );
    return;
  }

  if (isBotUserJid(context.socket, targetJid, ...context.mentionedJids)) {
    await context.reply("Tidak bisa memasang sayembara buronan pada MinjiBot!");
    return;
  }

  const rawAmount = context.quoted?.participantJid
    ? (context.args[0] ?? context.args[1])
    : (context.args[1] ?? context.args[0]);
  const amount = parsePositiveBigIntMoneyInput(rawAmount);
  if (!amount) {
    await context.reply(
      `Masukkan nominal uang sayembara yang valid (${formatRupiah(BOUNTY_MIN_AMOUNT)} - ${formatRupiah(BOUNTY_MAX_AMOUNT)}). Contoh: *.bounty @anggota 2jt*`,
    );
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.postBounty(
      context.chatJid,
      senderJid,
      targetJid,
      amount,
    );
    const mentions = [senderJid, res.targetJid];
    await context.socket.sendMessage(
      context.chatJid,
      { text: formatPostBountyMessage(senderJid, res), mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memasang bounty."));
  }
}

async function handleListBounty(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const list = await raidFarmBuffBountyService.loadBounties(context.chatJid);
  if (list.length === 0) {
    await context.reply(
      "Papan buronan grup masih bersih! Pasang sayembara dengan *.bounty @anggota <uang>*.",
    );
    return;
  }

  const { text, mentions } = formatListBountyMessage(list, Date.now());
  await context.socket.sendMessage(
    context.chatJid,
    { text, mentions },
    { quoted: context.message },
  );
}

async function handleBuruBounty(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);
  const targetJid = await resolveTargetMember(context);

  if (!targetJid) {
    await context.reply(
      "Format: *.burubounty @anggota* (atau reply pesan target buronan).\nCek target aktif di *.listbounty*.",
    );
    return;
  }

  if (isBotUserJid(context.socket, targetJid, ...context.mentionedJids)) {
    await context.reply("MinjiBot bukan buronan!");
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.huntBounty(context.chatJid, senderJid, targetJid);
    const mentions = [res.hunterJid, res.targetJid];

    if (res.won) {
      await sendEventBannerOrReply(context, {
        scene: "jackpot_sultan",
        headline: "BOUNTY TERTANGKAP!",
        subjectName: getDisplayName(context, res.hunterJid),
        targetUserJid: res.hunterJid,
        details: [
          `Hadiah: +${formatCompactRupiah(res.netReward)}`,
          `Power ${String(res.hunterPower)} vs ${String(res.targetPower)}`,
        ],
        caption: formatHuntBountyWinCaption(res),
        mentions,
      });
      return;
    }

    await context.socket.sendMessage(
      context.chatJid,
      { text: formatHuntBountyFailMessage(res), mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memburu buronan."));
  }
}

export const bountyCommands: CommandDefinition[] = [
  { name: "bounty", aliases: ["buronan", "sayembara"], execute: handleBounty },
  { name: "listbounty", aliases: ["daftarbounty", "daftarburonan"], execute: handleListBounty },
  { name: "burubounty", aliases: ["huntbounty", "tangkapburonan"], execute: handleBuruBounty },
];
