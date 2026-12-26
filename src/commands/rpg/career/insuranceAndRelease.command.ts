import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./careerContext";
import {
  formatAllInsurancesBoughtMessage,
  formatInsuranceOverviewMessage,
  formatJailReleaseMessage,
  formatSingleInsuranceBoughtMessage,
  formatUgdReleaseMessage,
} from "./insuranceAndRelease.formatter";

async function handleAsuransi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const info = await careerPrestigeService.getInsuranceOverview(context.chatJid, sender);
    await context.reply(formatInsuranceOverviewMessage(sender, info), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka info asuransi."));
  }
}

async function handleBeliAsuransi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawType = (context.args[0] ?? "").trim().toLowerCase();
  if (!rawType) {
    await context.reply(
      uiUsage("BELI ASURANSI", ".beliasuransi <brankas|bpjs|pengacara|all>", [
        ".beliasuransi brankas",
        ".beliasuransi all",
      ]),
    );
    return;
  }
  try {
    const sender = await resolveSender(context);
    if (rawType === "all" || rawType === "semua" || rawType === "paket") {
      const res = await careerPrestigeService.buyAllInsurances(context.chatJid, sender);
      await context.reply(formatAllInsurancesBoughtMessage(sender, res), { mentions: [sender] });
      return;
    }

    const res = await careerPrestigeService.buyInsurance(context.chatJid, sender, rawType);
    await context.reply(formatSingleInsuranceBoughtMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli asuransi."));
  }
}

async function handleBebasPenjara(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.releaseFromJail(context.chatJid, sender);
    await context.reply(formatJailReleaseMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses pembebasan penjara."));
  }
}

async function handleBebasUgd(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.releaseFromUgd(context.chatJid, sender);
    await context.reply(formatUgdReleaseMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal keluar dari UGD."));
  }
}

export const insuranceAndReleaseCommands: CommandDefinition[] = [
  { name: "asuransi", execute: handleAsuransi },
  { name: "beliasuransi", execute: handleBeliAsuransi },
  { name: "bebaspenjara", execute: handleBebasPenjara },
  { name: "bebasugd", execute: handleBebasUgd },
];
