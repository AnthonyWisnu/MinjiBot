import fs from "node:fs";
import path from "node:path";

import { type Question } from "./bank/mathAndDeck.helper";

export { ShuffleDeckManager, generateMixedMtkQuestion, type Question } from "./bank/mathAndDeck.helper";

export type BankQuizType =
  | "kuis"
  | "family100"
  | "tebakkata"
  | "tebakemoji"
  | "katla"
  | "caklontong";

export interface Family100Slot {
  text: string;
  aliases: string[];
}

export interface Family100InputItem {
  prompt: string;
  answers: (string | { text: string; aliases?: string[] })[];
}

export interface CakLontongInputItem {
  prompt: string;
  answers: string[];
  reason: string;
}

export interface KatlaBankData {
  targets: string[];
  validWords: string[];
}

export interface QuizBankData {
  kuis: Question[];
  family100: Question[];
  tebakkata: Question[];
  tebakemoji: Question[];
  caklontong: Question[];
  katla: KatlaBankData;
}

export function normalizeGameAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function resolveDataFile(fileName: string): string | null {
  const possiblePaths = [
    path.resolve(process.cwd(), "src/data/games", fileName),
    path.resolve(process.cwd(), "dist/data/games", fileName),
    path.resolve(__dirname, "../../data/games", fileName),
    path.resolve(__dirname, "../../../src/data/games", fileName),
  ];
  return possiblePaths.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function readJsonArray<T>(fileName: string, fallback: T[]): T[] {
  const resolved = resolveDataFile(fileName);
  if (!resolved) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf-8")) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as T[];
  } catch {
    // Fallback ke bank default jika file corrupt
  }
  return fallback;
}

export function normalizeFamily100Question(input: Family100InputItem | Question): Question {
  if ("familySlots" in input && input.familySlots && input.familySlots.length > 0) {
    return {
      prompt: input.prompt,
      answers: input.familySlots.map((slot) => slot.text),
      familySlots: input.familySlots,
    };
  }

  const familySlots: Family100Slot[] = [];
  const primaryTexts: string[] = [];

  for (const entry of input.answers) {
    if (typeof entry === "string") {
      primaryTexts.push(entry);
      familySlots.push({ text: entry, aliases: [entry] });
    } else {
      const merged = [entry.text, ...(entry.aliases ?? [])];
      const uniqueAliases = [...new Set(merged.map((a) => a.trim()).filter(Boolean))];
      primaryTexts.push(entry.text);
      familySlots.push({
        text: entry.text,
        aliases: uniqueAliases.length > 0 ? uniqueAliases : [entry.text],
      });
    }
  }

  return { prompt: input.prompt, answers: primaryTexts, familySlots };
}

function loadKatlaBank(fallback: KatlaBankData): KatlaBankData {
  const resolved = resolveDataFile("katla.json");
  if (!resolved) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf-8")) as Partial<KatlaBankData>;
    if (Array.isArray(parsed.targets) && parsed.targets.length > 0) {
      const cleanTargets = parsed.targets
        .map((w) => w.trim().toLowerCase())
        .filter((w) => /^[a-z]{5,7}$/.test(w));
      const validSet = new Set<string>(cleanTargets);
      for (const word of parsed.validWords ?? []) {
        const clean = word.trim().toLowerCase();
        if (/^[a-z]{5,7}$/.test(clean)) validSet.add(clean);
      }
      if (cleanTargets.length > 0) return { targets: cleanTargets, validWords: [...validSet] };
    }
  } catch {
    // Fallback
  }
  return fallback;
}

const FALLBACK_BANK: QuizBankData = {
  kuis: [
    { prompt: "Ibu kota resmi negara Australia adalah kota apa?", answers: ["canberra"] },
    { prompt: "Planet terbesar di tata surya kita bernama apa?", answers: ["jupiter", "yupiter"] },
  ],
  family100: [
    normalizeFamily100Question({
      prompt: "Benda yang biasanya ada di dapur.",
      answers: ["kompor", "panci", "wajan", "pisau", "sendok", "piring"],
    }),
  ],
  tebakkata: [
    { prompt: "Punya banyak gigi tapi gak pernah menggigit makanan.", answers: ["sisir"] },
    { prompt: "Huruf acak minuman penyemangat pagi pahit hitam: P O I K.", answers: ["kopi"] },
  ],
  tebakemoji: [
    { prompt: "Tebak tempat dari emoji ini:\n🍿 🎬 🎫", answers: ["bioskop"] },
    { prompt: "Tebak benda langit dari emoji ini:\n🌧️ ☀️ 🌈", answers: ["pelangi"] },
  ],
  caklontong: [
    {
      prompt: "Kambing apa yang paling sering dimakan pas malam minggu?",
      answers: ["kambing guling", "sate kambing"],
      reason: "Kambing guling! Jangan makan bantal guling nanti keselek kapas.",
    },
  ],
  katla: {
    targets: [
      "makan", "minum", "rumah", "kunci", "pintu",
      "bantal", "kasur", "kantor", "sepatu", "santai", "jendela",
    ],
    validWords: ["makan", "minum", "rumah", "kunci", "pintu", "bantal", "kantor", "sepatu", "santai", "jendela", "audio"],
  },
};

export function loadDefaultQuizBank(): QuizBankData {
  const kuis = readJsonArray<Question>("kuis.json", FALLBACK_BANK.kuis);
  const rawFamily = readJsonArray<Family100InputItem>("family100.json", []);
  const family100 =
    rawFamily.length > 0
      ? rawFamily.map((item) => normalizeFamily100Question(item))
      : FALLBACK_BANK.family100;
  const tebakkata = readJsonArray<Question>("tebakkata.json", FALLBACK_BANK.tebakkata);
  const tebakemoji = readJsonArray<Question>("tebakemoji.json", FALLBACK_BANK.tebakemoji);
  const rawCak = readJsonArray<CakLontongInputItem>("caklontong.json", []);
  const caklontong: Question[] =
    rawCak.length > 0
      ? rawCak.map((item) => ({ prompt: item.prompt, answers: item.answers, reason: item.reason }))
      : FALLBACK_BANK.caklontong;

  return {
    kuis,
    family100,
    tebakkata,
    tebakemoji,
    caklontong,
    katla: loadKatlaBank(FALLBACK_BANK.katla),
  };
}
