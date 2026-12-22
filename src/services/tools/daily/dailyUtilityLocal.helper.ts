import { createHash, randomInt } from "node:crypto";
import sharp from "sharp";

import { AppUserError } from "../../../errors/appUserError";
import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { escapeXml } from "../../../utils/xml";
import {
  type AgeResult,
  type BmiResult,
  type ColorPreviewResult,
  DATA_TO_BYTE,
  LENGTH_TO_METER,
  MORSE_DECODE,
  MORSE_ENCODE,
  WEIGHT_TO_GRAM,
  WORLD_CLOCK_ZONES,
} from "./dailyUtility.types";

export function calculateAgeLogic(birthDate: Date, now: Date = new Date()): AgeResult {
  if (birthDate.getTime() > now.getTime()) {
    throw new AppUserError("Tanggal lahir tidak boleh di masa depan.");
  }
  let years = now.getUTCFullYear() - birthDate.getUTCFullYear();
  let months = now.getUTCMonth() - birthDate.getUTCMonth();
  let days = now.getUTCDate() - birthDate.getUTCDate();

  if (days < 0) {
    days += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const totalDaysLived = Math.floor((now.getTime() - birthDate.getTime()) / 86_400_000);
  const birthWeekday = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
  }).format(birthDate);

  let nextBday = new Date(
    Date.UTC(now.getUTCFullYear(), birthDate.getUTCMonth(), birthDate.getUTCDate(), 5, 0, 0),
  );
  if (nextBday.getTime() < now.getTime() - 43_200_000) {
    nextBday = new Date(
      Date.UTC(now.getUTCFullYear() + 1, birthDate.getUTCMonth(), birthDate.getUTCDate(), 5, 0, 0),
    );
  }
  const daysUntilNextBirthday = Math.max(
    0,
    Math.ceil((nextBday.getTime() - now.getTime()) / 86_400_000),
  );
  return { years, months, days, totalDaysLived, birthWeekday, daysUntilNextBirthday };
}

export function calculateBmiLogic(weightKg: number, heightCm: number): BmiResult {
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg < 10 ||
    weightKg > 500 ||
    heightCm < 50 ||
    heightCm > 280
  ) {
    throw new AppUserError("Masukkan berat (10-500 kg) dan tinggi (50-280 cm) yang masuk akal.");
  }
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  const category =
    bmi < 18.5
      ? "Kurus (Underweight)"
      : bmi < 25
        ? "Normal (Ideal)"
        : bmi < 30
          ? "Kelebihan Berat (Overweight)"
          : "Obesitas";
  return {
    bmi: Math.round(bmi * 10) / 10,
    category,
    idealMinKg: Math.round(18.5 * heightM * heightM * 10) / 10,
    idealMaxKg: Math.round(24.9 * heightM * heightM * 10) / 10,
  };
}

export function getWorldClocksList(
  query?: string,
  now: Date = new Date(),
): { label: string; timeText: string }[] {
  const q = (query ?? "").trim().toLowerCase();
  const selected = q
    ? WORLD_CLOCK_ZONES.filter(
        (z) =>
          z.key.includes(q) || z.label.toLowerCase().includes(q) || z.tz.toLowerCase().includes(q),
      )
    : WORLD_CLOCK_ZONES;

  if (selected.length === 0) {
    throw new AppUserError(
      `Kota "${query ?? ""}" tidak tersedia.\nPilihan: ${WORLD_CLOCK_ZONES.map((z) => z.key).join(", ")}`,
    );
  }
  return selected.map((z) => ({
    label: z.label,
    timeText: new Intl.DateTimeFormat("id-ID", {
      timeZone: z.tz,
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(now),
  }));
}

export function convertUnitLogic(
  value: number,
  rawFrom: string,
  rawTo: string,
): { result: number; group: string } {
  if (!Number.isFinite(value)) throw new AppUserError("Nilai konversi harus berupa angka.");
  const from = rawFrom.trim().toLowerCase();
  const to = rawTo.trim().toLowerCase();

  const tempUnits = new Set(["c", "f", "k"]);
  if (tempUnits.has(from) && tempUnits.has(to)) {
    let celsius = value;
    if (from === "f") celsius = ((value - 32) * 5) / 9;
    if (from === "k") celsius = value - 273.15;
    let out = celsius;
    if (to === "f") out = (celsius * 9) / 5 + 32;
    if (to === "k") out = celsius + 273.15;
    return { result: out, group: "Suhu" };
  }
  if (Object.hasOwn(LENGTH_TO_METER, from) && Object.hasOwn(LENGTH_TO_METER, to)) {
    return {
      result: (value * (LENGTH_TO_METER[from] ?? 1)) / (LENGTH_TO_METER[to] ?? 1),
      group: "Panjang",
    };
  }
  if (Object.hasOwn(WEIGHT_TO_GRAM, from) && Object.hasOwn(WEIGHT_TO_GRAM, to)) {
    return {
      result: (value * (WEIGHT_TO_GRAM[from] ?? 1)) / (WEIGHT_TO_GRAM[to] ?? 1),
      group: "Berat",
    };
  }
  if (Object.hasOwn(DATA_TO_BYTE, from) && Object.hasOwn(DATA_TO_BYTE, to)) {
    return {
      result: (value * (DATA_TO_BYTE[from] ?? 1)) / (DATA_TO_BYTE[to] ?? 1),
      group: "Data Digital",
    };
  }

  throw new AppUserError(
    "Satuan tidak cocok atau tidak didukung.\nSuhu: c, f, k\nPanjang: mm, cm, m, km, inch, ft, mile\nBerat: mg, g, kg, ton, oz, lb\nData: b, kb, mb, gb, tb",
  );
}

export function encodeMorseText(text: string): string {
  return text
    .toUpperCase()
    .split(/\s+/)
    .map((word) =>
      word
        .split("")
        .map((ch) => (Object.hasOwn(MORSE_ENCODE, ch) ? (MORSE_ENCODE[ch] ?? "") : ""))
        .filter((c) => c.length > 0)
        .join(" "),
    )
    .filter((w) => w.length > 0)
    .join(" / ");
}

export function decodeMorseText(morse: string): string {
  return morse
    .trim()
    .split(/\s*\/\s*/)
    .map((word) =>
      word
        .trim()
        .split(/\s+/)
        .map((code) => (Object.hasOwn(MORSE_DECODE, code) ? (MORSE_DECODE[code] ?? "?") : "?"))
        .join(""),
    )
    .join(" ");
}

export function encodeBinaryText(text: string): string {
  return Array.from(Buffer.from(text, "utf8"))
    .map((b) => b.toString(2).padStart(8, "0"))
    .join(" ");
}

export function decodeBinaryText(binary: string): string {
  const tokens = binary.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.some((t) => !/^[01]{8}$/.test(t))) {
    throw new AppUserError("Format biner harus deretan 8-bit (0 dan 1) dipisahkan spasi.");
  }
  return Buffer.from(tokens.map((t) => Number.parseInt(t, 2))).toString("utf8");
}

export function hashTextValue(rawAlgo: string, text: string): { algo: string; digest: string } {
  const algo = rawAlgo.trim().toLowerCase();
  if (!new Set(["md5", "sha1", "sha256", "sha512"]).has(algo)) {
    throw new AppUserError("Algoritma hash didukung: md5, sha1, sha256, sha512.");
  }
  return { algo: algo.toUpperCase(), digest: createHash(algo).update(text, "utf8").digest("hex") };
}

export function generatePasswordText(length = 16): string {
  const clamped = Math.max(8, Math.min(64, Math.floor(length)));
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*_-+=";
  let out = "";
  for (let i = 0; i < clamped; i += 1) out += charset[randomInt(0, charset.length)] ?? "A";
  return out;
}

export function shuffleArrayItems<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = copy[i];
    const swapVal = copy[j];
    if (tmp !== undefined && swapVal !== undefined) {
      copy[i] = swapVal;
      copy[j] = tmp;
    }
  }
  return copy;
}

export async function renderColorPreviewImage(rawHex: string): Promise<ColorPreviewResult> {
  const cleaned = rawHex.trim().replace(/^#/, "").toUpperCase();
  const fullHex = /^[0-9A-F]{3}$/.test(cleaned)
    ? cleaned
        .split("")
        .map((c) => `${c}${c}`)
        .join("")
    : cleaned;
  if (!/^[0-9A-F]{6}$/.test(fullHex)) {
    throw new AppUserError(
      "Masukkan kode warna HEX valid. Contoh: .color #38BDF8 atau .color FF5733",
    );
  }

  const r = Number.parseInt(fullHex.slice(0, 2), 16);
  const g = Number.parseInt(fullHex.slice(2, 4), 16);
  const b = Number.parseInt(fullHex.slice(4, 6), 16);
  const rN = r / 255;
  const gN = g / 255;
  const bN = b / 255;
  const max = Math.max(rN, gN, bN);
  const min = Math.min(rN, gN, bN);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h =
      max === rN
        ? ((gN - bN) / d + (gN < bN ? 6 : 0)) * 60
        : max === gN
          ? ((bN - rN) / d + 2) * 60
          : ((rN - gN) / d + 4) * 60;
  }

  const fg = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.58 ? "#0F172A" : "#F8FAFC";
  const hexLabel = `#${fullHex}`;
  const svg = Buffer.from(
    [
      `<svg width="480" height="320" xmlns="http://www.w3.org/2000/svg">`,
      `  <rect width="480" height="320" rx="24" fill="${hexLabel}"/>`,
      `  <rect x="20" y="20" width="440" height="280" rx="18" fill="none" stroke="${fg}" stroke-opacity="0.28" stroke-width="2"/>`,
      `  <text x="240" y="138" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="56" font-weight="bold" fill="${fg}">${escapeXml(hexLabel)}</text>`,
      `  <text x="240" y="188" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" fill="${fg}">${escapeXml(`RGB(${String(r)}, ${String(g)}, ${String(b)})`)}</text>`,
      `  <text x="240" y="224" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" fill="${fg}" opacity="0.9">${escapeXml(`HSL(${String(Math.round(h))}, ${String(Math.round(s * 100))}%, ${String(Math.round(l * 100))}%)`)}</text>`,
      `  <text x="240" y="276" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" fill="${fg}" opacity="0.7">MinjiBot Color Studio</text>`,
      `</svg>`,
    ].join("\n"),
  );

  const pngBuffer = await mediaQueueService.imageComputeQueue.run(async () =>
    sharp(svg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
  );
  return {
    hex: hexLabel,
    r,
    g,
    b,
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
    pngBuffer,
  };
}
