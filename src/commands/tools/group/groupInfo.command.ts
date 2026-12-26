import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { avatarService } from "../../../services/media/avatar.service";
import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { isMediaCommandAllowed } from "../../../utils/dmAccess";
import { extractContactCandidateJids, isPhoneUserJid, normalizeUserJid } from "../../../utils/jid";
import { uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  isAdminOrOwner,
  resolveCanonicalSender,
  tag,
} from "./groupToolsContext";

async function handleGroupInfo(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const metadata = await identityResolverService.getGroupMetadata(context.socket, context.chatJid);
    const treasury = await rpgEconomyService.getGroupTreasury(context.chatJid);
    const totalMembers = metadata?.participants.length ?? 0;
    const totalAdmins = metadata?.participants.filter((p) => Boolean(p.admin)).length ?? 0;
    const desc = metadata?.desc?.trim() ? metadata.desc.trim().slice(0, 300) : "-";

    await context.reply(
      [
        uiHeader("INFO GRUP"),
        `Nama Grup: *${metadata?.subject ?? context.tenantGroup?.name ?? "-"}*`,
        `Kode Grup: *${context.tenantGroup?.tenantCode ?? "-"}*`,
        `Total Anggota: *${String(totalMembers)} orang*`,
        `Jumlah Admin: *${String(totalAdmins)} orang*`,
        `Kas Negara: *${formatRupiah(treasury)}*`,
        "",
        `Deskripsi:\n${desc}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil informasi grup."));
  }
}

async function handleListAdmin(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const metadata = await identityResolverService.getGroupMetadata(context.socket, context.chatJid);
    const admins = (metadata?.participants ?? []).filter((p) => Boolean(p.admin));
    if (admins.length === 0) {
      await context.reply("Tidak ada daftar admin yang ditemukan.");
      return;
    }

    const adminJids: string[] = [];
    const lines = [uiHeader("DAFTAR ADMIN GRUP"), ""];
    admins.forEach((p, idx) => {
      const candidates = extractContactCandidateJids(p);
      const preferred = candidates.find((c) => isPhoneUserJid(c)) ?? candidates[0] ?? p.id;
      adminJids.push(preferred);
      const badge = p.admin === "superadmin" ? " (Pembuat Grup)" : "";
      lines.push(`${String(idx + 1)}. ${tag(preferred)}${badge}`);
    });

    await context.reply(lines.join("\n"), { mentions: adminJids });
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar admin grup."));
  }
}

async function handleTagMe(context: CommandContext): Promise<void> {
  const senderJid = await resolveCanonicalSender(context);
  await context.reply(`${tag(senderJid)} hadir!`, { mentions: [senderJid] });
}

async function handleGroupLink(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const allowed = await isAdminOrOwner(context);
    if (!allowed) {
      context.markFailed?.("rejected");
      await context.reply("Perintah *.link* hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.");
      return;
    }

    const botAdmin = await identityResolverService.isBotGroupAdmin(context.socket, context.chatJid);
    if (!botAdmin) {
      context.markFailed?.("rejected");
      await context.reply("Jadikan bot sebagai admin grup terlebih dahulu untuk mengambil tautan grup.");
      return;
    }

    const code = await context.socket.groupInviteCode(context.chatJid);
    if (!code) {
      context.markFailed?.("error");
      await context.reply("Gagal mengambil tautan undangan grup saat ini.");
      return;
    }

    await context.reply(`${uiHeader("TAUTAN UNDANGAN GRUP")}\nhttps://chat.whatsapp.com/${code}`);
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil tautan undangan grup."));
  }
}

async function handleGetProfilePicture(context: CommandContext): Promise<void> {
  if (!(await isMediaCommandAllowed(context))) {
    context.markFailed?.("rejected");
    await context.reply("Fitur ini hanya tersedia di grup aktif atau chat pribadi anggota grup aktif.");
    return;
  }

  let rawTarget: string | null = null;
  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  } else if (context.args[0]) {
    const rawNum = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(rawNum)) {
      rawTarget = normalizeUserJid(`${rawNum}@s.whatsapp.net`);
    }
  }

  const targetJid = rawTarget
    ? await identityResolverService.resolveCanonicalUserJid(context.socket, context.chatJid, rawTarget)
    : await resolveCanonicalSender(context);
  const altJids = rawTarget ? [rawTarget] : context.senderAltJids;

  const avatar = await avatarService.getAvatarWithFallback(context.socket, targetJid, altJids);
  await context.socket.sendMessage(
    context.chatJid,
    {
      image: avatar,
      caption: `Foto profil ${tag(targetJid)}`,
      mentions: [targetJid],
    },
    { quoted: context.message },
  );
}

export const groupInfoCommands: CommandDefinition[] = [
  { name: "infogrup", aliases: ["infogroup"], execute: handleGroupInfo },
  { name: "listadmin", execute: handleListAdmin },
  { name: "tagme", execute: handleTagMe },
  { name: "link", aliases: ["linkgrup"], execute: handleGroupLink },
  { name: "getpp", aliases: ["getprofile"], execute: handleGetProfilePicture },
];
