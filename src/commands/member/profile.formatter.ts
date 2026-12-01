import { formatNpcRelationLabel } from "../../services/fun/npcRomance.service";
import { calculateReachableLevel, xpRequiredForLevel } from "../../services/member/level.service";
import type { ProfileView } from "../../services/member/memberProfileView.service";
import { getProfileThemeSpec } from "../../services/member/profileThemes";
import { RANK_THRESHOLDS } from "../../services/member/rank.service";
import { computeMemberNetWorthBreakdown } from "../../services/rpg/netWorth";
import { getPetDisplayName } from "../../services/rpg/rpgCatalog";
import { getFeaturedPet, getLegacyStarXpBonusPercent, getPrimaryNpcPartner, parseRpgState } from "../../services/rpg/rpgState";
import { formatCompactRupiah, formatRupiah, toBigIntSafe } from "../../utils/currency";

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
    "*[ PROFIL RESMI BOT ]*",
    `User: ${label} (MinjiBot V3)`,
    "Gelar: *Bank Sentral Tongkrongan* | Role: Official System Bot",
    "Level: Lv.999 (Celestial Sovereign [TOP]) | XP: 9.847.520",
    `Uang Dompet: ${formatSultanRupiah(BOT_WALLET_MONEY)}`,
    `Saldo Bank: ${formatSultanRupiah(BOT_BANK_BALANCE)}`,
    `Kas Negara Grup: ${formatSultanRupiah(treasuryBalance)}`,
    "Poin Game: 7.420.850 Poin | Limit: 99.850 Limit | Streak: 1.095 hari",
    "Game Menang: 9.998 / 10.000 | Pasangan: Fokus Mengelola Sistem Grup",
    `Profil Dibuat: ${createdAtWib}`,
    "Proteksi Sistem: Kebal .maling, .pajak, .serang, .duel, .transfer & .warn.",
  ].join("\n");
}

export function formatBotWalletView(label: string, treasuryBalance: bigint): string {
  return [
    "*[ BRANKAS RESMI BOT ]*",
    `Pemilik: ${label} (Bank Sentral MinjiBot)`,
    `Uang Dompet: ${formatSultanRupiah(BOT_WALLET_MONEY)}`,
    `Bank / Cadangan: ${formatSultanRupiah(BOT_BANK_BALANCE)}`,
    `Total Aset Bot: ${formatSultanRupiah(BOT_TOTAL_WEALTH)}`,
    `Kas Negara Grup: ${formatSultanRupiah(treasuryBalance)}`,
    "Poin Game: 7.420.850 Poin | Limit: 99.850 Limit | Level: Lv.999 (Celestial Sovereign [TOP])",
    "Dompet bot dijaga sistem 24 jam. Tidak bisa dimaling, dipajaki, ditransfer, atau dibarter.",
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
      "*[ PROFIL MEMBER ]*",
      `User: ${label} | Role: ${role}`,
      "Level: Lv.MAX (Immortal [MAX]) | XP: 999.999 XP",
      "Uang Dompet: Rp 999.999.999.999 (Rp 1 T) | Bank: Rp 999.999.999.999 (Rp 1 T)",
      "Poin Game: 999.999 Poin | Limit: Unlimited | Streak: 999 hari | Menang: 999 / 999",
      `Profil Dibuat: ${view.createdAtWib}`,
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
  const legacyText = `${String(rpgState.legacyStars)} Bintang (+${String(getLegacyStarXpBonusPercent(rpgState))}% XP) | ${String(rpgState.seasonBadges.length)} Badge`;

  return [
    "*[ PROFIL MEMBER ]*",
    `User: ${label} | Role: ${role}`,
    ...(rpgState.customTitle ? [`Gelar: *${rpgState.customTitle}*`] : []),
    `Level: Lv.${String(currentLevel)} (${rank})${groupRank ? ` | Rank #${String(groupRank)}` : ""}`,
    `XP: ${profile.experience.toLocaleString("id-ID")} / ${nextLevelXp.toLocaleString("id-ID")} XP`,
    `Dompet: ${formatSultanRupiah(profile.moneyBalance)} | Bank: ${formatSultanRupiah(profile.bankBalance)}`,
    `Net Worth: *${formatCompactRupiah(netWorth)}*`,
    `Poin: ${profile.pointsBalance.toLocaleString("id-ID")} Poin | Limit: ${String(profile.limitBalance)} Limit`,
    `Streak: ${String(profile.currentStreak)} hari | Game Menang: ${winRate}`,
    featuredPet
      ? `Pet Andalan: *${getPetDisplayName(featuredPet.id, featuredPet.stage)}* (Lv.${String(featuredPet.level)} | Power ${String(featuredPet.power)})`
      : "Pet Andalan: Belum punya (.petshop)",
    `Veteran & Season: ${legacyText}`,
    ...(themeSpec.id !== "midnight" ? [`Tema Kartu: *${themeSpec.name}*`] : []),
    partnerLine,
    `Profil Dibuat: ${createdAtWib}`,
  ].join("\n");
}

export function formatWalletView(view: ProfileView, label: string, isSuperOwner = false): string {
  if (isSuperOwner) {
    return [
      "*[ DOMPET & KEKAYAAN ]*",
      `Pemilik: ${label}`,
      "Dompet: Rp 999.999.999.999 (Rp 1 T) | Bank: Rp 999.999.999.999 (Rp 1 T)",
      "Total Aset: Rp 1.999.999.999.998 (Rp 2 T)",
      "Poin: 999.999 Poin | Limit: Unlimited | Level: Lv.MAX (Immortal [MAX])",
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
    "*[ DOMPET & KEKAYAAN ]*",
    `Pemilik: ${label}`,
    `Uang Dompet: ${formatSultanRupiah(money)}`,
    `Bank / ATM: ${formatSultanRupiah(bank)}`,
    `Total Likuid: ${formatSultanRupiah(money + bank)} | Net Worth: *${formatCompactRupiah(netWorth)}*`,
    `Poin Game: ${profile.pointsBalance.toLocaleString("id-ID")} Poin | Limit: ${String(profile.limitBalance)} Limit`,
    `Level: Lv.${String(currentLevel)} (${rank}) | XP: ${profile.experience.toLocaleString("id-ID")} / ${nextLevelXp.toLocaleString("id-ID")}`,
    `Pasangan: ${partnerLabel}`,
    "Tips: .atm <jumlah> untuk simpan aman ke Bank, .tukar <poin> ubah Uang jadi Poin, .levelup untuk naik level.",
  ].join("\n");
}

export function formatRankListText(): string {
  const orderedTiers = [...RANK_THRESHOLDS].reverse();
  const lines = orderedTiers.map(([rankName, xpNeed], idx) => {
    const exactLv = calculateReachableLevel(xpNeed);
    const minLv = xpRequiredForLevel(exactLv) < xpNeed ? exactLv + 1 : exactLv;
    return `${String(idx + 1)}. *${rankName}* - ${xpNeed.toLocaleString("id-ID")} XP (~Lv.${String(minLv)})`;
  });
  return [
    "*[ DAFTAR TIER RANK RPG ]*",
    ...lines,
    "Rank ditentukan dari total XP.",
  ].join("\n");
}
