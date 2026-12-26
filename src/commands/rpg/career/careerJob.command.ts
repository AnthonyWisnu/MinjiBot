import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  replyWithOptionalDebtBanner,
  resolveSender,
} from "./careerContext";
import {
  formatCareerAppliedMessage,
  formatCareerOverviewMessage,
  formatCareerPromoteMessage,
  formatCareerResignMessage,
  formatCareerShiftCaption,
} from "./careerJob.formatter";

async function handleKarir(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const info = await careerPrestigeService.getCareerOverview(context.chatJid, sender);
    await context.reply(formatCareerOverviewMessage(sender, info), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka pusat karir."));
  }
}

async function handleLamar(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawJob = context.args[0];
  if (!rawJob) {
    await context.reply(
      uiUsage("LAMAR PROFESI", ".lamar <kode_profesi>", [".lamar kurir"], "Lihat daftar profesi di *.karir*."),
    );
    return;
  }
  try {
    const sender = await resolveSender(context);
    const spec = await careerPrestigeService.applyCareer(context.chatJid, sender, rawJob);
    await context.reply(formatCareerAppliedMessage(sender, spec), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melamar profesi."));
  }
}

async function handleShift(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.workShift(context.chatJid, sender);
    await replyWithOptionalDebtBanner(context, {
      sender,
      debtSeized: res.debtSeized,
      remainingDebt: res.remainingDebt,
      headline: "TAGIHAN PINJOL DISITA!",
      caption: formatCareerShiftCaption(sender, res),
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyelesaikan shift kerja."));
  }
}

async function handlePromosi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.promoteCareer(context.chatJid, sender);
    await context.reply(formatCareerPromoteMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal promosi karir."));
  }
}

async function handleResign(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const prevTitle = await careerPrestigeService.resignCareer(context.chatJid, sender);
    await context.reply(formatCareerResignMessage(sender, prevTitle), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal resign dari karir."));
  }
}

export const careerJobCommands: CommandDefinition[] = [
  { name: "karir", aliases: ["career"], execute: handleKarir },
  { name: "lamar", aliases: ["apply"], execute: handleLamar },
  { name: "shift", aliases: ["kerjashift"], execute: handleShift },
  { name: "promosi", execute: handlePromosi },
  { name: "resign", execute: handleResign },
];
