import { socialEconomyService } from "../../../services/fun/socialEconomy.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatClanCreated,
  formatClanDonation,
  formatClanHelp,
  formatClanInfo,
  formatClanTopList,
} from "./clan.formatter";
import { ensureGroup, resolveSender, tagOf } from "./socialEconomyContext";

async function handleClanLeave(context: CommandContext, sender: string): Promise<void> {
  const res = await socialEconomyService.leaveClan(context.chatJid, sender);
  if (res.dissolved) {
    await context.reply(`Kamu keluar sebagai anggota terakhir. Geng *${res.clanName}* resmi dibubarkan.`);
    return;
  }
  const leaderNote = res.newLeaderJid
    ? ` Kepemimpinan diserahkan ke ${tagOf(res.newLeaderJid)}.`
    : "";
  await context.reply(`Kamu keluar dari geng *${res.clanName}*.${leaderNote}`, {
    mentions: res.newLeaderJid ? [res.newLeaderJid] : [],
  });
}

async function handleClanKick(context: CommandContext, sender: string): Promise<void> {
  const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (!rawTarget) {
    await context.reply("Tag anggota yang ingin dikeluarkan. Contoh: *.geng kick @anggota*");
    return;
  }
  const target = await identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
  const res = await socialEconomyService.kickClanMember(context.chatJid, sender, target);
  await context.reply(`${tagOf(res.kickedJid)} telah dikeluarkan dari geng *${res.clanName}*.`, {
    mentions: [res.kickedJid],
  });
}

export async function handleGeng(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sub = (context.args[0] ?? "").trim().toLowerCase();
    const rest = context.args.slice(1).join(" ").trim();
    const sender = await resolveSender(context);

    if (!sub || sub === "help") {
      await context.reply(formatClanHelp());
      return;
    }

    if (sub === "buat" || sub === "create") {
      const clan = await socialEconomyService.createClan(context.chatJid, sender, rest);
      await context.reply(formatClanCreated(clan.name, clan.leaderJid), {
        mentions: [clan.leaderJid],
      });
      return;
    }

    if (sub === "join" || sub === "gabung") {
      const clan = await socialEconomyService.joinClan(context.chatJid, sender, rest);
      await context.reply(
        `${tagOf(sender)} resmi bergabung ke geng *${clan.name}*!`,
        { mentions: [sender] },
      );
      return;
    }

    if (sub === "keluar" || sub === "leave") {
      await handleClanLeave(context, sender);
      return;
    }

    if (sub === "donasi" || sub === "donate") {
      const amount = parsePositiveBigIntMoneyInput(context.args[1] ?? "");
      if (amount === null) {
        await context.reply("Nominal donasi tidak valid. Contoh: .geng donasi 50rb");
        return;
      }
      const res = await socialEconomyService.donateToClan(context.chatJid, sender, amount);
      await context.reply(formatClanDonation(sender, res.clanName, amount, res.newTreasury), {
        mentions: [sender],
      });
      return;
    }

    if (sub === "kick") {
      await handleClanKick(context, sender);
      return;
    }

    if (sub === "top" || sub === "list") {
      const clans = await socialEconomyService.listTopClans(context.chatJid);
      if (clans.length === 0) {
        await context.reply("Belum ada geng di grup ini. Buat yang pertama dengan *.geng buat <nama>*!");
        return;
      }
      await context.reply(formatClanTopList(clans));
      return;
    }

    const clan = await socialEconomyService.getClanInfo(
      context.chatJid,
      sender,
      sub === "info" ? rest : context.argsText,
    );
    if (!clan) {
      await context.reply("Geng tidak ditemukan atau kamu belum bergabung di geng mana pun.");
      return;
    }
    const { text, mentions } = formatClanInfo(clan);
    await context.reply(text, { mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses perintah geng."));
  }
}
