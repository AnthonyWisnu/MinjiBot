import type { TenantGroup } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";

import {
  extractContactCandidateJids,
  getBotCanonicalJids,
  normalizeJid,
  resolveParticipantWireJid,
  type ParticipantOrContactLike,
} from "../../utils/jid";
import { avatarService } from "../media/avatar.service";

export const DEFAULT_WELCOME_MESSAGE = `Selamat datang {user} di *{group}*.

Sebelum berinteraksi, mohon perhatikan hal berikut:
• Membaca dan menaati aturan di deskripsi grup
• Menjaga etika, kesopanan, dan ketertiban bersama
• Ketik *.menu* untuk mengakses perintah bot

Selamat bergabung dan selamat berdiskusi.`;

export const DEFAULT_GOODBYE_MESSAGE = `*[ PEMBERITAHUAN ]*
{user} telah keluar dari *{group}*.

Terima kasih atas kerja sama dan kebersamaannya selama ini. Sampai jumpa di lain kesempatan.`;

export interface GroupParticipantsUpdate {
  id: string;
  participants: readonly (string | ParticipantOrContactLike)[];
  action: string;
}

export function renderTemplateMessage(template: string, tenantGroup: TenantGroup, mentions: string[]): string {
  const mentionText = mentions.map((jid) => `@${jid.split("@")[0] ?? jid}`).join(" ");
  const groupName = tenantGroup.name ?? "grup ini";
  return template.replaceAll("{user}", mentionText).replaceAll("{group}", groupName).trim();
}

export async function dispatchWelcomeMessages(params: {
  socket: WASocket;
  update: GroupParticipantsUpdate;
  tenantGroup: TenantGroup;
  welcomeTemplate: string | null;
}): Promise<void> {
  const { socket, update, tenantGroup, welcomeTemplate } = params;
  const groupJid = normalizeJid(update.id);

  if (update.participants.length > 3) {
    const normalizedParticipants = update.participants
      .map((p) => resolveParticipantWireJid(p))
      .filter((jid) => jid.length > 0);
    if (normalizedParticipants.length === 0) return;

    const text = renderTemplateMessage(welcomeTemplate ?? DEFAULT_WELCOME_MESSAGE, tenantGroup, normalizedParticipants);
    await socket.sendMessage(groupJid, { text, mentions: normalizedParticipants });
    return;
  }

  const fallbackAvatar = avatarService.getFallbackAvatar();
  for (const participant of update.participants) {
    const participantJid = resolveParticipantWireJid(participant);
    if (!participantJid) continue;

    const text = renderTemplateMessage(welcomeTemplate ?? DEFAULT_WELCOME_MESSAGE, tenantGroup, [participantJid]);
    let profilePicUrl: string | null = null;
    try {
      profilePicUrl = (await socket.profilePictureUrl(participantJid, "image")) ?? null;
    } catch {
      // private or unset profile pic
    }

    if (profilePicUrl) {
      try {
        await socket.sendMessage(groupJid, { image: { url: profilePicUrl }, caption: text, mentions: [participantJid] });
        continue;
      } catch {
        // fallback
      }
    }

    try {
      await socket.sendMessage(groupJid, { image: fallbackAvatar, caption: text, mentions: [participantJid] });
      continue;
    } catch {
      // final text fallback
    }

    await socket.sendMessage(groupJid, { text, mentions: [participantJid] });
  }
}

export async function dispatchGoodbyeMessages(params: {
  socket: WASocket;
  update: GroupParticipantsUpdate;
  tenantGroup: TenantGroup;
  goodbyeTemplate: string | null;
}): Promise<void> {
  const { socket, update, tenantGroup, goodbyeTemplate } = params;
  const groupJid = normalizeJid(update.id);
  const botJids = getBotCanonicalJids(socket);

  for (const participant of update.participants) {
    if (extractContactCandidateJids(participant).some((jid) => botJids.has(jid))) continue;
    const participantJid = resolveParticipantWireJid(participant);
    if (!participantJid) continue;

    const text = renderTemplateMessage(goodbyeTemplate ?? DEFAULT_GOODBYE_MESSAGE, tenantGroup, [participantJid]);
    try {
      await socket.sendMessage(groupJid, { text, mentions: [participantJid] });
    } catch {
      // ignore
    }
  }
}
