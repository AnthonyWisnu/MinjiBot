import sharp from "sharp";

import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import type { NpcCharacterKind } from "../../rpg/rpgState";

function sanitizeSvgText(raw: string, maxLen: number): string {
  const cleaned = raw
    .replace(/[^\x20-\x7E\u00A0-\u024F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const clamped = cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(1, maxLen - 2))}..` : cleaned;
  return clamped
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function renderNpcFallbackAvatarImage(input: {
  name: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  accentColor?: string;
}): Promise<Buffer> {
  const accent = input.accentColor ?? (input.kind === "game" ? "#38BDF8" : "#F472B6");
  const initials =
    input.name
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "NP";
  const safeInitials = sanitizeSvgText(initials, 3);
  const safeBadge = sanitizeSvgText(input.kind === "game" ? "GAME NPC" : "ANIME NPC", 16);
  const safeSource = sanitizeSvgText(input.sourceTitle, 22);

  const svg = Buffer.from(
    [
      `<svg width="360" height="360" xmlns="http://www.w3.org/2000/svg">`,
      `  <defs>`,
      `    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
      `      <stop offset="0%" stop-color="#0F172A"/>`,
      `      <stop offset="55%" stop-color="#1E1B4B"/>`,
      `      <stop offset="100%" stop-color="${accent}"/>`,
      `    </linearGradient>`,
      `  </defs>`,
      `  <rect width="360" height="360" fill="url(#bg)"/>`,
      `  <circle cx="180" cy="155" r="96" fill="rgba(15,23,42,0.55)" stroke="${accent}" stroke-width="6"/>`,
      `  <text x="180" y="182" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="84" font-weight="bold" fill="#F8FAFC">${safeInitials}</text>`,
      `  <rect x="108" y="268" width="144" height="28" rx="14" fill="${accent}"/>`,
      `  <text x="180" y="287" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="14" font-weight="bold" fill="#0F172A">${safeBadge}</text>`,
      `  <text x="180" y="324" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="16" fill="#E2E8F0">${safeSource}</text>`,
      `</svg>`,
    ].join("\n"),
  );

  return mediaQueueService.imageComputeQueue.run(async () =>
    sharp(svg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
  );
}
