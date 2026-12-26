import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { absBigInt, formatCompactRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCorruptionOttCaption,
  formatCorruptionSuccessMessage,
  formatRobArrestCaption,
  formatRobSuccessMessage,
} from "./crimeAndPolice.formatter";
import {
  ensureActiveGroup,
  isBotTarget,
  resolveCanonicalSender,
  resolveDisplayName,
  resolveTargetMemberJid,
} from "./rpgContext";

async function handleCorruption(context: CommandContext, mega: boolean): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.runCorruption(context.chatJid, senderJid, mega);

    if (res.success) {
      await context.reply(formatCorruptionSuccessMessage(senderJid, res, mega), {
        mentions: [senderJid],
      });
      return;
    }

    const ottCaption = formatCorruptionOttCaption(senderJid, res);
    const offenderName = resolveDisplayName(context, senderJid, "Tersangka");
    await sendEventBannerOrReply(context, {
      scene: "kpk_ott",
      headline: mega ? "OTT MEGAKORUPSI!" : "DITANGKAP KPK!",
      subjectName: offenderName,
      details: [
        `Denda Disita: -${formatCompactRupiah(absBigInt(res.amountDelta))}`,
        `Tahanan Penjara: ${String(res.jailMinutes)} Menit`,
        `Sisa Dompet: ${formatCompactRupiah(res.currentMoney)}`,
      ],
      targetUserJid: senderJid,
      avatarAltJids: context.senderAltJids,
      caption: ottCaption,
      mentions: [senderJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses aksi korupsi."));
  }
}

async function handleRob(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const targetJid = await resolveTargetMemberJid(context);
    if (!targetJid) {
      await context.reply("Tag atau reply target yang mau dimaling.\nContoh: .maling @anggota");
      return;
    }

    const senderJid = await resolveCanonicalSender(context);
    if (isBotTarget(context, targetJid)) {
      await context.reply("Dompet bot dijaga CCTV 24 jam, tidak bisa dimaling!");
      return;
    }

    const res = await rpgEconomyService.robMember(context.chatJid, senderJid, targetJid);
    if (res.success) {
      await context.reply(formatRobSuccessMessage(senderJid, targetJid, res), {
        mentions: [senderJid, targetJid],
      });
      return;
    }

    const arrestCaption = formatRobArrestCaption(senderJid, targetJid, res);
    const thiefName = resolveDisplayName(context, senderJid, "Pelaku");
    await sendEventBannerOrReply(context, {
      scene: "penjara_ronda",
      headline: "MALING DITANGKAP!",
      subjectName: thiefName,
      details: [
        `Denda Ronda: -${formatCompactRupiah(res.amountMoved)}`,
        `Masuk Sel: ${String(res.jailMinutes)} Menit`,
        "Bebas cepat: .bebaspenjara",
      ],
      targetUserJid: senderJid,
      avatarAltJids: context.senderAltJids,
      caption: arrestCaption,
      mentions: [senderJid, targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses aksi maling."));
  }
}

export const crimeAndPoliceCommands: CommandDefinition[] = [
  { name: "korupsi", execute: (context) => handleCorruption(context, false) },
  { name: "megakorupsi", execute: (context) => handleCorruption(context, true) },
  { name: "maling", aliases: ["rob", "merampok"], execute: handleRob },
];
