import { computeMemberNetWorthBreakdown } from "../rpg/netWorth";
import { getLegacyStarXpBonusPercent, getPrimaryNpcPartner, parseRpgState } from "../rpg/rpgState";
import type { ProfileCardInput } from "./profileCard.service";
import type { ProfileThemeSpec } from "./profileThemes";
import { resolveEffectiveLevel } from "./level.service";
import { rankProgress, type MemberRank } from "./rank.service";
import { formatCompactRupiah } from "../../utils/currency";
import { clampText, escapeXml } from "../../utils/xml";

const RANK_COLORS: Record<MemberRank, string> = {
  Warrior: "#94A3B8", Elite: "#38BDF8", Master: "#34D399", Grandmaster: "#A855F7", Epic: "#F43F5E",
  Legend: "#F59E0B", Mythic: "#EF4444", "Mythical Honor": "#06B6D4", "Mythical Glory": "#FACC15", "Immortal [MAX]": "#EC4899",
};

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return phone;
  return `+${digits.slice(0, 4)}-****-${digits.slice(-3)}`;
}

function buildXpMetrics(isSuperOwner: boolean, experience: number): { xpText: string; barWidth: number } {
  if (isSuperOwner) return { xpText: "999.999 XP [MAX]", barWidth: 480 };
  const progress = rankProgress(experience);
  if (progress.next === null) return { xpText: `${experience.toLocaleString("id-ID")} XP [MAX]`, barWidth: 480 };
  const span = progress.next - progress.threshold;
  const pct = span > 0 ? Math.min(100, Math.max(5, Math.round((progress.current / span) * 100))) : 100;
  return {
    xpText: `${experience.toLocaleString("id-ID")} / ${progress.next.toLocaleString("id-ID")} XP`,
    barWidth: Math.round((pct / 100) * 480),
  };
}

function formatBox(x: number, y: number, title: string, value: string, sub: string, valColor: string, theme: ProfileThemeSpec): string {
  return [
    `<rect x="${String(x)}" y="${String(y)}" width="154" height="82" rx="12" fill="url(#boxBg)" stroke="${theme.boxStroke}" stroke-width="1" />`,
    `<text x="${String(x + 12)}" y="${String(y + 22)}" font-family="Arial, Helvetica, sans-serif" font-size="10" font-weight="bold" fill="#94A3B8">${escapeXml(title)}</text>`,
    `<text x="${String(x + 12)}" y="${String(y + 48)}" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="bold" fill="${valColor}">${escapeXml(clampText(value, 18, ".."))}</text>`,
    `<text x="${String(x + 12)}" y="${String(y + 68)}" font-family="Arial, Helvetica, sans-serif" font-size="10" fill="#CBD5E1">${escapeXml(clampText(sub, 24, ".."))}</text>`,
  ].join("\n");
}

export function buildProfileCardSvg(input: ProfileCardInput, theme: ProfileThemeSpec): string {
  const { view, label, phone, role, isSuperOwner = false } = input;
  const { profile, rank } = view;
  const rpgState = parseRpgState(profile.rpgState);
  const rankColor = (RANK_COLORS as Partial<Record<string, string>>)[rank] ?? theme.accentPrimary;
  const accentColor = theme.id !== "midnight" ? theme.accentPrimary : rankColor;
  const { xpText, barWidth } = buildXpMetrics(isSuperOwner, profile.experience);

  const safeMaskedPhone = escapeXml(clampText(maskPhoneNumber(phone), 32, "..."));
  const safeName = escapeXml(clampText(label, 20, "..."));
  const safeRole = escapeXml(clampText(role.toUpperCase(), 20, "..."));
  const safeRank = escapeXml(clampText(rank.toUpperCase(), 22, "..."));
  const safeThemeName = escapeXml(clampText(theme.name.toUpperCase(), 18, "..."));
  const safeCreatedAt = escapeXml(clampText(view.createdAtWib, 40, "..."));
  const safeCustomTitle = input.customTitle ? escapeXml(clampText(input.customTitle.toUpperCase(), 22, "...")) : null;
  const petText = input.featuredPet ? `${input.featuredPet.label.toUpperCase()} LV.${String(input.featuredPet.level)}` : "BELUM ADA PET";
  const safePetBadge = escapeXml(clampText(petText, 24, "..."));

  const levelNum = isSuperOwner ? "MAX" : String(resolveEffectiveLevel(profile));
  const rankTag = isSuperOwner ? "OWNER" : input.groupRank ? `#${String(input.groupRank)}` : "-";
  const legacyStars = rpgState.legacyStars;
  const legacyXpPct = getLegacyStarXpBonusPercent(rpgState);
  const badgeCount = rpgState.seasonBadges.length;
  const latestBadge = rpgState.seasonBadges[badgeCount - 1]?.label ?? "Belum Ada Badge";

  const walletStr = isSuperOwner ? "Rp 1 T" : formatCompactRupiah(profile.moneyBalance);
  const bankStr = isSuperOwner ? "Rp 1 T" : formatCompactRupiah(profile.bankBalance);
  const netWorth = input.netWorth ?? (isSuperOwner ? 2_000_000_000_000n : computeMemberNetWorthBreakdown(profile).netWorth);
  const netWorthStr = formatCompactRupiah(netWorth);
  const pointsStr = (isSuperOwner ? 999999 : profile.pointsBalance).toLocaleString("id-ID");
  const limitStr = isSuperOwner ? "UNLIMITED" : String(profile.limitBalance);
  const streakStr = `${String(isSuperOwner ? 999 : profile.currentStreak)} Hari`;
  const winPct = profile.totalGamesPlayed > 0 ? Math.round((profile.totalGamesWon / profile.totalGamesPlayed) * 100) : 0;
  const winRateStr = isSuperOwner ? "100% (999/999)" : `${String(winPct)}% (${String(profile.totalGamesWon)}/${String(profile.totalGamesPlayed)})`;

  const humanPartner = rpgState.spouseJid ?? profile.partnerJid;
  const npcPartner = getPrimaryNpcPartner(rpgState);
  const partnerMain = input.partnerLabel ?? (humanPartner ? maskPhoneNumber(humanPartner.split("@")[0] ?? humanPartner) : npcPartner ? npcPartner.name : "Jomblo");
  const partnerSub = humanPartner ? "Pasangan Sah" : npcPartner ? `NPC Lv.${String(npcPartner.affectionLevel)}` : "Belum Menikah";

  const boxes = [
    formatBox(250, 204, "DOMPET & BANK", walletStr, `Bank: ${bankStr}`, "#FBBF24", theme),
    formatBox(413, 204, "TOTAL KEKAYAAN", netWorthStr, `Peringkat: ${rankTag}`, accentColor, theme),
    formatBox(576, 204, "POIN & LIMIT", `${pointsStr} P`, `Limit: ${limitStr}`, "#38BDF8", theme),
    formatBox(250, 296, "LEVEL & WIN", `Lv.${levelNum}`, `Win: ${winRateStr}`, theme.accentSecondary, theme),
    formatBox(413, 296, "PASANGAN", partnerMain, partnerSub, "#F472B6", theme),
    formatBox(576, 296, "SEASON & LEGACY", `${String(badgeCount)} Badge`, `Legacy ${String(legacyStars)}* (+${String(legacyXpPct)}% XP) | ${latestBadge}`, "#A78BFA", theme),
  ].join("\n  ");

  return `<svg width="800" height="450" viewBox="0 0 800 450" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="cardBg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${theme.bgStart}" /><stop offset="60%" stop-color="${theme.bgMid}" /><stop offset="100%" stop-color="${theme.bgEnd}" /></linearGradient>
    <linearGradient id="xpBar" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="${accentColor}" /><stop offset="100%" stop-color="${theme.accentSecondary}" /></linearGradient>
    <linearGradient id="boxBg" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="${theme.boxStart}" stop-opacity="0.92" /><stop offset="100%" stop-color="${theme.boxEnd}" stop-opacity="0.92" /></linearGradient>
  </defs>
  <rect width="100%" height="100%" rx="24" fill="url(#cardBg)" />
  <rect width="100%" height="100%" rx="24" fill="none" stroke="${theme.borderColor}" stroke-opacity="0.45" stroke-width="2.5" />
  <circle cx="120" cy="120" r="95" fill="${theme.glowColor}" fill-opacity="0.14" filter="blur(40px)" />
  <circle cx="700" cy="350" r="115" fill="${theme.accentSecondary}" fill-opacity="0.1" filter="blur(50px)" />
  <circle cx="130" cy="155" r="76" fill="none" stroke="${accentColor}" stroke-width="4" stroke-opacity="0.85" />
  <circle cx="130" cy="155" r="82" fill="none" stroke="${theme.accentSecondary}" stroke-width="1" stroke-dasharray="6,6" stroke-opacity="0.55" />
  <rect x="48" y="244" width="164" height="30" rx="15" fill="${rankColor}" />
  <text x="130" y="264" font-family="Arial, Helvetica, sans-serif" font-size="12.5" font-weight="bold" fill="#0f172a" text-anchor="middle">${safeRank}</text>
  <rect x="42" y="284" width="176" height="28" rx="14" fill="url(#boxBg)" stroke="${input.featuredPet ? accentColor : theme.boxStroke}" stroke-width="1.2" />
  <text x="130" y="302" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="${input.featuredPet ? theme.accentSecondary : "#94A3B8"}" text-anchor="middle">${safePetBadge}</text>
  <rect x="42" y="322" width="176" height="28" rx="14" fill="url(#boxBg)" stroke="${theme.boxStroke}" stroke-width="1" />
  <text x="130" y="340" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="#FBBF24" text-anchor="middle">LEGACY ${String(legacyStars)} STAR | RANK ${escapeXml(rankTag)}</text>
  <rect x="42" y="360" width="176" height="26" rx="13" fill="url(#boxBg)" stroke="${theme.boxStroke}" stroke-width="1" />
  <text x="130" y="377" font-family="Arial, Helvetica, sans-serif" font-size="10" font-weight="bold" fill="#FB923C" text-anchor="middle">STREAK: ${escapeXml(streakStr.toUpperCase())}</text>
  <text x="250" y="64" font-family="Arial, Helvetica, sans-serif" font-size="27" font-weight="bold" fill="#F8FAFC">${safeName}</text>
  <text x="250" y="90" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#94A3B8">${safeMaskedPhone}${safeCustomTitle ? ` | ${safeCustomTitle}` : ""}</text>
  <rect x="250" y="106" width="142" height="24" rx="12" fill="${theme.boxStart}" stroke="${theme.boxStroke}" stroke-width="1" />
  <text x="321" y="122" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="#E2E8F0" text-anchor="middle">${safeRole}</text>
  <rect x="402" y="106" width="166" height="24" rx="12" fill="${theme.boxEnd}" stroke="${accentColor}" stroke-opacity="0.65" stroke-width="1" />
  <text x="485" y="122" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="${accentColor}" text-anchor="middle">TEMA: ${safeThemeName}</text>
  <rect x="578" y="106" width="152" height="24" rx="12" fill="${theme.boxEnd}" stroke="${theme.boxStroke}" stroke-width="1" />
  <text x="654" y="122" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="#F8FAFC" text-anchor="middle">LV.${escapeXml(levelNum)} | ${escapeXml(rankTag)}</text>
  <text x="250" y="156" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#E2E8F0">PROGRES TIER</text>
  <text x="730" y="156" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="${accentColor}" text-anchor="end">${escapeXml(xpText)}</text>
  <rect x="250" y="168" width="480" height="14" rx="7" fill="${theme.boxEnd}" stroke="${theme.boxStroke}" stroke-width="1" />
  <rect x="250" y="168" width="${String(barWidth)}" height="14" rx="7" fill="url(#xpBar)" />
  ${boxes}
  <text x="55" y="420" font-family="Arial, Helvetica, sans-serif" font-size="11" fill="#94A3B8">MINJIBOT - KARTU PROFIL ANGGOTA</text>
  <text x="730" y="420" font-family="Arial, Helvetica, sans-serif" font-size="11" fill="#94A3B8" text-anchor="end">Bergabung: ${safeCreatedAt}</text>
</svg>`;
}
