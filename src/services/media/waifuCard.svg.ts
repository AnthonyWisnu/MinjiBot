import { formatCompactRupiah, formatRemainingDuration } from "../../utils/currency";
import { clampText, escapeXml, stripInvalidXmlChars } from "../../utils/xml";
import {
  NPC_MARRY_MIN_AFFECTION_LEVEL,
  NPC_MAX_AFFECTION_LEVEL,
  NPC_SLOT_UPGRADE_COSTS,
} from "../fun/npc/npc.constants";
import { formatNpcRelationLabel } from "../fun/npc/npc.utils";
import { MAX_NPC_PARTNER_SLOTS, type NpcPartnerEntry } from "../rpg/rpgState";

export const WAIFU_CARD_W = 960;
export const WAIFU_CARD_H = 720;
export const WAIFU_OWNER_AVATAR_SIZE = 72;
export const WAIFU_OWNER_AVATAR_LEFT = 42;
export const WAIFU_OWNER_AVATAR_TOP = 30;
export const WAIFU_PORTRAIT_W = 152;
export const WAIFU_PORTRAIT_H = 218;

const GRID_X_START = 34;
const GRID_Y_START = 128;
const SLOT_W = 436;
const SLOT_H = 250;
const SLOT_GAP_X = 20;
const SLOT_GAP_Y = 18;
const PORTRAIT_OFFSET_X = 16;
const PORTRAIT_OFFSET_Y = 16;

export interface WaifuSlotCoords {
  cardX: number;
  cardY: number;
  portraitLeft: number;
  portraitTop: number;
}

export interface WaifuCardRenderInput {
  ownerName: string;
  ownerLevel: number;
  maxSlots: number;
  primaryKey: string | null;
  partners: NpcPartnerEntry[];
  ownerAvatarBuffer?: Buffer | null;
  nowMs?: number;
}

export function getWaifuSlotCoords(slotIndex: number): WaifuSlotCoords {
  const col = slotIndex % 2;
  const row = Math.floor(slotIndex / 2);
  const cardX = GRID_X_START + col * (SLOT_W + SLOT_GAP_X);
  const cardY = GRID_Y_START + row * (SLOT_H + SLOT_GAP_Y);
  return {
    cardX,
    cardY,
    portraitLeft: cardX + PORTRAIT_OFFSET_X,
    portraitTop: cardY + PORTRAIT_OFFSET_Y,
  };
}

function getSlotVisualTheme(partner: NpcPartnerEntry, isPrimary: boolean) {
  if (isPrimary) {
    return {
      gradId: "slotPrimary",
      border: "#FBBF24",
      strokeWidth: "2.4",
      badgeBg: partner.relation === "pacar" ? "#B45309" : "#BE123C",
      badgeFg: "#FEF3C7",
      accentText: "#FDE047",
      barStart: "#F59E0B",
      barEnd: "#FDE047",
    };
  }
  if (partner.relation !== "pacar") {
    return {
      gradId: "slotMarried",
      border: "#FB7185",
      strokeWidth: "1.8",
      badgeBg: partner.relation === "suami" ? "#0369A1" : "#E11D48",
      badgeFg: "#FFF1F2",
      accentText: "#FDA4AF",
      barStart: "#E11D48",
      barEnd: "#FB7185",
    };
  }
  return {
    gradId: "slotDating",
    border: "#818CF8",
    strokeWidth: "1.5",
    badgeBg: "#6D28D9",
    badgeFg: "#F5F3FF",
    accentText: "#C4B5FD",
    barStart: "#7C3AED",
    barEnd: "#38BDF8",
  };
}

function renderFilledSlotSvg(
  partner: NpcPartnerEntry,
  slotIdx: number,
  isPrimary: boolean,
  nowMs: number,
): string {
  const { cardX, cardY, portraitLeft, portraitTop } = getWaifuSlotCoords(slotIdx);
  const theme = getSlotVisualTheme(partner, isPrimary);
  const ix = cardX + 184;
  const maxBarW = 228;
  const safeLv = Math.max(1, Math.min(NPC_MAX_AFFECTION_LEVEL, partner.affectionLevel));
  const fillRatio = safeLv / NPC_MAX_AFFECTION_LEVEL;
  const fillW = Math.max(24, Math.round(maxBarW * fillRatio));

  const relLabel = formatNpcRelationLabel(partner.relation).toUpperCase();
  const safeName = escapeXml(clampText(stripInvalidXmlChars(partner.name), 16));
  const safeSource = escapeXml(clampText(stripInvalidXmlChars(partner.sourceTitle), 25));
  const kindLabel = partner.kind === "game" ? "GAME" : "ANIME";
  const sinceText =
    partner.startedAt > 0
      ? formatRemainingDuration(Math.max(1_000, nowMs - partner.startedAt))
      : "Baru jadian";

  let hintText = `Ajak .kencan (butuh Cinta Lv.${String(NPC_MARRY_MIN_AFFECTION_LEVEL)})`;
  if (partner.relation !== "pacar") {
    hintText =
      partner.marriedAt > 0
        ? `Sah • ${formatRemainingDuration(Math.max(1_000, nowMs - partner.marriedAt))}`
        : "Pasangan Sah Sejati";
  } else if (partner.affectionLevel >= NPC_MARRY_MIN_AFFECTION_LEVEL) {
    hintText = "Siap dilamar (.nikahnpc)!";
  }

  const primaryBadge = isPrimary
    ? [
        `<rect x="${String(cardX + SLOT_W - 88)}" y="${String(cardY + 14)}" width="72" height="22" rx="11" fill="#FDE047"/>`,
        `<path d="M ${String(cardX + SLOT_W - 78)} ${String(cardY + 28)} L ${String(cardX + SLOT_W - 78)} ${String(cardY + 21)} L ${String(cardX + SLOT_W - 74)} ${String(cardY + 24)} L ${String(cardX + SLOT_W - 70)} ${String(cardY + 19)} L ${String(cardX + SLOT_W - 66)} ${String(cardY + 24)} L ${String(cardX + SLOT_W - 62)} ${String(cardY + 21)} L ${String(cardX + SLOT_W - 62)} ${String(cardY + 28)} Z" fill="#1C1917"/>`,
        `<text x="${String(cardX + SLOT_W - 56)}" y="${String(cardY + 29)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="bold" fill="#1C1917">UTAMA</text>`,
      ].join("\n")
    : "";

  const statusPillW = Math.min(118, relLabel.length * 8 + 22);

  return [
    `<rect x="${String(cardX)}" y="${String(cardY)}" width="${String(SLOT_W)}" height="${String(SLOT_H)}" rx="18" fill="url(#${theme.gradId})" stroke="${theme.border}" stroke-width="${theme.strokeWidth}"/>`,
    `<rect x="${String(portraitLeft)}" y="${String(portraitTop)}" width="${String(WAIFU_PORTRAIT_W)}" height="${String(WAIFU_PORTRAIT_H)}" rx="14" fill="#0F172A"/>`,
    primaryBadge,
    `<rect x="${String(ix)}" y="${String(cardY + 18)}" width="34" height="22" rx="8" fill="#1E293B" stroke="#475569" stroke-width="1"/>`,
    `<text x="${String(ix + 17)}" y="${String(cardY + 33)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" font-weight="bold" fill="#E2E8F0">#${String(slotIdx + 1)}</text>`,
    `<rect x="${String(ix + 42)}" y="${String(cardY + 18)}" width="${String(statusPillW)}" height="22" rx="11" fill="${theme.badgeBg}"/>`,
    `<text x="${String(ix + 42 + statusPillW / 2)}" y="${String(cardY + 33)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="bold" fill="${theme.badgeFg}">${escapeXml(relLabel)}</text>`,
    `<text x="${String(ix)}" y="${String(cardY + 74)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="21" font-weight="bold" fill="#FFFFFF">${safeName}</text>`,
    `<text x="${String(ix)}" y="${String(cardY + 97)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" fill="#CBD5E1">${safeSource}</text>`,
    `<rect x="${String(ix)}" y="${String(cardY + 107)}" width="54" height="18" rx="6" fill="#0F172A" stroke="#334155" stroke-width="1"/>`,
    `<text x="${String(ix + 27)}" y="${String(cardY + 119)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="10" font-weight="bold" fill="#94A3B8">${kindLabel}</text>`,
    `<line x1="${String(ix)}" y1="${String(cardY + 136)}" x2="${String(cardX + SLOT_W - 22)}" y2="${String(cardY + 136)}" stroke="#334155" stroke-width="1"/>`,
    `<path d="M ${String(ix + 7)} ${String(cardY + 162)} C ${String(ix + 7)} ${String(cardY + 162)} ${String(ix)} ${String(cardY + 157)} ${String(ix)} ${String(cardY + 153)} A 3.5 3.5 0 0 1 ${String(ix + 7)} ${String(cardY + 152)} A 3.5 3.5 0 0 1 ${String(ix + 14)} ${String(cardY + 153)} C ${String(ix + 14)} ${String(cardY + 157)} ${String(ix + 7)} ${String(cardY + 162)} ${String(ix + 7)} ${String(cardY + 162)} Z" fill="${theme.accentText}"/>`,
    `<text x="${String(ix + 22)}" y="${String(cardY + 161)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" font-weight="bold" fill="${theme.accentText}">Cinta Lv.${String(partner.affectionLevel)}/${String(NPC_MAX_AFFECTION_LEVEL)}</text>`,
    `<text x="${String(cardX + SLOT_W - 24)}" y="${String(cardY + 161)}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" fill="#94A3B8">${partner.affectionLevel >= NPC_MAX_AFFECTION_LEVEL ? "MAX" : `EXP ${String(partner.affectionExp)}%`}</text>`,
    `<rect x="${String(ix)}" y="${String(cardY + 171)}" width="${String(maxBarW)}" height="10" rx="5" fill="#0F172A" stroke="#334155" stroke-width="1"/>`,
    `<rect x="${String(ix)}" y="${String(cardY + 171)}" width="${String(fillW)}" height="10" rx="5" fill="url(#bar_${String(slotIdx)})"/>`,
    `<text x="${String(ix)}" y="${String(cardY + 204)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" font-weight="bold" fill="#E2E8F0">${escapeXml(clampText(hintText, 31))}</text>`,
    `<text x="${String(ix)}" y="${String(cardY + 226)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" fill="#94A3B8">Bersama: ${escapeXml(clampText(sinceText, 24))}</text>`,
  ].join("\n");
}

function renderEmptyOrLockedSlotSvg(slotIdx: number, unlocked: boolean): string {
  const { cardX, cardY } = getWaifuSlotCoords(slotIdx);
  const cx = cardX + SLOT_W / 2;
  const cy = cardY + SLOT_H / 2;
  const cost = NPC_SLOT_UPGRADE_COSTS[slotIdx + 1];
  const costText = cost ? `Buka .waifuslot (${formatCompactRupiah(cost)})` : "Buka dengan .waifuslot";

  if (unlocked) {
    return [
      `<rect x="${String(cardX)}" y="${String(cardY)}" width="${String(SLOT_W)}" height="${String(SLOT_H)}" rx="18" fill="#13162D" fill-opacity="0.72" stroke="#6366F1" stroke-width="1.6" stroke-dasharray="8 6"/>`,
      `<circle cx="${String(cx)}" cy="${String(cy - 36)}" r="26" fill="#1E1B4B" stroke="#818CF8" stroke-width="2"/>`,
      `<line x1="${String(cx - 10)}" y1="${String(cy - 36)}" x2="${String(cx + 10)}" y2="${String(cy - 36)}" stroke="#E0E7FF" stroke-width="3" stroke-linecap="round"/>`,
      `<line x1="${String(cx)}" y1="${String(cy - 46)}" x2="${String(cx)}" y2="${String(cy - 26)}" stroke="#E0E7FF" stroke-width="3" stroke-linecap="round"/>`,
      `<text x="${String(cx)}" y="${String(cy + 14)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="bold" fill="#E0E7FF">SLOT ${String(slotIdx + 1)} TERSEDIA</text>`,
      `<text x="${String(cx)}" y="${String(cy + 38)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" fill="#A5B4FC">Ketik .cocoknpc &lt;nama&gt; lalu .tembaknpc</text>`,
    ].join("\n");
  }

  return [
    `<rect x="${String(cardX)}" y="${String(cardY)}" width="${String(SLOT_W)}" height="${String(SLOT_H)}" rx="18" fill="#0E1222" fill-opacity="0.65" stroke="#475569" stroke-width="1.4" stroke-dasharray="6 6"/>`,
    `<circle cx="${String(cx)}" cy="${String(cy - 36)}" r="26" fill="#1E293B" stroke="#64748B" stroke-width="1.6"/>`,
    `<path d="M ${String(cx - 8)} ${String(cy - 36)} V ${String(cy - 43)} A 8 8 0 0 1 ${String(cx + 8)} ${String(cy - 43)} V ${String(cy - 36)}" fill="none" stroke="#94A3B8" stroke-width="2.4"/>`,
    `<rect x="${String(cx - 11)}" y="${String(cy - 36)}" width="22" height="16" rx="4" fill="#94A3B8"/>`,
    `<text x="${String(cx)}" y="${String(cy + 14)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="bold" fill="#CBD5E1">SLOT ${String(slotIdx + 1)} TERKUNCI</text>`,
    `<text x="${String(cx)}" y="${String(cy + 38)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" fill="#94A3B8">${escapeXml(costText)}</text>`,
  ].join("\n");
}

export function buildWaifuCardBaseSvg(input: WaifuCardRenderInput): string {
  const nowMs = input.nowMs ?? Date.now();
  const safeOwner = escapeXml(clampText(stripInvalidXmlChars(input.ownerName), 22));
  const primary =
    input.partners.find((p) => p.characterKey === input.primaryKey) ?? input.partners[0] ?? null;
  const primaryLabel = primary
    ? escapeXml(clampText(stripInvalidXmlChars(primary.name), 18))
    : "Belum Dipilih";

  const barGradients = input.partners
    .slice(0, MAX_NPC_PARTNER_SLOTS)
    .map((p, idx) => {
      const theme = getSlotVisualTheme(p, primary?.characterKey === p.characterKey);
      return [
        `<linearGradient id="bar_${String(idx)}" x1="0%" y1="0%" x2="100%" y2="0%">`,
        `  <stop offset="0%" stop-color="${theme.barStart}"/>`,
        `  <stop offset="100%" stop-color="${theme.barEnd}"/>`,
        `</linearGradient>`,
      ].join("\n");
    })
    .join("\n");

  const slotCards: string[] = [];
  for (let i = 0; i < MAX_NPC_PARTNER_SLOTS; i += 1) {
    const partner = input.partners[i];
    if (partner) {
      slotCards.push(
        renderFilledSlotSvg(partner, i, primary?.characterKey === partner.characterKey, nowMs),
      );
    } else {
      slotCards.push(renderEmptyOrLockedSlotSvg(i, i < input.maxSlots));
    }
  }

  return [
    `<svg width="${String(WAIFU_CARD_W)}" height="${String(WAIFU_CARD_H)}" xmlns="http://www.w3.org/2000/svg">`,
    `  <defs>`,
    `    <linearGradient id="bgMain" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#090B1A"/>`,
    `      <stop offset="52%" stop-color="#14112E"/>`,
    `      <stop offset="100%" stop-color="#1F0E2B"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="slotPrimary" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#28143B"/>`,
    `      <stop offset="100%" stop-color="#17122B"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="slotMarried" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#241128"/>`,
    `      <stop offset="100%" stop-color="#13162D"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="slotDating" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#171738"/>`,
    `      <stop offset="100%" stop-color="#0F172A"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="frameGold" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `      <stop offset="0%" stop-color="#FB7185"/>`,
    `      <stop offset="50%" stop-color="#FDE047"/>`,
    `      <stop offset="100%" stop-color="#A855F7"/>`,
    `    </linearGradient>`,
    barGradients,
    `  </defs>`,
    `  <rect width="${String(WAIFU_CARD_W)}" height="${String(WAIFU_CARD_H)}" rx="28" fill="url(#bgMain)"/>`,
    `  <circle cx="880" cy="60" r="170" fill="#F43F5E" opacity="0.11"/>`,
    `  <circle cx="90" cy="680" r="190" fill="#8B5CF6" opacity="0.11"/>`,
    `  <rect x="10" y="10" width="${String(WAIFU_CARD_W - 20)}" height="${String(WAIFU_CARD_H - 20)}" rx="22" fill="none" stroke="url(#frameGold)" stroke-width="2" opacity="0.65"/>`,
    `  <circle cx="${String(WAIFU_OWNER_AVATAR_LEFT + WAIFU_OWNER_AVATAR_SIZE / 2)}" cy="${String(WAIFU_OWNER_AVATAR_TOP + WAIFU_OWNER_AVATAR_SIZE / 2)}" r="${String(WAIFU_OWNER_AVATAR_SIZE / 2 + 4)}" fill="none" stroke="url(#frameGold)" stroke-width="3"/>`,
    `  <circle cx="${String(WAIFU_OWNER_AVATAR_LEFT + WAIFU_OWNER_AVATAR_SIZE / 2)}" cy="${String(WAIFU_OWNER_AVATAR_TOP + WAIFU_OWNER_AVATAR_SIZE / 2)}" r="${String(WAIFU_OWNER_AVATAR_SIZE / 2)}" fill="#1E293B"/>`,
    `  <text x="132" y="48" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" font-weight="bold" fill="#FDA4AF" letter-spacing="2.2">KOLEKSI PASANGAN &amp; HAREM NPC</text>`,
    `  <text x="132" y="77" font-family="DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="bold" fill="#FFFFFF">${safeOwner}</text>`,
    `  <text x="132" y="100" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" fill="#CBD5E1">Lv.${String(input.ownerLevel)}  |  Slot Terisi: ${String(input.partners.length)} / ${String(input.maxSlots)} (Maks ${String(MAX_NPC_PARTNER_SLOTS)})</text>`,
    `  <rect x="676" y="34" width="250" height="64" rx="14" fill="#171430" stroke="#FBBF24" stroke-width="1.4" stroke-opacity="0.7"/>`,
    `  <text x="694" y="57" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="bold" fill="#FDE047" letter-spacing="1.6">PASANGAN UTAMA</text>`,
    `  <text x="694" y="83" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="bold" fill="#FFFFFF">${primaryLabel}</text>`,
    ...slotCards,
    `  <line x1="34" y1="666" x2="926" y2="666" stroke="#334155" stroke-width="1"/>`,
    `  <text x="34" y="692" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" fill="#94A3B8">.kencan [no]  |  .nikahnpc [no]  |  .waifuku utama [no]  |  .waifuslot</text>`,
    `  <text x="926" y="692" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" font-weight="bold" fill="#CBD5E1">MinjiBot Romance Registry</text>`,
    `</svg>`,
  ].join("\n");
}

export function buildWaifuPortraitOverlaySvg(input: WaifuCardRenderInput): string {
  const frames: string[] = [];
  for (let i = 0; i < Math.min(MAX_NPC_PARTNER_SLOTS, input.partners.length); i += 1) {
    const partner = input.partners[i];
    if (!partner) continue;
    const isPrimary =
      (input.primaryKey ? input.primaryKey === partner.characterKey : i === 0);
    const theme = getSlotVisualTheme(partner, isPrimary);
    const { portraitLeft, portraitTop } = getWaifuSlotCoords(i);
    frames.push(
      `<rect x="${String(portraitLeft)}" y="${String(portraitTop)}" width="${String(WAIFU_PORTRAIT_W)}" height="${String(WAIFU_PORTRAIT_H)}" rx="14" fill="none" stroke="${theme.border}" stroke-width="2" stroke-opacity="0.85"/>`,
    );
  }
  return [
    `<svg width="${String(WAIFU_CARD_W)}" height="${String(WAIFU_CARD_H)}" xmlns="http://www.w3.org/2000/svg">`,
    ...frames,
    `</svg>`,
  ].join("\n");
}
