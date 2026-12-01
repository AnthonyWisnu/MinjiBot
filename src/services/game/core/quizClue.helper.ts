import { normalizeGameAnswer } from "../gameBank";
import { formatKatlaPatternHint, revealNextKatlaClueIndex } from "../katlaEngine";
import {
  DEFAULT_TEBAKANGKA_MAX,
  type GameMessageResponse,
  MAX_QUIZ_CLUES,
  type QuizSession,
} from "./gameCore.types";
import { buildMaskedAnswerHint, formatGameName } from "./gameFormatters.helper";

export function resolveQuizClue(session: QuizSession): GameMessageResponse {
  if (session.type === "mtk" || session.type === "bom") {
    return {
      text: `Game ${formatGameName(session.type)} gak memakai .clue ya. Langsung hitung atau pilih kotaknya!`,
    };
  }

  if (session.type === "katla" && session.katlaState) {
    const revealedIdx = revealNextKatlaClueIndex(session.katlaState);
    if (revealedIdx === null) {
      return { text: "Batas petunjuk .katla ronde ini sudah maksimal atau hurufnya hampir terbuka semua." };
    }
    session.clueCount += 1;
    const pattern = formatKatlaPatternHint(session.katlaState);
    return {
      text: [
        `Petunjuk Katla (#${String(session.clueCount)}): huruf ke-${String(revealedIdx + 1)} adalah *${(session.katlaState.target[revealedIdx] ?? "").toUpperCase()}*`,
        `Pola saat ini: ${pattern}`,
      ].join("\n"),
    };
  }

  if (session.type === "tebakangka" && session.numberTarget !== undefined) {
    if (session.clueCount >= MAX_QUIZ_CLUES) {
      return { text: "Petunjuk tebak angka sudah maksimal untuk ronde ini." };
    }
    session.clueCount += 1;
    const maxRange = session.numberMax ?? DEFAULT_TEBAKANGKA_MAX;
    const span =
      session.clueCount === 1
        ? Math.max(10, Math.round(maxRange * 0.3))
        : Math.max(5, Math.round(maxRange * 0.14));
    const low = Math.max(1, session.numberTarget - Math.floor(span / 2));
    const high = Math.min(maxRange, low + span);
    const parityHint =
      session.clueCount >= 2
        ? ` (${session.numberTarget % 2 === 0 ? "angka GENAP" : "angka GANJIL"})`
        : "";
    return {
      text: `Petunjuk angka (#${String(session.clueCount)}): angka rahasia berada di kisaran *${String(low)} - ${String(high)}*${parityHint}.`,
    };
  }

  if (session.type === "family100") {
    const slots = session.question.familySlots ?? [];
    const unansweredIdx = slots.findIndex(
      (slot) => !session.answered.has(normalizeGameAnswer(slot.text)),
    );
    if (unansweredIdx < 0 || session.clueCount >= MAX_QUIZ_CLUES) {
      return { text: "Petunjuk Family 100 ronde ini sudah habis atau semua slot hampir terbuka." };
    }
    const targetSlot = slots[unansweredIdx];
    if (!targetSlot) return { text: "Petunjuk tidak tersedia." };
    session.clueCount += 1;
    const masked = buildMaskedAnswerHint(targetSlot.text, new Set([0]));
    return {
      text: `Petunjuk Family 100: jawaban nomor *${String(unansweredIdx + 1)}* berawalan seperti ini -> ${masked}`,
    };
  }

  const primaryAnswer = session.question.answers[0] ?? "";
  if (session.clueCount >= MAX_QUIZ_CLUES || primaryAnswer.length === 0) {
    return { text: "Petunjuk ronde ini sudah maksimal ya. Yuk tebak sekarang atau ketik .nyerah!" };
  }

  const candidateIndices: number[] = [];
  for (let i = 0; i < primaryAnswer.length; i++) {
    const ch = primaryAnswer[i];
    if (ch && ch !== " " && ch !== "-" && !session.revealedCluePositions.has(i)) {
      candidateIndices.push(i);
    }
  }
  if (candidateIndices.length <= 1) {
    return { text: "Huruf petunjuk sudah cukup terbuka, tinggal ditebak saja!" };
  }

  const pickIndex =
    session.clueCount === 0 && !session.revealedCluePositions.has(0)
      ? 0
      : (candidateIndices[Math.floor(Math.random() * candidateIndices.length)] ?? 0);

  session.revealedCluePositions.add(pickIndex);
  session.clueCount += 1;
  return {
    text: `Petunjuk (#${String(session.clueCount)}): ${buildMaskedAnswerHint(primaryAnswer, session.revealedCluePositions)}`,
  };
}
