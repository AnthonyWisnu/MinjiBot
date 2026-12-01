import { raidFarmBuffBountyService } from "../../../services/rpg/raidFarmBuffBounty.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./raidContext";
import {
  formatResetSkillMessage,
  formatSkillOverviewMessage,
  formatUpSkillMessage,
} from "./skill.formatter";

async function handleSkill(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const info = await raidFarmBuffBountyService.getSkillOverview(context.chatJid, senderJid);
    await context.reply(formatSkillOverviewMessage(info));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menampilkan skill tree."));
  }
}

async function handleUpSkill(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  const rawStat = context.args[0];
  if (!rawStat) {
    await context.reply(
      "Format: *.upskill <str|agi|luk|int|cha> [jumlah]*\nContoh: *.upskill str 2*",
    );
    return;
  }

  const amount = context.args[1] ? Number.parseInt(context.args[1], 10) : 1;
  if (!Number.isInteger(amount) || amount <= 0) {
    await context.reply("Jumlah poin skill harus berupa angka positif.");
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.upgradeSkill(
      context.chatJid,
      senderJid,
      rawStat,
      amount,
    );
    await context.reply(formatUpSkillMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menaikkan skill."));
  }
}

async function handleResetSkill(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await raidFarmBuffBountyService.resetSkills(context.chatJid, senderJid);
    await context.reply(formatResetSkillMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mereset skill."));
  }
}

export const skillCommands: CommandDefinition[] = [
  { name: "skill", aliases: ["skilltree", "statskill"], execute: handleSkill },
  { name: "upskill", aliases: ["addskill", "alokasiskill"], execute: handleUpSkill },
  { name: "resetskill", aliases: ["resetsp"], execute: handleResetSkill },
];
