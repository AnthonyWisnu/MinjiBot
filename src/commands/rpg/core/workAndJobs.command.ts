import { rpgEconomyService, type RpgJobType } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveCanonicalSender } from "./rpgContext";
import { formatJobResultMessage } from "./workAndJobs.formatter";

async function handleJob(context: CommandContext, jobType: RpgJobType): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await rpgEconomyService.runJob(context.chatJid, senderJid, jobType);
    await context.reply(formatJobResultMessage(senderJid, result), { mentions: [senderJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan aktivitas RPG."));
  }
}

export const workAndJobsCommands: CommandDefinition[] = [
  { name: "mulung", execute: (context) => handleJob(context, "mulung") },
  { name: "kerja", aliases: ["work"], execute: (context) => handleJob(context, "kerja") },
  { name: "ojek", execute: (context) => handleJob(context, "ojek") },
  { name: "nambang", execute: (context) => handleJob(context, "nambang") },
  { name: "berburu", aliases: ["hunt"], execute: (context) => handleJob(context, "berburu") },
  { name: "mancing", aliases: ["kolam"], execute: (context) => handleJob(context, "mancing") },
];
