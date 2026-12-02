import { resolveDefaultDeckPersistPath, ShuffleDeckManager } from "./bank/mathAndDeck.helper";
import {
  FLAG_QUESTIONS,
  KIMIA_ELEMENTS,
  PROVINSI_RI,
  type QuickQuizQuestion,
  SUSUNKATA_WORDS,
  WORLD_CAPITALS,
} from "./quickQuiz/quickQuizDataA";
import {
  ASAH_OTAK,
  BENAR_SALAH,
  SIAPAKAH_AKU,
  TEBAK_KALIMAT,
  TEBAK_LAGU,
  TEBAK_LIRIK,
  TEKA_TEKI,
} from "./quickQuiz/quickQuizDataB";

export type { QuickQuizQuestion } from "./quickQuiz/quickQuizDataA";

export type QuickQuizKind =
  | "susunkata"
  | "tebakbendera"
  | "siapakahaku"
  | "tebakkalimat"
  | "tebaklirik"
  | "tekateki"
  | "asahotak"
  | "tebakkimia"
  | "tebakibukota"
  | "tebakprovinsi"
  | "tebaklagu"
  | "benarsalah";

export const QUICK_QUIZ_LABELS: Record<QuickQuizKind, string> = {
  susunkata: "SUSUN KATA",
  tebakbendera: "TEBAK BENDERA",
  siapakahaku: "SIAPAKAH AKU",
  tebakkalimat: "TEBAK KALIMAT",
  tebaklirik: "TEBAK LIRIK",
  tekateki: "TEKA-TEKI",
  asahotak: "ASAH OTAK",
  tebakkimia: "TEBAK UNSUR KIMIA",
  tebakibukota: "TEBAK IBU KOTA",
  tebakprovinsi: "TEBAK PROVINSI RI",
  tebaklagu: "TEBAK JUDUL LAGU",
  benarsalah: "BENAR ATAU SALAH",
};

function scrambleWord(word: string): string {
  const letters = word.split("");
  for (let attempt = 0; attempt < 6; attempt += 1) {
    for (let i = letters.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = letters[i];
      const swp = letters[j];
      if (tmp !== undefined && swp !== undefined) {
        letters[i] = swp;
        letters[j] = tmp;
      }
    }
    const res = letters.join("");
    if (res !== word) return res.split("").join(" - ");
  }
  return letters.reverse().join(" - ");
}

const defaultQuickQuizDeckManager = new ShuffleDeckManager(
  resolveDefaultDeckPersistPath("quickquiz-decks.json"),
);

export function drawQuickQuizQuestion(
  kind: QuickQuizKind,
  groupJid = "global",
  deckManager: ShuffleDeckManager = defaultQuickQuizDeckManager,
): QuickQuizQuestion {
  const deckKey = `${groupJid}:qq:${kind}`;
  const pick = <T>(arr: readonly T[]): T => deckManager.draw(deckKey, arr);

  if (kind === "susunkata") {
    const item = pick(SUSUNKATA_WORDS);
    return {
      prompt: `Susun huruf acak berikut menjadi kata yang benar:\n*${scrambleWord(item.word)}*\nPetunjuk: _${item.clue}_`,
      answers: [item.word],
      hint: item.clue,
    };
  }
  if (kind === "tebakkimia") {
    const [symbol, name] = pick(KIMIA_ELEMENTS);
    return { prompt: `Apa nama unsur kimia dengan lambang *${symbol}*?`, answers: [name] };
  }
  if (kind === "tebakprovinsi") {
    const [prov, capitals] = pick(PROVINSI_RI);
    return { prompt: `Apa ibu kota dari Provinsi *${prov}*?`, answers: capitals };
  }
  if (kind === "tebakibukota") {
    const [country, capitals] = pick(WORLD_CAPITALS);
    return { prompt: `Apa ibu kota dari negara *${country}*?`, answers: capitals };
  }

  const map: Record<
    Exclude<QuickQuizKind, "susunkata" | "tebakkimia" | "tebakprovinsi" | "tebakibukota">,
    readonly QuickQuizQuestion[]
  > = {
    tebakbendera: FLAG_QUESTIONS,
    siapakahaku: SIAPAKAH_AKU,
    tebakkalimat: TEBAK_KALIMAT,
    tebaklirik: TEBAK_LIRIK,
    tekateki: TEKA_TEKI,
    asahotak: ASAH_OTAK,
    tebaklagu: TEBAK_LAGU,
    benarsalah: BENAR_SALAH,
  };

  return pick(map[kind]);
}
