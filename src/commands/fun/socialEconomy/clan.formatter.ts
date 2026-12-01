import { parseClanMembers } from "../../../repositories/groupClan.repository";
import { CLAN_CREATE_PRICE } from "../../../services/fun/socialEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./socialEconomyContext";

export function formatClanHelp(): string {
  return [
    "╭─〔 GENG / KLAN GRUP 〕─╮",
    `│ Biaya Buat : *${formatCompactRupiah(CLAN_CREATE_PRICE)}*`,
    "╰───────────────────────╯",
    "",
    "*Menu Geng:*",
    "  ├ `.geng buat <nama>` — Dirikan geng",
    "  ├ `.geng join <nama>` — Gabung geng",
    "  ├ `.geng info [nama]` — Info & anggota",
    "  ├ `.geng donasi <uang>` — Isi kas geng",
    "  ├ `.geng top` — Peringkat geng",
    "  ├ `.geng keluar` — Keluar geng",
    "  └ `.geng kick @user` — Kick (Ketua)",
    "",
    "*Perang & Upgrade:*",
    "• `.gengupgrade` | `.gengbuff` | `.gengwar <nama>`",
  ].join("\n");
}

export function formatClanCreated(name: string, leaderJid: string): string {
  return [
    "*── [ GENG BARU BERDIRI! ] ──*",
    `Nama  : *${name}*`,
    `Ketua : ${tagOf(leaderJid)}`,
    "",
    `Ajak teman bergabung dengan *.geng join ${name}*!`,
  ].join("\n");
}

export function formatClanDonation(
  sender: string,
  clanName: string,
  amount: bigint,
  newTreasury: bigint,
): string {
  return [
    "*── [ DONASI KAS GENG ] ──*",
    `Donatur  : ${tagOf(sender)}`,
    `Geng     : *${clanName}*`,
    `Donasi   : ${formatRupiah(amount)}`,
    `Total Kas: *${formatRupiah(newTreasury)}*`,
  ].join("\n");
}

export function formatClanTopList(
  clans: {
    name: string;
    level: number;
    warWins: number;
    treasuryBalance: bigint;
    memberJids: unknown;
  }[],
): string {
  const lines = clans.slice(0, 10).map((c, idx) => {
    const count = parseClanMembers(c.memberJids).length;
    return [
      `*${String(idx + 1)}. ${c.name}* (Lv.${String(c.level)})`,
      `  ├ Anggota : ${String(count)} org | ${String(c.warWins)}x War`,
      `  └ Kas     : *${formatCompactRupiah(c.treasuryBalance)}*`,
    ].join("\n");
  });

  return [
    "╭─〔 TOP GENG GRUP 〕─╮",
    `│ Peringkat ${String(Math.min(10, clans.length))} Geng Terbaik`,
    "╰────────────────────╯",
    "",
    ...lines,
  ].join("\n");
}

export function formatClanInfo(clan: {
  name: string;
  leaderJid: string;
  level: number;
  warWins: number;
  treasuryBalance: bigint;
  memberJids: unknown;
}): { text: string; mentions: string[] } {
  const members = parseClanMembers(clan.memberJids);
  const text = [
    "╭─〔 INFO MARKAS GENG 〕─╮",
    `│ Nama    : *${clan.name}*`,
    `│ Ketua   : ${tagOf(clan.leaderJid)}`,
    `│ Level   : *Lv.${String(clan.level)}* (${String(clan.warWins)}x Menang War)`,
    `│ Kas     : *${formatCompactRupiah(clan.treasuryBalance)}*`,
    `│ Anggota : ${String(members.length)} orang`,
    "╰───────────────────────╯",
    "",
    "*Daftar Anggota:*",
    ...members.map((m, i) => {
      const branch = i === members.length - 1 ? "└" : "├";
      return `  ${branch} ${String(i + 1)}. ${tagOf(m)}`;
    }),
    "",
    "*Perintah Cepat:* `.geng donasi <uang>` | `.gengupgrade` | `.gengbuff`",
  ].join("\n");
  return { text, mentions: members };
}
