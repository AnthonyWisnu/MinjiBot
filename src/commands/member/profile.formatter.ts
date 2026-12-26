import { formatNpcRelationLabel } from "../../services/fun/npcRomance.service";
import { calculateReachableLevel, xpRequiredForLevel } from "../../services/member/level.service";
import type { ProfileView } from "../../services/member/memberProfileView.service";
import { getProfileThemeSpec } from "../../services/member/profileThemes";
import { RANK_THRESHOLDS } from "../../services/member/rank.service";
import { computeMemberNetWorthBreakdown } from "../../services/rpg/netWorth";
import { getPetDisplayName } from "../../services/rpg/rpgCatalog";
import { getFeaturedPet, getLegacyStarXpBonusPercent, getPrimaryNpcPartner, parseRpgState } from "../../services/rpg/rpgState";
import { formatCompactRupiah, formatRupiah, toBigIntSafe } from "../../utils/currency";
import { uiBullet, uiDivider, uiHeader, uiQuickNav, uiSection } from "../../utils/mobileUi";

const BOT_WALLET_MONEY = 88_750_420_500_000n;
const BOT_BANK_BALANCE = 1_250_840_915_000_000n;
const BOT_TOTAL_WEALTH = BOT_WALLET_MONEY + BOT_BANK_BALANCE;

export function formatSultanRupiah(amount: bigint | number): string {
  const val = toBigIntSafe(amount);
  const full = formatRupiah(val);
  return val >= 1_000_000_000n ? `${full} (${formatCompactRupiah(val)})` : full;
}

export function formatBotProfileView(label: string, treasuryBalance: bigint, createdAtWib: string): string {
  return [
    uiHeader("PROFIL RESMI BOT"),
    uiBullet(`Nama: ${label} (MinjiBot)`),
    uiBullet("Gelar: *Bank Sentral Tongkrongan*"),
    uiBullet("Status: Bot Resmi Grup"),
    uiBullet("Level: *Lv.999* (Celestial Sovereign)"),
    uiBullet("XP: 9.847.520 XP"),
    uiDivider(),
    uiSection("Ekonomi & Aset"),
    uiBullet(`Dompet: *${formatSultanRupiah(BOT_WALLET_MONEY)}*`),
    uiBullet(`Bank: *${formatSultanRupiah(BOT_BANK_BALANCE)}*`),
    uiBullet(`Kas Negara Grup: *${formatSultanRupiah(treasuryBalance)}*`),
    uiBullet("Poin Game: 7.420.850 Poin"),
    uiBullet("Limit: 99.850"),
    uiDivider(),
    uiBullet("Streak: 1.095 hari · Menang: 9.998 / 10.000"),
    uiBullet(`Aktif Sejak: ${createdAtWib}`),
    "Proteksi: Kebal *.maling*, *.pajak*, *.serang*, *.duel*, *.tf*, dan *.warn*.",
  ].join("\n");
}

export function formatBotWalletView(label: string, treasuryBalance: bigint): string {
  return [
    uiHeader("BRANKAS RESMI BOT"),
    uiBullet(`Pemilik: ${label} (Bank Sentral MinjiBot)`),
    uiBullet(`Dompet: *${formatSultanRupiah(BOT_WALLET_MONEY)}*`),
    uiBullet(`Bank: *${formatSultanRupiah(BOT_BANK_BALANCE)}*`),
    uiBullet(`Total Aset: *${formatSultanRupiah(BOT_TOTAL_WEALTH)}*`),
    uiBullet(`Kas Negara Grup: *${formatSultanRupiah(treasuryBalance)}*`),
    uiDivider(),
    uiBullet("Poin Game: 7.420.850 Poin"),
    uiBullet("Limit: 99.850"),
    uiBullet("Level: Lv.999 (Celestial Sovereign)"),
    "Dompet bot dijaga sistem 24 jam dan tidak bisa dimaling, dipajaki, atau ditransfer.",
  ].join("\n");
}

export function formatProfileView(
  view: ProfileView,
  label: string,
  role: string,
  isSuperOwner = false,
  groupRank: number | null = null,
): string {
  if (isSuperOwner) {
    return [
      uiHeader("PROFIL ANGGOTA"),
      uiBullet(`Pemilik: ${label}`),
      uiBullet(`Status: *${role}*`),
      uiBullet("Level: *Lv.MAX* (Immortal [MAX])"),
      uiBullet("XP: 999.999 XP"),
      uiDivider(),
      uiBullet("Dompet: *Rp 1 T*"),
      uiBullet("Bank: *Rp 1 T*"),
      uiBullet("Poin Game: 999.999 Poin"),
      uiBullet("Limit: *Tak Terbatas*"),
      uiBullet("Streak: 999 hari · Menang: 999 / 999"),
      uiBullet(`Terdaftar: ${view.createdAtWib}`),
    ].join("\n");
  }

  const { profile, rank, createdAtWib } = view;
  const currentLevel = Math.max(1, profile.level);
  const nextLevelXp = xpRequiredForLevel(currentLevel + 1);
  const rpgState = parseRpgState(profile.rpgState);
  const featuredPet = getFeaturedPet(rpgState);
  const primaryNpc = getPrimaryNpcPartner(rpgState);
  const extraNpcCount = Math.max(0, rpgState.npcRomance.partners.length - 1);
  const extraNpcTag = extraNpcCount > 0 ? ` (+${String(extraNpcCount)} koleksi)` : "";
  const humanPartner = rpgState.spouseJid ?? profile.partnerJid;
  const partnerLine = humanPartner
    ? `Status: Menikah dengan @${humanPartner.split("@")[0] ?? humanPartner}`
    : primaryNpc
      ? `${formatNpcRelationLabel(primaryNpc.relation)} (NPC): *${primaryNpc.name}* (Cinta Lv.${String(primaryNpc.affectionLevel)})${extraNpcTag}`
      : "Pasangan: Jomblo";
  const netWorth = computeMemberNetWorthBreakdown(profile).netWorth;
  const winRate = profile.totalGamesPlayed > 0
    ? `${String(profile.totalGamesWon)} / ${String(profile.totalGamesPlayed)}`
    : "0 / 0";
  const themeSpec = getProfileThemeSpec(rpgState.profileTheme);
  const legacyText = `${String(rpgState.legacyStars)} Bintang (+${String(getLegacyStarXpBonusPercent(rpgState))}% XP) · ${String(rpgState.seasonBadges.length)} Lencana`;

  return [
    uiHeader("PROFIL ANGGOTA"),
    uiBullet(`Pemilik: ${label}`),
    uiBullet(`Status: *${role}*`),
    ...(rpgState.customTitle ? [uiBullet(`Gelar: *${rpgState.customTitle}*`)] : []),
    uiBullet(`Level: *Lv.${String(currentLevel)}* (${rank})${groupRank ? ` · Rank #${String(groupRank)}` : ""}`),
    uiBullet(`XP: ${profile.experience.toLocaleString("id-ID")} / ${nextLevelXp.toLocaleString("id-ID")} XP`),
    uiDivider(),
    uiSection("Ekonomi & Aset"),
    uiBullet(`Dompet: *${formatSultanRupiah(profile.moneyBalance)}*`),
    uiBullet(`Bank: *${formatSultanRupiah(profile.bankBalance)}*`),
    uiBullet(`Total Kekayaan: *${formatCompactRupiah(netWorth)}*`),
    uiBullet(`Poin Game: *${profile.pointsBalance.toLocaleString("id-ID")} Poin*`),
    uiBullet(`Limit: *${String(profile.limitBalance)}*`),
    uiDivider(),
    uiSection("Progres & Sosial"),
    uiBullet(`Streak Harian: ${String(profile.currentStreak)} hari`),
    uiBullet(`Menang Game: ${winRate}`),
    uiBullet(
      featuredPet
        ? `Pet: *${getPetDisplayName(featuredPet.id, featuredPet.stage)}* (Lv.${String(featuredPet.level)} · Power ${String(featuredPet.power)})`
        : "Pet: Belum punya (*.petshop*)",
    ),
    uiBullet(`Season: ${legacyText}`),
    ...(themeSpec.id !== "midnight" ? [uiBullet(`Tema: *${themeSpec.name}*`)] : []),
    uiBullet(partnerLine),
    uiBullet(`Terdaftar: ${createdAtWib}`),
  ].join("\n");
}

export function formatWalletView(view: ProfileView, label: string, isSuperOwner = false): string {
  if (isSuperOwner) {
    return [
      uiHeader("DOMPET & KEKAYAAN"),
      uiBullet(`Pemilik: ${label}`),
      uiBullet("Dompet: *Rp 1 T*"),
      uiBullet("Bank: *Rp 1 T*"),
      uiBullet("Total Aset: *Rp 2 T*"),
      uiBullet("Poin Game: 999.999 Poin"),
      uiBullet("Limit: *Tak Terbatas*"),
      uiBullet("Level: Lv.MAX (Immortal [MAX])"),
    ].join("\n");
  }

  const { profile, rank } = view;
  const money = toBigIntSafe(profile.moneyBalance);
  const bank = toBigIntSafe(profile.bankBalance);
  const netWorth = computeMemberNetWorthBreakdown(profile).netWorth;
  const currentLevel = Math.max(1, profile.level);
  const nextLevelXp = xpRequiredForLevel(currentLevel + 1);
  const walletState = parseRpgState(profile.rpgState);
  const humanPartner = walletState.spouseJid ?? profile.partnerJid;
  const npcPartner = getPrimaryNpcPartner(walletState);
  const partnerLabel = humanPartner
    ? `@${humanPartner.split("@")[0] ?? humanPartner}`
    : npcPartner
      ? `${npcPartner.name} (${formatNpcRelationLabel(npcPartner.relation)} NPC)`
      : "Jomblo";

  return [
    uiHeader("DOMPET & KEKAYAAN"),
    uiBullet(`Pemilik: ${label}`),
    uiBullet(`Dompet: *${formatSultanRupiah(money)}*`),
    uiBullet(`Bank: *${formatSultanRupiah(bank)}*`),
    uiBullet(`Total Cair: *${formatSultanRupiah(money + bank)}*`),
    uiBullet(`Total Kekayaan: *${formatCompactRupiah(netWorth)}*`),
    uiDivider(),
    uiBullet(`Poin Game: *${profile.pointsBalance.toLocaleString("id-ID")} Poin*`),
    uiBullet(`Limit: *${String(profile.limitBalance)}*`),
    uiBullet(`Level: *Lv.${String(currentLevel)}* (${rank})`),
    uiBullet(`XP: ${profile.experience.toLocaleString("id-ID")} / ${nextLevelXp.toLocaleString("id-ID")} XP`),
    uiBullet(`Pasangan: ${partnerLabel}`),
    uiQuickNav([".atm <jml>", ".tukar <poin>", ".levelup"]),
  ].join("\n");
}

export function formatRankListText(): string {
  const orderedTiers = [...RANK_THRESHOLDS].reverse();
  const lines = orderedTiers.map(([rankName, xpNeed], idx) => {
    const exactLv = calculateReachableLevel(xpNeed);
    const minLv = xpRequiredForLevel(exactLv) < xpNeed ? exactLv + 1 : exactLv;
    return `*${String(idx + 1)}. ${rankName}* · ${xpNeed.toLocaleString("id-ID")} XP (~Lv.${String(minLv)})`;
  });
  return [
    uiHeader("DAFTAR TIER RANK RPG"),
    ...lines,
    uiDivider(),
    "Rank ditentukan dari total XP.",
  ].join("\n");
}
