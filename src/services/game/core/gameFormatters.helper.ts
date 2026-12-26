import { normalizeGameAnswer } from "../gameBank";
import { type QuizSession, type QuizType, type TicTacToeCell, WIN_LINES } from "./gameCore.types";

export function formatMention(userJid: string): { tag: string; jid: string } {
  const candidate = userJid.split("@")[0]?.trim();
  const local = candidate && candidate.length > 0 ? candidate : userJid;
  return { tag: `@${local}`, jid: userJid };
}

export function uniqueMentions(jids: readonly string[]): string[] {
  return [...new Set(jids)];
}

export function formatFamily100Board(session: QuizSession): { text: string; mentions: string[] } {
  const slots = session.question.familySlots ?? [];
  const mentions: string[] = [];

  const lines = slots.map((slot, idx) => {
    const normalized = normalizeGameAnswer(slot.text);
    if (session.answered.has(normalized)) {
      const answererJid = session.family100AnswererByAnswer.get(normalized);
      if (answererJid) {
        const m = formatMention(answererJid);
        mentions.push(m.jid);
        return `${String(idx + 1)}. ${slot.text} (${m.tag})`;
      }
      return `${String(idx + 1)}. ${slot.text}`;
    }
    return `${String(idx + 1)}. ...............`;
  });

  return { text: lines.join("\n"), mentions: uniqueMentions(mentions) };
}

export function buildMaskedAnswerHint(
  answer: string,
  revealedIndices: ReadonlySet<number>,
): string {
  const chars: string[] = [];
  for (let idx = 0; idx < answer.length; idx++) {
    const ch = answer[idx] ?? "";
    if (ch === " ") chars.push("  ");
    else if (ch === "-") chars.push("-");
    else if (revealedIndices.has(idx)) chars.push(ch.toUpperCase());
    else chars.push("_");
  }
  const letterCount = answer.replace(/[^a-z0-9]/gi, "").length;
  return `${chars.join(" ")} (${String(letterCount)} huruf)`;
}

export function formatGameName(type: QuizType): string {
  return {
    kuis: "kuis",
    family100: "family 100",
    tebakkata: "tebak kata",
    tebakemoji: "tebak emoji",
    tebakangka: "tebak angka",
    mtk: "matematika cepat",
    katla: "katla",
    caklontong: "cak lontong",
    bom: "tebak bom",
  }[type];
}

export function answerHint(type: QuizType): string {
  if (type === "katla") {
    return "Balas/reply pesan ini 1 kata saja atau ketik .katla <kata>. Pakai .clue untuk bantu huruf.";
  }
  if (type === "bom") {
    return "Balas/reply pesan ini dengan angka 1-9 atau ketik .bom <1-9>.";
  }
  if (type === "tebakangka") {
    return "Balas/reply pesan ini dengan angka tebakanmu, ketik .tebakangka <angka>, atau .clue.";
  }
  if (type === "mtk") {
    return "Balas/reply pesan ini untuk menjawab, atau ketik .mtk <jawaban>.";
  }
  return `Balas/reply pesan ini untuk menjawab, ketik .${type} <jawaban>, atau .clue untuk petunjuk.`;
}

export function formatBoard(board: TicTacToeCell[]): string {
  const cells = board.map((cell, index) => cell ?? String(index + 1));
  return [
    "```",
    `${getBoardCell(cells, 0)} | ${getBoardCell(cells, 1)} | ${getBoardCell(cells, 2)}`,
    `${getBoardCell(cells, 3)} | ${getBoardCell(cells, 4)} | ${getBoardCell(cells, 5)}`,
    `${getBoardCell(cells, 6)} | ${getBoardCell(cells, 7)} | ${getBoardCell(cells, 8)}`,
    "```",
  ].join("\n");
}

function getBoardCell(cells: string[], index: number): string {
  return cells[index] ?? String(index + 1);
}

export function hasWinner(
  board: TicTacToeCell[],
  mark: Exclude<TicTacToeCell, null>,
): boolean {
  return WIN_LINES.some((line) => line.every((index) => board[index] === mark));
}

export function defaultRandomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
