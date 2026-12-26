import { parseClanMembers } from "../../../repositories/groupClan.repository";
import { CLAN_CREATE_PRICE } from "../../../services/fun/socialEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./socialEconomyContext";

export function formatClanHelp(): string {
  return [
    uiHeader("GENG / KLAN GRUP"),
    uiBoldField("Biaya Buat", formatCompactRupiah(CLAN_CREATE_PRICE)),
    "",
    uiSection("Menu Geng"),
    uiBullet("*.geng buat <nama>*: Dirikan geng baru"),
    uiBullet("*.geng join <nama>*: Gabung ke geng"),
    uiBullet("*.geng info [nama]*: Lihat info & anggota"),
    uiBullet("*.geng donasi <uang>*: Isi kas geng"),
    uiBullet("*.geng top*: Peringkat geng terbaik"),
    uiBullet("*.geng keluar*: Keluar dari geng"),
    uiBullet("*.geng kick @anggota*: Keluarkan anggota (Ketua)"),
    uiQuickNav([".gengupgrade", ".gengbuff", ".gengwar <nama>"]),
  ].join("\n");
}

export function formatClanCreated(name: string, leaderJid: string): string {
  return [
    uiHeader("GENG BARU BERDIRI"),
    uiBoldField("Nama", name),
    uiField("Ketua", tagOf(leaderJid)),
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
    uiHeader("DONASI KAS GENG"),
    uiField("Donatur", tagOf(sender)),
    uiBoldField("Geng", clanName),
    uiField("Donasi", formatRupiah(amount)),
    uiBoldField("Total Kas", formatRupiah(newTreasury)),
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
      `  Anggota: ${String(count)} org · ${String(c.warWins)}x War`,
      `  Kas: *${formatCompactRupiah(c.treasuryBalance)}*`,
    ].join("\n");
  });

  return [
    uiHeader("TOP GENG GRUP"),
    `Peringkat ${String(Math.min(10, clans.length))} Geng Terbaik`,
    "",
    lines.join("\n\n"),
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
    uiHeader("INFO MARKAS GENG"),
    uiBoldField("Nama", clan.name),
    uiField("Ketua", tagOf(clan.leaderJid)),
    uiField("Level", `Lv.${String(clan.level)} (${String(clan.warWins)}x Menang War)`),
    uiBoldField("Kas", formatCompactRupiah(clan.treasuryBalance)),
    uiField("Anggota", `${String(members.length)} orang`),
    "",
    uiSection("Daftar Anggota"),
    ...members.map((m, i) => `${String(i + 1)}. ${tagOf(m)}`),
    uiQuickNav([".geng donasi <uang>", ".gengupgrade", ".gengbuff"]),
  ].join("\n");
  return { text, mentions: members };
}
