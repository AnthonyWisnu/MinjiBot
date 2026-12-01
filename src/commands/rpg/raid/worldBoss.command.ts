import { raidFarmBuffBountyService } from "../../../services/rpg/raidFarmBuffBounty.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, getDisplayName, resolveSender } from "./raidContext";
import {
  formatWorldBossDefeatedMessage,
  formatWorldBossHitText,
  formatWorldBossInspectMessage,
  formatWorldBossStatusMessage,
} from "./worldBoss.formatter";
import {
  formatAllTimeTopDamageMessage,
  formatTopDamageLogMessage,
  formatWorldBossHistoryMessage,
} from "./worldBossRanking.formatter";

async function handleWorldBoss(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const res = await raidFarmBuffBountyService.inspectOrSpawnWorldBoss(context.chatJid);
    const { text, mentions } = formatWorldBossInspectMessage(res);

    if (res.spawned) {
      await sendEventBannerOrReply(context, {
        scene: "world_boss",
        headline: "WORLD BOSS MUNCUL!",
        subjectName: res.boss.spec.name,
        targetUserJid: context.senderUserJid,
        details: [
          `HP: ${res.boss.spec.maxHp.toLocaleString("id-ID")} | Pool: ${formatCompactRupiah(res.boss.spec.rewardPool)}`,
          "Ketik .serangboss rame-rame!",
        ],
        caption: text,
        mentions,
      });
      return;
    }

    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses World Boss."));
  }
}

async function handleSerangBoss(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await raidFarmBuffBountyService.attackWorldBoss(context.chatJid, senderJid);

    if (!res.defeated) {
      const hitText = formatWorldBossHitText(res);
      if (res.autoSpawned) {
        await sendEventBannerOrReply(context, {
          scene: "world_boss",
          headline: "WORLD BOSS MUNCUL!",
          subjectName: res.bossName,
          targetUserJid: senderJid,
          details: [
            `Serangan pembuka: -${res.damageDealt.toLocaleString("id-ID")} HP`,
            `Sisa HP: ${res.bossHpAfter.toLocaleString("id-ID")} / ${res.bossMaxHp.toLocaleString("id-ID")}`,
          ],
          caption: hitText,
          mentions: [senderJid],
        });
        return;
      }

      await context.reply(hitText);
      return;
    }

    const { caption, mentions, mvpUserJid } = formatWorldBossDefeatedMessage(senderJid, res);
    await sendEventBannerOrReply(context, {
      scene: "world_boss",
      headline: "WORLD BOSS TUMBANG!",
      subjectName: getDisplayName(context, mvpUserJid),
      targetUserJid: mvpUserJid,
      details: [
        `${res.bossName} Kalah!`,
        `Total Hadiah: ${formatCompactRupiah(res.totalPoolPaid)}`,
      ],
      caption,
      mentions,
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyerang World Boss."));
  }
}

async function handleStatusBoss(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const status = await raidFarmBuffBountyService.getWorldBossStatus(context.chatJid);
  const formatted = formatWorldBossStatusMessage(status);
  if (formatted.mode === "message") {
    await context.socket.sendMessage(
      context.chatJid,
      { text: formatted.text, mentions: formatted.mentions },
      { quoted: context.message },
    );
    return;
  }

  await context.reply(formatted.text);
}

async function handleTopDamage(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  if (sub === "all" || sub === "total" || sub === "alltime") {
    const allTime = await raidFarmBuffBountyService.getAllTimeTopBossDamage(context.chatJid, 10);
    if (allTime.length === 0) {
      await context.reply(
        "Belum ada rekor All-Time Damage World Boss di grup ini. Serang boss sekarang dengan *.serangboss*!",
      );
      return;
    }
    const { text, mentions } = formatAllTimeTopDamageMessage(allTime);
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
    return;
  }

  if (sub === "riwayat" || sub === "history" || sub === "log") {
    const history = await raidFarmBuffBountyService.getWorldBossHistory(context.chatJid);
    if (history.length === 0) {
      await context.reply(
        "Belum ada riwayat World Boss yang selesai di grup ini. Mulai raid dengan *.serangboss*!",
      );
      return;
    }
    const { text, mentions } = formatWorldBossHistoryMessage(history);
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
    return;
  }

  const log = await raidFarmBuffBountyService.getTopBossDamage(context.chatJid);
  if (!log) {
    await context.reply(
      "Belum ada catatan damage World Boss di grup ini. Langsung ketik *.serangboss* untuk memunculkan & menyerang boss!",
    );
    return;
  }

  const { text, mentions } = formatTopDamageLogMessage(log);
  await context.socket.sendMessage(
    context.chatJid,
    { text, mentions },
    { quoted: context.message },
  );
}

export const worldBossCommands: CommandDefinition[] = [
  { name: "worldboss", aliases: ["wb", "raidboss"], execute: handleWorldBoss },
  { name: "serangboss", aliases: ["hitboss", "raid"], execute: handleSerangBoss },
  { name: "statusboss", aliases: ["cekboss", "hpboss"], execute: handleStatusBoss },
  { name: "topdamage", aliases: ["bossdmg", "damagelog"], execute: handleTopDamage },
];
