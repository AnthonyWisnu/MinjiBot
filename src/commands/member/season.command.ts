import { seasonService } from "../../services/member/season/season.service";
import { superOwnerTenantService } from "../../services/tenant/superOwnerTenant.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { getBotCanonicalJids } from "../../utils/jid";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  formatSeasonHistoryDetail,
  formatSeasonHistoryList,
  formatSeasonOverview,
  formatSeasonResetConfirmPrompt,
  formatSeasonResetResult,
  formatSetGlobalGroupResult,
  formatTopGlobal,
  formatTopGlobalUsage,
  parseTopGlobalArgs,
} from "./season.formatter";

const CONFIRM_TOKENS = new Set(["confirm", "konfirmasi", "ya", "yakin"]);
const BETA_TOKENS = new Set(["beta", "restart", "ulang", "s1"]);

function parseGlobalGroupArgs(
  args: readonly string[],
  isGroup: boolean,
): { participate: boolean; tenantCode?: string } | null {
  if (args.length === 0) return null;
  let participate: boolean | undefined;
  let tenantCode: string | undefined;

  for (const raw of args) {
    const token = raw.trim().toLowerCase();
    if (token === "on" || token === "aktif") participate = true;
    else if (token === "off" || token === "nonaktif") participate = false;
    else tenantCode = raw.trim().toUpperCase();
  }

  if (participate === undefined) return null;
  if (!isGroup && !tenantCode) return null;
  return { participate, tenantCode };
}

async function handleSeason(context: CommandContext): Promise<void> {
  const sub = (context.args[0] ?? "").trim().toLowerCase();
  const isRestartAlias = sub === "restart" || sub === "resetbeta";
  if (sub !== "reset" && !isRestartAlias) {
    const overview = await seasonService.getSeasonOverview();
    await context.reply(formatSeasonOverview(overview, context.tenantGroup));
    return;
  }

  if (context.role !== "SUPER_OWNER") {
    await context.reply("Perintah *.season reset* hanya dapat dijalankan oleh Pemilik Bot.");
    return;
  }

  const tailTokens = context.args.slice(1).map((raw) => raw.trim().toLowerCase());
  const isBetaRestart = isRestartAlias || tailTokens.some((tok) => BETA_TOKENS.has(tok));
  const isConfirmed = tailTokens.some((tok) => CONFIRM_TOKENS.has(tok));
  const overview = await seasonService.getSeasonOverview();
  if (overview.currentSeasonNumber >= 1 && !isConfirmed && !isBetaRestart) {
    await context.reply(formatSeasonResetConfirmPrompt(overview.currentSeasonNumber));
    return;
  }

  try {
    seasonService.setBotJids(getBotCanonicalJids(context.socket));
    const result = await seasonService.triggerManualReset(context.senderUserJid, {
      confirm: isConfirmed || isBetaRestart,
      betaRestart: isBetaRestart,
    });
    if (!result) {
      await context.reply("Reset Season sedang berjalan atau dilewati.");
      return;
    }

    await context.reply(formatSeasonResetResult(result));
    const announceText = `*${result.season.seasonName} telah dimulai!*\nGunakan .season dan .topglobal untuk memantau klasemen.`;
    for (const groupJid of result.activeGroupJids) {
      if (groupJid === context.chatJid) continue;
      if (typeof context.socket.sendMessage !== "function") break;
      await context.socket.sendMessage(groupJid, { text: announceText }).catch(() => undefined);
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mereset Season."));
  }
}

async function handleTopGlobal(context: CommandContext): Promise<void> {
  const parsed = parseTopGlobalArgs(context.args);
  if (!parsed) {
    await context.reply(formatTopGlobalUsage());
    return;
  }

  try {
    seasonService.setBotJids(getBotCanonicalJids(context.socket));
    const overview = await seasonService.getSeasonOverview();
    const targetSeason = parsed.seasonNumber ?? overview.currentSeasonNumber;
    const entries = await seasonService.getGlobalLeaderboard({
      category: parsed.category,
      seasonNumber: targetSeason,
    });
    const viewerGroupJid = context.isGroup ? context.chatJid : undefined;
    const rendered = formatTopGlobal(entries, parsed.category, targetSeason, viewerGroupJid);
    await context.reply(rendered.text, rendered.mentions.length > 0 ? { mentions: rendered.mentions } : undefined);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat Top Global."));
  }
}

async function handleSeasonHistory(context: CommandContext): Promise<void> {
  const rawArg = (context.args[0] ?? "").trim();
  if (!rawArg) {
    const archives = await seasonService.getSeasonHistory();
    await context.reply(formatSeasonHistoryList(archives));
    return;
  }

  const seasonNumber = Number.parseInt(rawArg.replace(/^s/i, ""), 10);
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    await context.reply(uiUsage("ARSIP SEASON", ".seasonhistory [nomor_season]", [".seasonhistory 1"]));
    return;
  }

  const detail = await seasonService.getSeasonHistory(seasonNumber);
  if (!detail) {
    await context.reply(`Arsip Season ${String(seasonNumber)} tidak ditemukan.`);
    return;
  }

  const viewerGroupJid = context.isGroup ? context.chatJid : undefined;
  const rendered = formatSeasonHistoryDetail(detail, viewerGroupJid);
  await context.reply(rendered.text, rendered.mentions.length > 0 ? { mentions: rendered.mentions } : undefined);
}

async function handleSetGlobalGroup(context: CommandContext): Promise<void> {
  if (context.role !== "SUPER_OWNER") {
    await context.reply("Perintah *.setglobalgroup* hanya untuk Pemilik Bot.");
    return;
  }

  const parsed = parseGlobalGroupArgs(context.args, context.isGroup);
  if (!parsed) {
    await context.reply(
      uiUsage("MODE GLOBAL GRUP", ".setglobalgroup <on|off> [kode_grup]", [
        ".setglobalgroup off",
        ".setglobalgroup on GRP01",
      ]),
    );
    return;
  }

  try {
    const updated = await superOwnerTenantService.setGlobalGroup(
      parsed.tenantCode ? { tenantCode: parsed.tenantCode } : { groupJid: context.chatJid },
      parsed.participate,
      context.senderUserJid,
    );
    await context.reply(formatSetGlobalGroupResult(updated));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengubah status Top Global grup."));
  }
}

export const seasonCommands: CommandDefinition[] = [
  { name: "season", aliases: ["musim"], execute: handleSeason },
  { name: "topglobal", aliases: ["globaltop", "ranksultan"], execute: handleTopGlobal },
  { name: "seasonhistory", aliases: ["riwayatseason", "arsipseason"], execute: handleSeasonHistory },
  { name: "setglobalgroup", aliases: ["globalgroup"], execute: handleSetGlobalGroup },
];
