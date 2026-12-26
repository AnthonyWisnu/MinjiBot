import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import { STARTUP_CREATE_COST } from "../../../services/rpg/careerPrestigeCatalog";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  replyWithOptionalDebtBanner,
  resolveSender,
} from "./careerContext";
import {
  formatStartupCreatedMessage,
  formatStartupDividendCaption,
  formatStartupOverviewMessage,
  formatStartupRecruitMessage,
  formatStartupUpgradeMessage,
  formatTopStartupMessage,
} from "./startup.formatter";

async function handleStartup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const info = await careerPrestigeService.getStartupOverview(context.chatJid, sender);
    await context.reply(formatStartupOverviewMessage(sender, info), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka info startup."));
  }
}

async function handleBuatStartup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const name = context.argsText.trim();
  if (!name) {
    await context.reply(
      uiUsage(
        "BUAT STARTUP",
        ".buatstartup <nama perusahaan>",
        [".buatstartup PT Sultan Maju"],
        `Modal awal: ${formatRupiah(STARTUP_CREATE_COST)}.`,
      ),
    );
    return;
  }
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.createStartup(context.chatJid, sender, name);
    await context.reply(formatStartupCreatedMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mendirikan startup."));
  }
}

async function handleRekruit(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const qty = context.args[0] ? Number.parseInt(context.args[0], 10) : 1;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.recruitEmployees(context.chatJid, sender, qty);
    await context.reply(formatStartupRecruitMessage(res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal merekrut karyawan."));
  }
}

async function handleUpgradeStartup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.upgradeStartup(context.chatJid, sender);
    await context.reply(formatStartupUpgradeMessage(res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal upgrade startup."));
  }
}

async function handleDividen(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.claimDividend(context.chatJid, sender);
    await replyWithOptionalDebtBanner(context, {
      sender,
      debtSeized: res.debtSeized,
      remainingDebt: res.remainingDebt,
      headline: "DIVIDEN DISITA PINJOL!",
      caption: formatStartupDividendCaption(sender, res),
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menarik dividen startup."));
  }
}

async function handleTopStartup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const rows = await careerPrestigeService.listTopStartups(context.chatJid, 10);
    if (rows.length === 0) {
      await context.reply(
        "Belum ada startup berdiri di grup ini. Jadilah yang pertama dengan *.buatstartup <nama>*!",
      );
      return;
    }
    const mentions = rows.map((r) => r.userJid);
    await context.reply(formatTopStartupMessage(rows), { mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat peringkat startup."));
  }
}

export const startupCommands: CommandDefinition[] = [
  { name: "startup", aliases: ["perusahaan"], execute: handleStartup },
  { name: "buatstartup", execute: handleBuatStartup },
  { name: "rekruit", execute: handleRekruit },
  { name: "upgradestartup", execute: handleUpgradeStartup },
  { name: "dividen", execute: handleDividen },
  { name: "topstartup", execute: handleTopStartup },
];
