import sharp from "sharp";

import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import {
  clampText,
  escapeXml,
  splitGraphemes,
  splitLongToken,
  stripInvalidXmlChars,
} from "../../../utils/xml";

const STICKER_SIZE = 512;
const BRAT_MARGIN = 26;
const BRAT_SAFE_BOX_SIZE = STICKER_SIZE - BRAT_MARGIN * 2; // 460x460 px
const BRAT_MAX_INPUT_CHARS = 1200;
const BRAT_MAX_FONT_SIZE = 92;
const BRAT_MIN_FONT_SIZE = 12;
const BRAT_CHAR_WIDTH_FACTOR = 0.54;
const BRAT_LINE_HEIGHT_FACTOR = 1.14;
const EMOJI_GRAPHEME_REGEX = /\p{Extended_Pictographic}/u;

export interface BratLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
}

function visualUnitWidth(text: string): number {
  let width = 0;
  for (const grapheme of splitGraphemes(text)) {
    width += EMOJI_GRAPHEME_REGEX.test(grapheme) ? 1.7 : 1;
  }
  return width;
}

function normalizeBratText(rawText: string): string {
  const cleaned = stripInvalidXmlChars(rawText)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();

  return clampText(cleaned, BRAT_MAX_INPUT_CHARS, "");
}

function wrapAllLinesForWidth(text: string, maxUnitsPerLine: number): string[] {
  const safeMaxUnits = Math.max(4, maxUnitsPerLine);
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .flatMap((w) => {
        if (visualUnitWidth(w) <= safeMaxUnits) {
          return [w];
        }
        return splitLongToken(w, Math.max(4, Math.floor(safeMaxUnits / 1.1)));
      });

    if (words.length === 0) {
      continue;
    }

    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (visualUnitWidth(candidate) <= safeMaxUnits) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
        }
        current = word;
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [clampText(text, Math.max(4, Math.floor(safeMaxUnits)), "")];
}

export function computeBratLayout(rawText: string): BratLayout {
  const boundedText = normalizeBratText(rawText);

  for (let fontSize = BRAT_MAX_FONT_SIZE; fontSize >= BRAT_MIN_FONT_SIZE; fontSize -= 2) {
    const maxUnitsPerLine = Math.max(
      4,
      Math.floor(BRAT_SAFE_BOX_SIZE / (fontSize * BRAT_CHAR_WIDTH_FACTOR)),
    );
    const lineHeight = Math.round(fontSize * BRAT_LINE_HEIGHT_FACTOR);
    const lines = wrapAllLinesForWidth(boundedText, maxUnitsPerLine);
    const totalHeight = lines.length * lineHeight;

    if (totalHeight <= BRAT_SAFE_BOX_SIZE) {
      return {
        lines,
        fontSize,
        lineHeight,
      };
    }
  }

  const minFontSize = BRAT_MIN_FONT_SIZE;
  const maxUnitsAtMin = Math.max(
    4,
    Math.floor(BRAT_SAFE_BOX_SIZE / (minFontSize * BRAT_CHAR_WIDTH_FACTOR)),
  );
  const minLineHeight = Math.round(minFontSize * BRAT_LINE_HEIGHT_FACTOR);
  const maxLinesAtMin = Math.max(1, Math.floor(BRAT_SAFE_BOX_SIZE / minLineHeight));
  const allLines = wrapAllLinesForWidth(boundedText, maxUnitsAtMin).slice(0, maxLinesAtMin);

  return {
    lines: allLines,
    fontSize: minFontSize,
    lineHeight: minLineHeight,
  };
}

export function buildBratPangoMarkup(text: string): string {
  const bounded = normalizeBratText(text);
  return `<span foreground="#000000">${escapeXml(bounded)}</span>`;
}

export function createBratSvg(text: string): string {
  const { lines, fontSize, lineHeight } = computeBratLayout(text);
  const totalHeight = lines.length * lineHeight;
  const startY = (STICKER_SIZE - totalHeight) / 2 + fontSize * 0.82;

  const tspans = lines
    .map(
      (line, i) =>
        `<tspan x="256" y="${String(Math.round(startY + i * lineHeight))}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  return [
    `<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">`,
    `  <defs>`,
    `    <filter id="brat-blur" x="-10%" y="-10%" width="120%" height="120%">`,
    `      <feGaussianBlur in="SourceGraphic" stdDeviation="0.6"/>`,
    `    </filter>`,
    `  </defs>`,
    `  <rect width="512" height="512" fill="#FFFFFF"/>`,
    `  <text x="256" y="${String(Math.round(startY))}"`,
    `    font-family="Arial, Liberation Sans, DejaVu Sans, Helvetica, Noto Color Emoji, sans-serif"`,
    `    font-size="${String(fontSize)}"`,
    `    font-weight="bold"`,
    `    text-anchor="middle"`,
    `    fill="#000000"`,
    `    filter="url(#brat-blur)"`,
    `    letter-spacing="0">${tspans}</text>`,
    `</svg>`,
  ].join("\n");
}

async function renderBratPangoBuffer(text: string): Promise<Buffer> {
  const layout = computeBratLayout(text);
  const markup = buildBratPangoMarkup(text);
  const spacing = Math.max(2, Math.round(layout.fontSize * 0.14));

  let rendered = await sharp({
    text: {
      text: markup,
      width: BRAT_SAFE_BOX_SIZE,
      dpi: 72,
      rgba: true,
      align: "centre",
      font: `Sans Bold ${String(layout.fontSize)}`,
      spacing,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });

  if (rendered.info.height > BRAT_SAFE_BOX_SIZE || rendered.info.width > BRAT_SAFE_BOX_SIZE) {
    rendered = await sharp({
      text: {
        text: markup,
        width: BRAT_SAFE_BOX_SIZE,
        height: BRAT_SAFE_BOX_SIZE,
        rgba: true,
        align: "centre",
        font: "Sans Bold",
        spacing: 4,
      },
    })
      .png()
      .toBuffer({ resolveWithObject: true });
  }

  let textLayer = rendered.data;
  if (rendered.info.height > BRAT_SAFE_BOX_SIZE || rendered.info.width > BRAT_SAFE_BOX_SIZE) {
    textLayer = await sharp(textLayer, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .resize(BRAT_SAFE_BOX_SIZE, BRAT_SAFE_BOX_SIZE, {
        fit: "inside",
        background: { r: 255, g: 255, b: 255, alpha: 0 },
      })
      .png()
      .toBuffer();
  }

  return sharp({
    create: {
      width: STICKER_SIZE,
      height: STICKER_SIZE,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([{ input: textLayer, gravity: "center" }])
    .blur(0.6)
    .webp({
      quality: 88,
      effort: 4,
    })
    .toBuffer();
}

export async function renderBratStickerWebp(text: string): Promise<Buffer> {
  try {
    return await renderBratPangoBuffer(text);
  } catch {
    const svgString = createBratSvg(text);
    return sharp(Buffer.from(svgString), {
      limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
    })
      .resize(STICKER_SIZE, STICKER_SIZE, {
        fit: "contain",
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      })
      .webp({
        quality: 88,
        effort: 4,
      })
      .toBuffer();
  }
}
