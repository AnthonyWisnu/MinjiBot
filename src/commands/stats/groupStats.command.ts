import { groupStatsService } from "../../services/stats/groupStats.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const groupStatsCommands: CommandDefinition[] = [
  {
    name: "stats",
    aliases: ["stat", "grupstats", "groupstats"],
    execute: handleStats,
  },
  {
    name: "topaktif",
    aliases: ["topchat", "topactive"],
    execute: handleTopActive,
  },
  {
    name: "silent",
    aliases: ["sider", "inaktif", "inactive"],
    execute: handleSilent,
  },
];

async function handleStats(context: CommandContext): Promise<void> {
  if (!context.isGroup) {
    await context.reply("Perintah ini hanya dapat digunakan di dalam grup.");
    return;
  }

  try {
    const result = await groupStatsService.getStats(context);
    await context.reply(result.text, { mentions: result.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil statistik grup."));
  }
}

async function handleTopActive(context: CommandContext): Promise<void> {
  if (!context.isGroup) {
    await context.reply("Perintah ini hanya dapat digunakan di dalam grup.");
    return;
  }

  try {
    const result = await groupStatsService.getTopActive(context);
    await context.reply(result.text, { mentions: result.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil peringkat aktivitas grup."));
  }
}

async function handleSilent(context: CommandContext): Promise<void> {
  if (!context.isGroup) {
    await context.reply("Perintah ini hanya dapat digunakan di dalam grup.");
    return;
  }

  let days = 7;
  if (context.args[0]) {
    const parsed = parseInt(context.args[0], 10);
    if (Number.isNaN(parsed) || parsed < 1 || parsed > 365) {
      await context.reply(
        uiUsage(
          "ANGGOTA PASIF",
          ".silent [hari]",
          [".silent 7"],
          "Masukkan angka antara 1 sampai 365 hari.",
        ),
      );
      return;
    }
    days = parsed;
  }

  try {
    const result = await groupStatsService.getSilentMembers(context, days);
    await context.reply(result.text, { mentions: result.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memindai anggota pasif."));
  }
}
