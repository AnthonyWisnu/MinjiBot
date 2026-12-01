import sharp from "sharp";

import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { clampText, escapeXml, stripInvalidXmlChars } from "../../../utils/xml";
import { makeCircularPng } from "./memeTemplates.helper";

export async function renderPolaroidCard(inputBuffer: Buffer, rawCaption: string): Promise<Buffer> {
  const caption = escapeXml(
    clampText(stripInvalidXmlChars(rawCaption.trim() || "Kenangan Grup"), 30, "..."),
  );
  return mediaQueueService.imageComputeQueue.run(async () => {
    const photo = await sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .rotate()
      .resize(520, 520, { fit: "cover" })
      .png()
      .toBuffer();

    const frameSvg = Buffer.from([
      `<svg width="600" height="720" xmlns="http://www.w3.org/2000/svg">`,
      `  <rect width="600" height="720" fill="#1E293B"/>`,
      `  <rect x="20" y="20" width="560" height="680" rx="8" fill="#F8FAFC"/>`,
      `  <text x="300" y="635" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-style="italic" font-size="32" fill="#1E293B">${caption}</text>`,
      `  <text x="300" y="676" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="16" fill="#94A3B8">MINJIBOT POLAROID</text>`,
      `</svg>`,
    ].join("\n"));

    return sharp(frameSvg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .composite([{ input: photo, top: 44, left: 40 }])
      .png()
      .toBuffer();
  });
}

export async function renderShipCompatCard(input: {
  avatarA: Buffer;
  avatarB: Buffer;
  nameA: string;
  nameB: string;
  percentage: number;
  verdict: string;
}): Promise<Buffer> {
  const safeA = escapeXml(clampText(stripInvalidXmlChars(input.nameA), 18, ""));
  const safeB = escapeXml(clampText(stripInvalidXmlChars(input.nameB), 18, ""));
  const safeVerdict = escapeXml(clampText(stripInvalidXmlChars(input.verdict), 52, "..."));
  const barW = Math.round((Math.max(0, Math.min(100, input.percentage)) / 100) * 520);

  return mediaQueueService.imageComputeQueue.run(async () => {
    const [circA, circB] = await Promise.all([
      makeCircularPng(input.avatarA, 170),
      makeCircularPng(input.avatarB, 170),
    ]);

    const svg = Buffer.from([
      `<svg width="800" height="420" xmlns="http://www.w3.org/2000/svg">`,
      `  <defs><linearGradient id="shipBg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#3B0764"/><stop offset="50%" stop-color="#831843"/><stop offset="100%" stop-color="#1E1B4B"/></linearGradient></defs>`,
      `  <rect width="800" height="420" rx="26" fill="url(#shipBg)"/>`,
      `  <text x="400" y="54" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="28" fill="#FBCFE8" letter-spacing="4">SHIP COMPATIBILITY</text>`,
      `  <circle cx="195" cy="175" r="92" fill="none" stroke="#F472B6" stroke-width="6"/>`,
      `  <circle cx="605" cy="175" r="92" fill="none" stroke="#F472B6" stroke-width="6"/>`,
      `  <text x="400" y="192" text-anchor="middle" font-family="Arial Black, DejaVu Sans, sans-serif" font-size="56" fill="#FDF2F8">${String(input.percentage)}%</text>`,
      `  <text x="195" y="295" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="20" font-weight="bold" fill="#FFFFFF">${safeA}</text>`,
      `  <text x="605" y="295" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="20" font-weight="bold" fill="#FFFFFF">${safeB}</text>`,
      `  <rect x="140" y="320" width="520" height="22" rx="11" fill="#4C1D95"/>`,
      `  <rect x="140" y="320" width="${String(barW)}" height="22" rx="11" fill="#F472B6"/>`,
      `  <text x="400" y="380" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="19" fill="#FCE7F3">${safeVerdict}</text>`,
      `</svg>`,
    ].join("\n"));

    return sharp(svg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .composite([
        { input: circA, top: 90, left: 110 },
        { input: circB, top: 90, left: 520 },
      ])
      .png()
      .toBuffer();
  });
}

export async function renderMarriageBookCard(input: {
  avatarA: Buffer;
  avatarB: Buffer;
  nameA: string;
  nameB: string;
  dowryLabel: string;
  dateLabel: string;
}): Promise<Buffer> {
  const safeA = escapeXml(clampText(stripInvalidXmlChars(input.nameA), 20, ""));
  const safeB = escapeXml(clampText(stripInvalidXmlChars(input.nameB), 20, ""));
  const safeDowry = escapeXml(clampText(input.dowryLabel, 32, ""));
  const safeDate = escapeXml(clampText(input.dateLabel, 32, ""));

  return mediaQueueService.imageComputeQueue.run(async () => {
    const [circA, circB] = await Promise.all([
      makeCircularPng(input.avatarA, 150),
      makeCircularPng(input.avatarB, 150),
    ]);

    const svg = Buffer.from([
      `<svg width="800" height="480" xmlns="http://www.w3.org/2000/svg">`,
      `  <rect width="800" height="480" rx="22" fill="#064E3B"/>`,
      `  <rect x="20" y="20" width="760" height="440" rx="16" fill="none" stroke="#F59E0B" stroke-width="5"/>`,
      `  <rect x="32" y="32" width="736" height="416" rx="12" fill="none" stroke="#FDE68A" stroke-width="2" opacity="0.6"/>`,
      `  <text x="400" y="80" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-size="34" font-weight="bold" fill="#FDE68A" letter-spacing="4">BUKU NIKAH GRUP</text>`,
      `  <text x="400" y="108" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="16" fill="#A7F3D0">KANTOR URUSAN ASMARA MINJIBOT</text>`,
      `  <circle cx="220" cy="210" r="80" fill="none" stroke="#F59E0B" stroke-width="5"/>`,
      `  <circle cx="580" cy="210" r="80" fill="none" stroke="#F59E0B" stroke-width="5"/>`,
      `  <text x="400" y="224" text-anchor="middle" font-family="Georgia, DejaVu Serif, serif" font-size="48" fill="#FDE68A">&amp;</text>`,
      `  <text x="220" y="322" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="20" font-weight="bold" fill="#FFFFFF">${safeA}</text>`,
      `  <text x="580" y="322" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="20" font-weight="bold" fill="#FFFFFF">${safeB}</text>`,
      `  <text x="400" y="376" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="20" fill="#FDE68A">Mahar: ${safeDowry}</text>`,
      `  <text x="400" y="414" text-anchor="middle" font-family="Arial, DejaVu Sans, sans-serif" font-size="17" fill="#D1FAE5">Sah Tanggal: ${safeDate}</text>`,
      `</svg>`,
    ].join("\n"));

    return sharp(svg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .composite([
        { input: circA, top: 135, left: 145 },
        { input: circB, top: 135, left: 505 },
      ])
      .png()
      .toBuffer();
  });
}
