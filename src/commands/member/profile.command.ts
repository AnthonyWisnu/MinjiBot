import { roleGuard } from "../../guards/roleGuard";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { avatarService } from "../../services/media/avatar.service";
import { leaderboardService } from "../../services/member/leaderboard.service";
import {
  memberProfileViewService,
  type MemberProfileViewService,
  type ProfileView,
} from "../../services/member/memberProfileView.service";
import { profileCardService } from "../../services/member/profileCard.service";
import { getPetDisplayName } from "../../services/rpg/rpgCatalog";
import { rpgEconomyService } from "../../services/rpg/rpgEconomy.service";
import { getFeaturedPet, parseRpgState } from "../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { toBigIntSafe } from "../../utils/currency";
import { isBotUserJid, normalizeUserJid } from "../../utils/jid";
import { toWibDateKey } from "../../utils/wibDate";
import {
  formatBotProfileView,
  formatBotWalletView,
  formatProfileView,
  formatRankListText,
  formatWalletView,
} from "./profile.formatter";
import { resolveProfileMemberRole, resolveProfileTargetInfo } from "./profileContext";

async function sendMediaOrReply(context: CommandContext, buffer: Buffer | null, caption: string, mentions: string[]) {
  const socket = ((context as { socket?: unknown }).socket ?? {}) as {
    sendMessage?: (j: string, c: { image: Buffer; caption: string; mentions?: string[] }, o?: { quoted?: unknown }) => Promise<unknown>;
  };
  if (buffer && buffer.length > 0 && typeof socket.sendMessage === "function") {
    try {
      await socket.sendMessage(context.chatJid, { image: buffer, caption, mentions }, { quoted: context.message });
      return;
    } catch { /* fallback to text reply */ }
  }
  await context.reply(caption, { mentions });
}

function parseRawTargetJid(context: CommandContext): string | null {
  if (context.mentionedJids[0]) return normalizeUserJid(context.mentionedJids[0]);
  if (context.quoted?.participantJid) return normalizeUserJid(context.quoted.participantJid);
  const raw = context.args[0]?.replace(/^@/, "").trim();
  return raw && /^\d+$/.test(raw) ? normalizeUserJid(`${raw}@s.whatsapp.net`) : null;
}

async function executeProfileOrWallet(
  context: CommandContext,
  mode: "profile" | "wallet",
  service: Pick<MemberProfileViewService, "getOwnProfile" | "getTargetProfile"> = memberProfileViewService,
): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }
  const rawTargetJid = parseRawTargetJid(context);
  const ownSenderJid = normalizeUserJid(context.senderUserJid);
  const senderAltJids = Array.isArray(context.senderAltJids) ? context.senderAltJids : [];
  const senderCandidates = identityResolverService.getCanonicalCandidateSet(ownSenderJid, senderAltJids);

  let resolvedInfo: Awaited<ReturnType<typeof resolveProfileTargetInfo>>;
  let view: ProfileView;
  if (rawTargetJid && !senderCandidates.has(rawTargetJid)) {
    const cand = await resolveProfileTargetInfo(context, rawTargetJid);
    if (isBotUserJid(context.socket, rawTargetJid, cand.userJid, ...cand.avatarAltJids)) {
      let treasury = toBigIntSafe(context.tenantGroup.treasuryBalance);
      try { treasury = await rpgEconomyService.getGroupTreasury(context.chatJid); } catch { /* fallback */ }
      const botText = mode === "wallet"
        ? formatBotWalletView(`@${cand.phone}`, treasury)
        : formatBotProfileView(`@${cand.phone}`, treasury, toWibDateKey(context.tenantGroup.createdAt));
      const avatar = await avatarService.getAvatarWithFallback(context.socket, cand.userJid, cand.avatarAltJids).catch(() => null);
      await sendMediaOrReply(context, avatar, botText, cand.mentions);
      return;
    }
    if (senderCandidates.has(cand.userJid)) {
      resolvedInfo = await resolveProfileTargetInfo(context, ownSenderJid, senderAltJids);
      view = await service.getOwnProfile(context.chatJid, resolvedInfo.userJid);
    } else {
      resolvedInfo = cand;
      const targetView = typeof service.getTargetProfile === "function"
        ? await service.getTargetProfile(context.chatJid, resolvedInfo.userJid)
        : await service.getOwnProfile(context.chatJid, resolvedInfo.userJid);
      if (!targetView) {
        await context.reply("Member tersebut belum memiliki riwayat aktivitas atau profil di grup ini.");
        return;
      }
      view = targetView;
    }
  } else {
    resolvedInfo = await resolveProfileTargetInfo(context, ownSenderJid, senderAltJids);
    view = await service.getOwnProfile(context.chatJid, resolvedInfo.userJid);
  }

  const label = `@${resolvedInfo.phone}`;
  const isSuperOwner = roleGuard.isSuperOwner(resolvedInfo.userJid);
  const rpgState = parseRpgState(view.profile.rpgState);
  const mentions = [...resolvedInfo.mentions];
  for (const partner of [view.profile.partnerJid, rpgState.spouseJid]) {
    if (partner && !mentions.includes(partner)) mentions.push(partner);
  }

  const avatar = await avatarService.getAvatarWithFallback(context.socket, resolvedInfo.userJid, resolvedInfo.avatarAltJids).catch(() => null);
  if (mode === "wallet") {
    await sendMediaOrReply(context, avatar, formatWalletView(view, label, isSuperOwner), mentions);
    return;
  }

  const role = await resolveProfileMemberRole(context, resolvedInfo.userJid, resolvedInfo.mentions);
  const groupRank = isSuperOwner ? null : await leaderboardService.getTopNetWorth(context.chatJid, resolvedInfo.userJid)
    .then((lb) => lb.entries.find((e) => normalizeUserJid(e.userJid) === resolvedInfo.userJid)?.position ?? lb.callerPosition)
    .catch(() => null);
  const text = formatProfileView(view, label, role, isSuperOwner, groupRank);
  const textOnly = context.args.some((a) => ["text", "teks"].includes(a.trim().toLowerCase()));
  const rawSocket = ((context as { socket?: unknown }).socket ?? {}) as { sendMessage?: unknown };

  if (!textOnly && typeof rawSocket.sendMessage === "function") {
    try {
      const featured = getFeaturedPet(rpgState);
      const pushName = (context as { message?: { pushName?: string | null } }).message?.pushName?.trim();
      const cardName = senderCandidates.has(resolvedInfo.userJid) && pushName ? pushName : resolvedInfo.phone;
      const cardPng = await profileCardService.generateCard({
        view, label: cardName, phone: resolvedInfo.phone, role, isSuperOwner, avatarBuffer: avatar,
        themeId: rpgState.profileTheme,
        featuredPet: featured ? { label: getPetDisplayName(featured.id, featured.stage), level: featured.level } : null,
        customTitle: rpgState.customTitle, groupRank,
      });
      await sendMediaOrReply(context, cardPng, text, mentions);
      return;
    } catch { /* fallback to avatar */ }
  }
  await sendMediaOrReply(context, avatar, text, mentions);
}

async function executeSimpleBalance(
  context: CommandContext,
  asset: "poin" | "limit" | "xp",
  service: Pick<MemberProfileViewService, "getOwnProfile"> = memberProfileViewService,
): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }
  const senderInfo = await resolveProfileTargetInfo(
    context,
    context.senderUserJid,
    Array.isArray(context.senderAltJids) ? context.senderAltJids : [],
  );
  const view = await service.getOwnProfile(context.chatJid, senderInfo.userJid);
  const isSuperOwner = roleGuard.isSuperOwner(senderInfo.userJid);
  if (asset === "poin") {
    await context.reply(`Poin kamu: *${isSuperOwner ? "999.999 (Unlimited)" : `${view.profile.pointsBalance.toLocaleString("id-ID")} Poin`}*`);
    return;
  }
  if (asset === "limit") {
    await context.reply(`Limit kamu: *${isSuperOwner ? "Unlimited" : `${String(view.profile.limitBalance)} Limit`}*`);
    return;
  }
  if (["list", "daftar", "tier", "tiers"].includes((context.args[0] ?? "").trim().toLowerCase())) {
    await context.reply(formatRankListText());
    return;
  }
  const xpText = isSuperOwner ? "999.999 XP (Immortal [MAX])" : `${view.profile.experience.toLocaleString("id-ID")} XP (${view.rank})`;
  await context.reply(`XP kamu: *${xpText}*\nKetik .rank list untuk melihat semua 10 tier rank.`);
}

export function createProfileCommands(
  service: Pick<MemberProfileViewService, "getOwnProfile" | "getTargetProfile"> = memberProfileViewService,
): CommandDefinition[] {
  return [
    { name: "profile", aliases: ["profil", "me"], execute: (c) => executeProfileOrWallet(c, "profile", service) },
    { name: "dompet", aliases: ["wallet", "uang", "duit"], execute: (c) => executeProfileOrWallet(c, "wallet", service) },
    { name: "poin", aliases: ["point", "saldo", "ceksaldo"], execute: (c) => executeSimpleBalance(c, "poin", service) },
    { name: "limit", aliases: ["sisa-limit"], execute: (c) => executeSimpleBalance(c, "limit", service) },
    { name: "xp", aliases: ["exp", "rank"], execute: (c) => executeSimpleBalance(c, "xp", service) },
  ];
}

export const profileCommands: CommandDefinition[] = createProfileCommands();
