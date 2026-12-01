import { AppUserError } from "../../../errors/appUserError";

export interface MediaResolutionInfo {
  mediaType: "image" | "sticker" | "video";
  width: number | null;
  height: number | null;
  format: string;
  sizeBytes: number;
  durationSec: number | null;
  isAnimated: boolean;
}

export interface StyledFontVariant {
  label: string;
  text: string;
}

export function emojiToKitchenCode(rawEmoji: string, keepVariationSelector = false): string {
  const parts: string[] = [];
  for (const ch of rawEmoji.trim()) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (!keepVariationSelector && cp === 0xfe0f) continue;
    parts.push(`u${cp.toString(16).toLowerCase()}`);
  }
  return parts.join("-");
}

export function parseEmojiMixPair(rawInput: string): [string, string] | null {
  const cleaned = rawInput.trim();
  if (!cleaned) return null;

  if (cleaned.includes("+")) {
    const [left, right] = cleaned.split("+").map((s) => s.trim());
    return left && right ? [left, right] : null;
  }

  const spaceParts = cleaned.split(/\s+/).filter(Boolean);
  if (spaceParts.length >= 2 && spaceParts[0] && spaceParts[1]) {
    return [spaceParts[0], spaceParts[1]];
  }

  const segmenter = new Intl.Segmenter("id", { granularity: "grapheme" });
  const graphemes = Array.from(segmenter.segment(cleaned), (seg) => seg.segment).filter((g) => g.trim().length > 0);
  return graphemes.length === 2 && graphemes[0] && graphemes[1] ? [graphemes[0], graphemes[1]] : null;
}

const SMALL_CAPS_MAP: Record<string, string> = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ",
  j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ",
  s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ",
};

const UPSIDE_DOWN_MAP: Record<string, string> = {
  a: "ɐ", b: "q", c: "ɔ", d: "p", e: "ǝ", f: "ɟ", g: "ƃ", h: "ɥ", i: "ᴉ",
  j: "ɾ", k: "ʞ", l: "l", m: "ɯ", n: "u", o: "o", p: "d", q: "b", r: "ɹ",
  s: "s", t: "ʇ", u: "n", v: "ʌ", w: "ʍ", x: "x", y: "ʎ", z: "z",
  A: "∀", B: "𐐒", C: "Ɔ", D: "ᗡ", E: "Ǝ", F: "Ⅎ", G: "פ", H: "H", I: "I",
  J: "ſ", K: "ʞ", L: "˥", M: "W", N: "N", O: "O", P: "Ԁ", Q: "Q", R: "ɹ",
  S: "S", T: "┴", U: "∩", V: "Λ", W: "M", X: "X", Y: "⅄", Z: "Z",
  "1": "Ɩ", "2": "ᄅ", "3": "Ɛ", "4": "ㄣ", "5": "ϛ", "6": "9", "7": "ㄥ",
  "8": "8", "9": "6", "0": "0", "!": "¡", "?": "¿",
};

function mapRange(
  text: string,
  upperStart: number,
  lowerStart: number,
  digitStart?: number,
  exceptions?: Record<string, string>,
): string {
  let out = "";
  for (const ch of text) {
    if (exceptions && ch in exceptions) {
      out += exceptions[ch] ?? ch;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) out += String.fromCodePoint(upperStart + (code - 65));
    else if (code >= 97 && code <= 122) out += String.fromCodePoint(lowerStart + (code - 97));
    else if (digitStart !== undefined && code >= 48 && code <= 57) out += String.fromCodePoint(digitStart + (code - 48));
    else out += ch;
  }
  return out;
}

export function generateStyledFonts(rawText: string): StyledFontVariant[] {
  const input = rawText.trim();
  if (!input) throw new AppUserError("Masukkan teks yang ingin diubah gayanya. Contoh: *.style MinjiBot*");
  if (input.length > 150) throw new AppUserError("Teks terlalu panjang (maksimal 150 karakter).");

  const toSmallCaps = (s: string): string => Array.from(s, (ch) => SMALL_CAPS_MAP[ch.toLowerCase()] ?? ch).join("");
  const toFullwidth = (s: string): string =>
    Array.from(s, (ch) => {
      const code = ch.charCodeAt(0);
      if (code === 32) return "\u3000";
      return code >= 33 && code <= 126 ? String.fromCodePoint(code + 0xfee0) : ch;
    }).join("");
  const toUpsideDown = (s: string): string => Array.from(s, (ch) => UPSIDE_DOWN_MAP[ch] ?? ch).reverse().join("");
  const toSquared = (s: string): string =>
    Array.from(s.toUpperCase(), (ch) => {
      const code = ch.charCodeAt(0);
      return code >= 65 && code <= 90 ? String.fromCodePoint(0x1f130 + (code - 65)) : ch;
    }).join("");

  return [
    { label: "Bold Serif", text: mapRange(input, 0x1d400, 0x1d41a, 0x1d7ce) },
    { label: "Bold Sans", text: mapRange(input, 0x1d5d4, 0x1d5ee, 0x1d7ec) },
    { label: "Italic", text: mapRange(input, 0x1d434, 0x1d44e, undefined, { h: "ℎ" }) },
    { label: "Bold Italic", text: mapRange(input, 0x1d468, 0x1d482) },
    { label: "Script", text: mapRange(input, 0x1d4d0, 0x1d4ea) },
    { label: "Fraktur", text: mapRange(input, 0x1d56c, 0x1d586) },
    {
      label: "Double Struck",
      text: mapRange(input, 0x1d538, 0x1d552, 0x1d7d8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }),
    },
    { label: "Monospace", text: mapRange(input, 0x1d670, 0x1d68a, 0x1d7f6) },
    { label: "Circled", text: mapRange(input, 0x24b6, 0x24d0) },
    { label: "Squared", text: toSquared(input) },
    { label: "Small Caps", text: toSmallCaps(input) },
    { label: "Fullwidth", text: toFullwidth(input) },
    { label: "Terbalik", text: toUpsideDown(input) },
  ];
}
