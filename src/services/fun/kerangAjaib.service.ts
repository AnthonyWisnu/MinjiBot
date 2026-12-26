import { uiBoldField, uiField, uiHeader } from "../../utils/mobileUi";
import { toWibDateKey } from "../../utils/wibDate";
import {
  APAKAH_ANSWERS,
  CHECK_METADATA,
  type FunCheckMeta,
  type FunCheckType,
  KAPAN_ANSWERS,
  KHODAM_LIST,
  type KhodamEntry,
} from "./kerangAjaib.catalog";
import {
  ALAY_MAP,
  ARTI_NAMA_ELEMENTS,
  ARTI_NAMA_TRAITS,
  DARE_LIST,
  NINJA_MAP,
  TRUTH_LIST,
} from "./kerangTextBanks.catalog";

export type { FunCheckType, FunCheckMeta, KhodamEntry };

function fnv1aHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export class KerangAjaibService {
  answerApakah(question: string): string {
    const idx = Math.floor(Math.random() * APAKAH_ANSWERS.length);
    const answer = APAKAH_ANSWERS[idx] ?? APAKAH_ANSWERS[0];
    return [
      uiHeader("KERANG AJAIB"),
      uiField("Pertanyaan", question),
      uiBoldField("Jawaban", answer),
    ].join("\n");
  }

  answerKapan(question: string): string {
    const idx = Math.floor(Math.random() * KAPAN_ANSWERS.length);
    const answer = KAPAN_ANSWERS[idx] ?? KAPAN_ANSWERS[0];
    return [
      uiHeader("RAMALAN WAKTU"),
      uiField("Pertanyaan", question),
      uiBoldField("Prediksi", answer),
    ].join("\n");
  }

  rateThing(subject: string, now: Date = new Date()): { score: number; text: string } {
    const dayKey = toWibDateKey(now);
    const score = fnv1aHash(`rate:${dayKey}:${subject.toLowerCase()}`) % 101;
    const verdict =
      score >= 90
        ? "Sempurna banget, 10/10 tanpa debat!"
        : score >= 70
          ? "Keren pol, sangat layak dapat jempol!"
          : score >= 45
            ? "Lumayan oke, masih bisa ditingkatkan."
            : "Waduh agak tipis skornya, coba lagi besok ya!";
    return {
      score,
      text: [
        uiHeader("RATING METER"),
        uiField("Objek", subject),
        uiBoldField("Nilai", `${String(score)}%`),
        uiField("Kesan", verdict),
      ].join("\n"),
    };
  }

  runPercentageCheck(
    type: FunCheckType,
    targetKey: string,
    targetLabel: string,
    now: Date = new Date(),
  ): { percentage: number; text: string } {
    const meta = CHECK_METADATA[type];
    const dayKey = toWibDateKey(now);
    const percentage = fnv1aHash(`cek:${type}:${dayKey}:${targetKey}`) % 101;
    const barFilled = Math.round(percentage / 10);
    const bar = `${"█".repeat(barFilled)}${"░".repeat(10 - barFilled)}`;

    const comment =
      percentage >= 90
        ? meta.maxComment
        : percentage >= 65
          ? meta.highComment
          : percentage >= 35
            ? meta.midComment
            : meta.lowComment;

    return {
      percentage,
      text: [
        uiHeader(meta.title),
        uiField("Anggota", targetLabel),
        uiField("Skor", `*${String(percentage)}%* [${bar}]`),
        uiField("Hasil", comment),
      ].join("\n"),
    };
  }

  checkKhodam(
    targetKey: string,
    targetLabel: string,
    now: Date = new Date(),
  ): { khodam: KhodamEntry; text: string } {
    const dayKey = toWibDateKey(now);
    const idx = fnv1aHash(`khodam:${dayKey}:${targetKey}`) % KHODAM_LIST.length;
    const khodam = KHODAM_LIST[idx] ?? KHODAM_LIST[0];
    if (!khodam) {
      throw new Error("Daftar khodam kosong.");
    }

    return {
      khodam,
      text: [
        uiHeader("CEK KHODAM HARIAN"),
        uiField("Nama", targetLabel),
        uiBoldField("Khodam", khodam.name),
        uiField("Tier", `[ ${khodam.power} ]`),
        uiField("Sifat", khodam.desc),
      ].join("\n"),
    };
  }

  getRandomTruth(): string {
    const idx = Math.floor(Math.random() * TRUTH_LIST.length);
    const prompt = TRUTH_LIST[idx] ?? TRUTH_LIST[0];
    return [uiHeader("TRUTH"), "Jawab dengan jujur:", `"${prompt ?? ""}"`].join("\n");
  }

  getRandomDare(): string {
    const idx = Math.floor(Math.random() * DARE_LIST.length);
    const prompt = DARE_LIST[idx] ?? DARE_LIST[0];
    return [uiHeader("DARE"), "Tantangan untukmu:", `"${prompt ?? ""}"`].join("\n");
  }

  toAlay(input: string): string {
    return input
      .split("")
      .map((ch, idx) => {
        const lower = ch.toLowerCase();
        if (idx % 2 === 1 && ALAY_MAP[lower]) {
          return ALAY_MAP[lower];
        }
        return idx % 2 === 0 ? lower.toUpperCase() : lower;
      })
      .join("");
  }

  replaceVowels(input: string, vowel: "a" | "i" | "u" | "e" | "o"): string {
    return input.replace(/[aiueo]/g, vowel).replace(/[AIUEO]/g, vowel.toUpperCase());
  }

  toNinjaName(input: string): string {
    const mapped = input
      .toLowerCase()
      .split("")
      .map((ch) => NINJA_MAP[ch] ?? ch)
      .join("");
    return mapped.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  buildReadMore(top: string, bottom: string): string {
    const moreChar = "\u200E".repeat(4001);
    return `${top}${moreChar}${bottom}`;
  }

  analyzeName(name: string): string {
    const clean = name.trim();
    const hash = fnv1aHash(`artinama:${clean.toLowerCase()}`);
    const trait1 = ARTI_NAMA_TRAITS[hash % ARTI_NAMA_TRAITS.length] ?? ARTI_NAMA_TRAITS[0];
    const trait2 =
      ARTI_NAMA_TRAITS[(hash >>> 5) % ARTI_NAMA_TRAITS.length] ?? ARTI_NAMA_TRAITS[1];
    const element =
      ARTI_NAMA_ELEMENTS[(hash >>> 10) % ARTI_NAMA_ELEMENTS.length] ?? ARTI_NAMA_ELEMENTS[0];
    const luckNum = (hash % 99) + 1;

    return [
      uiHeader("ARTI NAMA"),
      uiBoldField("Nama", clean),
      uiField("Elemen", element),
      uiBoldField("Angka Hoki", String(luckNum)),
      uiField("Karakter", `Pemilik nama ini dikenal ${trait1}. Selain itu juga ${trait2}.`),
    ].join("\n");
  }
}

export const kerangAjaibService = new KerangAjaibService();
