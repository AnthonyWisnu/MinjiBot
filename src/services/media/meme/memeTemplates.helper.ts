import sharp from "sharp";

import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { clampText, escapeXml, stripInvalidXmlChars } from "../../../utils/xml";

export type MemeTemplateKind = "wanted" | "jail" | "rip" | "triggered" | "trash" | "clown";

const MEME_SIZE = 600;

export async function makeCircularPng(inputBuffer: Buffer, diameter: number): Promise<Buffer> {
  const maskSvg = Buffer.from(
    `<svg width="${String(diameter)}" height="${String(diameter)}" xmlns="http://www.w3.org/2000/svg"><circle cx="${String(diameter / 2)}" cy="${String(diameter / 2)}" r="${String(diameter / 2)}" fill="#ffffff"/></svg>`,
  );

  return sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
    .rotate()
    .resize(diameter, diameter, { fit: "cover" })
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: "dest-in" }])
    .png()
    .toBuffer();
}

export async function renderMemeTemplateImage(
  inputBuffer: Buffer,
  template: MemeTemplateKind,
  labelText?: string,
): Promise<Buffer> {
  const safeLabel = escapeXml(clampText(stripInvalidXmlChars(labelText ?? "MEMBER GRUP"), 22, ""));

  return mediaQueueService.imageComputeQueue.run(async () => {
    if (template === "wanted") {
      const photo = await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate()
        .resize(440, 380, { fit: "cover" })
        .modulate({ saturation: 0.55, brightness: 0.96 })
        .tint({ r: 220, g: 196, b: 158 })
        .png()
        .toBuffer();

      const bountyMillion = 50 + (inputBuffer.byteLength % 900);
      const bgSvg = Buffer.from([
        `<svg width="600" height="720" xmlns="http://www.w3.org/2000/svg">`,
        `  <rect width="600" height="720" fill="#E6D2A8"/>`,
        `  <rect x="20" y="20" width="560" height="680" fill="none" stroke="#4A3219" stroke-width="8"/>`,
        `  <rect x="34" y="34" width="532" height="652" fill="none" stroke="#4A3219" stroke-width="2"/>`,
        `  <text x="300" y="108" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-size="78" font-weight="bold" fill="#3B2312" letter-spacing="8">WANTED</text>`,
        `  <text x="300" y="142" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="22" font-weight="bold" fill="#5A391E" letter-spacing="5">DEAD OR ALIVE</text>`,
        `  <rect x="76" y="160" width="448" height="388" fill="#3B2312"/>`,
        `  <text x="300" y="600" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-size="36" font-weight="bold" fill="#3B2312">${safeLabel}</text>`,
        `  <text x="300" y="656" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="38" font-weight="900" fill="#7F1D1D">Rp ${String(bountyMillion)}.000.000</text>`,
        `</svg>`,
      ].join("\n"));

      return sharp(bgSvg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: photo, top: 164, left: 80 }])
        .png()
        .toBuffer();
    }

    if (template === "jail") {
      const base = await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate()
        .resize(MEME_SIZE, MEME_SIZE, { fit: "cover" })
        .grayscale()
        .modulate({ brightness: 0.85 })
        .png()
        .toBuffer();

      const bars = [70, 162, 254, 346, 438, 530]
        .map(
          (x) =>
            `<rect x="${String(x - 10)}" y="0" width="20" height="600" fill="#262B33"/><rect x="${String(x - 4)}" y="0" width="4" height="600" fill="#64748B" opacity="0.7"/>`,
        )
        .join("");

      const overlaySvg = Buffer.from([
        `<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg">`,
        `  ${bars}`,
        `  <rect x="0" y="485" width="600" height="80" fill="#0F172A" opacity="0.88"/>`,
        `  <text x="300" y="538" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="40" font-weight="900" fill="#EF4444" letter-spacing="4">TERTANGKAP!</text>`,
        `</svg>`,
      ].join("\n"));

      return sharp(base, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: overlaySvg }])
        .png()
        .toBuffer();
    }

    if (template === "rip") {
      const avatar = await makeCircularPng(
        await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
          .grayscale()
          .png()
          .toBuffer(),
        200,
      );

      const stoneSvg = Buffer.from([
        `<svg width="600" height="700" xmlns="http://www.w3.org/2000/svg">`,
        `  <defs><linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#1E293B"/><stop offset="100%" stop-color="#0F172A"/></linearGradient></defs>`,
        `  <rect width="600" height="700" fill="url(#sky)"/>`,
        `  <path d="M100,660 L100,220 A200,190 0 0,1 500,220 L500,660 Z" fill="#94A3B8" stroke="#475569" stroke-width="10"/>`,
        `  <text x="300" y="165" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-size="78" font-weight="bold" fill="#1E293B" letter-spacing="10">R.I.P</text>`,
        `  <text x="300" y="465" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="34" font-weight="bold" fill="#1E293B">${safeLabel}</text>`,
        `  <text x="300" y="518" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="22" fill="#334155">Gugur di Medan Grup</text>`,
        `  <rect x="0" y="640" width="600" height="60" fill="#14532D"/>`,
        `</svg>`,
      ].join("\n"));

      return sharp(stoneSvg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: avatar, top: 205, left: 200 }])
        .png()
        .toBuffer();
    }

    if (template === "triggered") {
      const base = await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate()
        .resize(620, 620, { fit: "cover" })
        .extract({ left: 10, top: 10, width: MEME_SIZE, height: MEME_SIZE })
        .tint({ r: 255, g: 120, b: 120 })
        .png()
        .toBuffer();

      const overlaySvg = Buffer.from([
        `<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg">`,
        `  <rect x="0" y="475" width="600" height="100" fill="#DC2626"/>`,
        `  <text x="300" y="544" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="60" font-weight="900" fill="#FFFFFF" letter-spacing="6">TRIGGERED</text>`,
        `</svg>`,
      ].join("\n"));

      return sharp(base, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: overlaySvg }])
        .png()
        .toBuffer();
    }

    if (template === "trash") {
      const avatar = await makeCircularPng(inputBuffer, 220);
      const svg = Buffer.from([
        `<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg">`,
        `  <rect width="600" height="600" fill="#1E293B"/>`,
        `  <rect x="130" y="130" width="340" height="390" rx="22" fill="#334155" stroke="#94A3B8" stroke-width="8"/>`,
        `  <rect x="100" y="95" width="400" height="42" rx="12" fill="#64748B"/>`,
        `  <rect x="240" y="65" width="120" height="30" rx="10" fill="#475569"/>`,
        `  <text x="300" y="485" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="38" font-weight="900" fill="#F8FAFC">TRASH TIER</text>`,
        `  <text x="300" y="565" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="24" fill="#CBD5E1">${safeLabel}</text>`,
        `</svg>`,
      ].join("\n"));

      return sharp(svg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: avatar, top: 185, left: 190 }])
        .png()
        .toBuffer();
    }

    const base = await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .rotate()
      .resize(MEME_SIZE, MEME_SIZE, { fit: "cover" })
      .png()
      .toBuffer();

    const clownSvg = Buffer.from([
      `<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg">`,
      `  <rect x="12" y="12" width="576" height="576" rx="28" fill="none" stroke="#F59E0B" stroke-width="20"/>`,
      `  <circle cx="300" cy="300" r="42" fill="#EF4444" opacity="0.92"/>`,
      `  <circle cx="286" cy="286" r="10" fill="#FCA5A5" opacity="0.8"/>`,
      `  <rect x="0" y="480" width="600" height="90" fill="#7C3AED" opacity="0.92"/>`,
      `  <text x="300" y="538" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="44" font-weight="900" fill="#FEF08A" letter-spacing="4">BADUT GRUP</text>`,
      `</svg>`,
    ].join("\n"));

    return sharp(base, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .composite([{ input: clownSvg }])
      .png()
      .toBuffer();
  });
}
