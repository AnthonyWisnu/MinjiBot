import type { WAMessageKey } from "@whiskeysockets/baileys";

import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { getBotCanonicalJids, normalizeUserJid } from "../../../utils/jid";

export async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di dalam grup aktif.");
    return false;
  }
  return true;
}

export async function ensureGroupAdminAndBotAdmin(context: CommandContext): Promise<boolean> {
  if (!(await ensureActiveGroup(context))) return false;

  const isWaAdmin = await identityResolverService.isGroupAdmin(
    context.socket,
    context.chatJid,
    context.senderJid,
    context.senderAltJids,
  );
  const canManage =
    isWaAdmin ||
    context.role === "SUPER_OWNER" ||
    context.role === "TENANT_OWNER" ||
    context.role === "TENANT_ADMIN";
  if (!canManage) {
    await context.reply("Perintah ini hanya dapat digunakan oleh Admin Grup atau Owner.");
    return false;
  }

  const botJids = Array.from(getBotCanonicalJids(context.socket));
  const botPrimary = botJids[0];
  const isBotAdmin = botPrimary
    ? await identityResolverService.isGroupAdmin(context.socket, context.chatJid, botPrimary, botJids)
    : false;
  if (!isBotAdmin) {
    await context.reply(
      "Jadikan bot sebagai Admin Grup terlebih dahulu agar fitur ini dapat dijalankan.",
    );
    return false;
  }

  return true;
}

export function buildQuotedMessageKey(context: CommandContext): WAMessageKey | null {
  if (!context.quoted?.id) {
    return null;
  }
  const botJids = getBotCanonicalJids(context.socket);
  const isFromMe = context.quoted.participantJid
    ? botJids.has(normalizeUserJid(context.quoted.participantJid))
    : false;
  return {
    remoteJid: context.chatJid,
    id: context.quoted.id,
    participant: context.quoted.participantJid,
    fromMe: isFromMe,
  };
}
