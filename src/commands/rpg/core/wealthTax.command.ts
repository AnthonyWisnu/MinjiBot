import { TenantStatus, type TenantGroup } from "@prisma/client";

import { roleGuard } from "../../../guards/roleGuard";
import { avatarService } from "../../../services/media/avatar.service";
import { eventBannerService } from "../../../services/media/eventBanner.service";
import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { getIdentityCandidateJids, normalizeUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { resolveCanonicalSender } from "./rpgContext";
import {
  formatTopTaxBroadcastCaption,
  formatTopTaxOwnerSummary,
} from "./wealthTax.formatter";
import { parseTopWealthTaxArgs } from "./wealthTax.parser";

async function sendTopTaxBroadcastToGroup(
  context: CommandContext,
  targetGroupJid: string,
  options: {
    percent: number;
    totalCollected: bigint;
    taxedCount: number;
    topUserJid: string;
    caption: string;
    mentions: string[];
  },
): Promise<void> {
  const sendOpts = targetGroupJid === context.chatJid ? { quoted: context.message } : undefined;
  try {
    const avatarBuffer = await avatarService
      .getAvatarWithFallback(context.socket, options.topUserJid, [])
      .catch(() => null);
    const imageBuffer = await eventBannerService.renderEventBanner({
      scene: "istana_presiden",
      headline: "PAJAK SULTAN TOP 10!",
      subjectName: `TARIF ${String(options.percent)}% KEKAYAAN`,
      details: [
        `Total Terkumpul: ${formatCompactRupiah(options.totalCollected)}`,
        `Terkena: ${String(options.taxedCount)} Sultan (Dompet + ATM)`,
      ],
      avatarBuffer,
    });
    await context.socket.sendMessage(
      targetGroupJid,
      {
        image: imageBuffer,
        caption: options.caption,
        mentions: options.mentions,
      },
      sendOpts,
    );
    return;
  } catch {
    // Fallback halus ke teks jika pengiriman gambar gagal
  }

  await context.socket.sendMessage(
    targetGroupJid,
    { text: options.caption, mentions: options.mentions },
    sendOpts,
  );
}

async function resolveAuthorizedTopTaxTenant(
  context: CommandContext,
  tenantCode: string | null,
  senderCandidates: string[],
  isSuperOwner: boolean,
): Promise<TenantGroup | null> {
  let targetTenant: TenantGroup | null = null;
  if (tenantCode) {
    targetTenant = await rpgEconomyService.resolveTenantGroup(tenantCode);
    if (!targetTenant) {
      await context.reply(`Grup dengan kode "${tenantCode}" tidak ditemukan.`);
      return null;
    }
  } else {
    targetTenant =
      context.tenantGroup ?? (await rpgEconomyService.resolveTenantGroup(context.chatJid));
    if (!targetTenant) {
      await context.reply("Grup ini belum terdaftar sebagai tenant aktif.");
      return null;
    }
  }

  const normalizedOwner = targetTenant.ownerJid ? normalizeUserJid(targetTenant.ownerJid) : "";
  const isTargetTenantOwner =
    (targetTenant.groupJid === context.chatJid && context.role === "TENANT_OWNER") ||
    (normalizedOwner.length > 0 &&
      senderCandidates.some((jid) => normalizeUserJid(jid) === normalizedOwner));

  if (!isSuperOwner && !isTargetTenantOwner) {
    await context.reply(
      "Perintah pajak kekayaan Top 10 hanya dapat digunakan oleh Super Owner atau Owner Grup non-global.",
    );
    return null;
  }

  if (!isSuperOwner && !targetTenant.excludedFromGlobal) {
    await context.reply(
      "Perintah .pajaktop dikunci pada grup Top Global demi keadilan lintas grup (pajak kekayaan otomatis sudah berjalan di atas Rp 200 Jt). Hanya Super Owner atau grup non-global yang dapat menjalankannya.",
    );
    return null;
  }

  if (
    targetTenant.status === TenantStatus.REMOVED ||
    targetTenant.status === TenantStatus.BLOCKED ||
    targetTenant.isBlocked
  ) {
    await context.reply("Grup target tidak aktif / sedang diblokir.");
    return null;
  }

  return targetTenant;
}

/** Menjalankan penarikan pajak kekayaan Top 10 net worth untuk grup tenant target. */
export async function handleTopWealthTax(context: CommandContext): Promise<void> {
  const senderCandidates = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  const canonicalSender = context.isGroup
    ? await resolveCanonicalSender(context)
    : normalizeUserJid(context.senderUserJid);
  if (canonicalSender && !senderCandidates.includes(canonicalSender)) {
    senderCandidates.push(canonicalSender);
  }

  const isSuperOwner =
    context.role === "SUPER_OWNER" || senderCandidates.some((jid) => roleGuard.isSuperOwner(jid));

  const parsedArgs = parseTopWealthTaxArgs(context);
  if (!parsedArgs.ok) {
    await context.reply(parsedArgs.errorMessage);
    return;
  }

  const targetTenant = await resolveAuthorizedTopTaxTenant(
    context,
    parsedArgs.tenantCode,
    senderCandidates,
    isSuperOwner,
  );
  if (!targetTenant) {
    return;
  }

  try {
    const res = await rpgEconomyService.collectTopWealthTax(
      targetTenant.groupJid,
      parsedArgs.percent,
      canonicalSender || context.senderUserJid,
    );

    const mentions = res.taxedMembers.map((m) => m.userJid);
    const broadcastCaption = formatTopTaxBroadcastCaption(targetTenant, res);
    const topUserJid = res.taxedMembers[0]?.userJid ?? canonicalSender;

    await sendTopTaxBroadcastToGroup(context, targetTenant.groupJid, {
      percent: res.percent,
      totalCollected: res.totalCollected,
      taxedCount: res.taxedMembers.length,
      topUserJid,
      caption: broadcastCaption,
      mentions,
    });

    if (!context.isGroup || targetTenant.groupJid !== context.chatJid) {
      await context.reply(formatTopTaxOwnerSummary(targetTenant, res));
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses pajak Top 10."));
  }
}

export const wealthTaxCommands: CommandDefinition[] = [
  { name: "pajaktop", aliases: ["pajaksultan", "taxtop"], execute: handleTopWealthTax },
];
