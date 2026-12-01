import sharp from "sharp";

import { AppUserError } from "../../../errors/appUserError";
import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { clampText, escapeXml, stripInvalidXmlChars } from "../../../utils/xml";

const TAHTA_SIZE = 800;
const CARBON_WIDTH = 800;

export async function renderTahtaSvgBuffer(rawText: string): Promise<Buffer> {
  const cleaned = stripInvalidXmlChars(rawText).trim().toUpperCase();
  if (!cleaned) {
    throw new AppUserError("Masukkan teks untuk poster Harta Tahta. Contoh: *.tahta MINJI*");
  }
  const nameText = clampText(cleaned, 20, "");
  const nameFontSize = nameText.length <= 7 ? 128 : nameText.length <= 12 ? 96 : 68;

  const svg = [
    `<svg width="${String(TAHTA_SIZE)}" height="${String(TAHTA_SIZE)}" viewBox="0 0 800 800" xmlns="http://www.w3.org/2000/svg">`,
    `  <defs>`,
    `    <linearGradient id="neon" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#FF2E93"/>`,
    `      <stop offset="38%" stop-color="#FFE600"/>`,
    `      <stop offset="72%" stop-color="#00F5D4"/>`,
    `      <stop offset="100%" stop-color="#9B5DE5"/>`,
    `    </linearGradient>`,
    `    <radialGradient id="bg" cx="50%" cy="50%" r="65%">`,
    `      <stop offset="0%" stop-color="#191628"/>`,
    `      <stop offset="100%" stop-color="#050508"/>`,
    `    </radialGradient>`,
    `  </defs>`,
    `  <rect width="800" height="800" fill="url(#bg)"/>`,
    `  <rect x="28" y="28" width="744" height="744" rx="34" fill="none" stroke="url(#neon)" stroke-width="6" opacity="0.55"/>`,
    `  <text x="400" y="245" text-anchor="middle" font-family="Arial Black, DejaVu Sans, Liberation Sans, sans-serif" font-size="136" font-weight="900" fill="url(#neon)" letter-spacing="8">HARTA</text>`,
    `  <text x="400" y="425" text-anchor="middle" font-family="Arial Black, DejaVu Sans, Liberation Sans, sans-serif" font-size="136" font-weight="900" fill="url(#neon)" letter-spacing="8">TAHTA</text>`,
    `  <text x="400" y="610" text-anchor="middle" font-family="Arial Black, DejaVu Sans, Liberation Sans, sans-serif" font-size="${String(nameFontSize)}" font-weight="900" fill="url(#neon)" letter-spacing="4">${escapeXml(nameText)}</text>`,
    `  <text x="400" y="730" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="22" fill="#8888AA" letter-spacing="3">MINJIBOT STUDIO</text>`,
    `</svg>`,
  ].join("\n");

  return mediaQueueService.imageComputeQueue.run(async () =>
    sharp(Buffer.from(svg), { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
  );
}

export async function renderCarbonSvgBuffer(rawCode: string): Promise<Buffer> {
  const cleaned = stripInvalidXmlChars(rawCode).replace(/\r\n?/g, "\n").trim();
  if (!cleaned) {
    throw new AppUserError("Masukkan kode untuk dibuat kartu Carbon. Contoh: *.carbon console.log('Halo')*");
  }

  const maxCharsPerLine = 54;
  const wrappedLines: string[] = [];
  for (const line of cleaned.split("\n").slice(0, 28)) {
    const expanded = line.replace(/\t/g, "  ");
    if (expanded.length <= maxCharsPerLine) {
      wrappedLines.push(expanded);
    } else {
      for (let i = 0; i < expanded.length && wrappedLines.length < 30; i += maxCharsPerLine) {
        wrappedLines.push(expanded.slice(i, i + maxCharsPerLine));
      }
    }
    if (wrappedLines.length >= 30) break;
  }

  const lineHeight = 28;
  const padOuter = 36;
  const titleBarHeight = 46;
  const codePadY = 24;
  const cardHeight = Math.max(180, titleBarHeight + codePadY * 2 + wrappedLines.length * lineHeight);
  const totalHeight = Math.min(1100, cardHeight + padOuter * 2);

  const codeTspans = wrappedLines
    .map((line, idx) => {
      const y = padOuter + titleBarHeight + codePadY + 18 + idx * lineHeight;
      const lineNum = String(idx + 1).padStart(2, " ");
      return [
        `<text x="${String(padOuter + 24)}" y="${String(y)}" font-family="DejaVu Sans Mono, Liberation Mono, Consolas, monospace" font-size="18" fill="#585B70">${escapeXml(lineNum)}</text>`,
        `<text x="${String(padOuter + 66)}" y="${String(y)}" font-family="DejaVu Sans Mono, Liberation Mono, Consolas, monospace" font-size="18" fill="#CDD6F4" xml:space="preserve">${escapeXml(line || " ")}</text>`,
      ].join("\n");
    })
    .join("\n");

  const svg = [
    `<svg width="${String(CARBON_WIDTH)}" height="${String(totalHeight)}" viewBox="0 0 ${String(CARBON_WIDTH)} ${String(totalHeight)}" xmlns="http://www.w3.org/2000/svg">`,
    `  <defs>`,
    `    <linearGradient id="carbonBg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#6366F1"/>`,
    `      <stop offset="50%" stop-color="#8B5CF6"/>`,
    `      <stop offset="100%" stop-color="#EC4899"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    `  <rect width="${String(CARBON_WIDTH)}" height="${String(totalHeight)}" fill="url(#carbonBg)"/>`,
    `  <rect x="${String(padOuter)}" y="${String(padOuter)}" width="${String(CARBON_WIDTH - padOuter * 2)}" height="${String(totalHeight - padOuter * 2)}" rx="16" fill="#1E1E2E"/>`,
    `  <circle cx="${String(padOuter + 24)}" cy="${String(padOuter + 22)}" r="7" fill="#F38BA8"/>`,
    `  <circle cx="${String(padOuter + 48)}" cy="${String(padOuter + 22)}" r="7" fill="#F9E2AF"/>`,
    `  <circle cx="${String(padOuter + 72)}" cy="${String(padOuter + 22)}" r="7" fill="#A6E3A1"/>`,
    `  <text x="${String(CARBON_WIDTH / 2)}" y="${String(padOuter + 27)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" fill="#7F849C">minjibot-carbon.ts</text>`,
    `  <line x1="${String(padOuter)}" y1="${String(padOuter + titleBarHeight)}" x2="${String(CARBON_WIDTH - padOuter)}" y2="${String(padOuter + titleBarHeight)}" stroke="#313244" stroke-width="1"/>`,
    codeTspans,
    `</svg>`,
  ].join("\n");

  return mediaQueueService.imageComputeQueue.run(async () =>
    sharp(Buffer.from(svg), { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
  );
}
