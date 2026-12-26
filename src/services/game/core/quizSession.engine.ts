import { randomUUID } from "node:crypto";

import type { CommandContext } from "../../../types/command";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { generateMixedMtkQuestion, normalizeGameAnswer } from "../gameBank";
import { formatQuizOutcomeRewardLines } from "../gameRewardFormatter.helper";
import {
  DEFAULT_TEBAKANGKA_MAX,
  type GameEngineRuntime,
  type GameMessageResponse,
  type QuizSession,
  type QuizType,
} from "./gameCore.types";
import {
  answerHint,
  buildMaskedAnswerHint,
  formatFamily100Board,
  formatGameName,
  formatMention,
} from "./gameFormatters.helper";
import { answerBom, answerKatla, startBom, startKatla } from "./puzzleAndBoard.engine";
import { answerFamily100 } from "./family100.engine";

export function startNumberGuessSession(
  rt: GameEngineRuntime,
  context: CommandContext,
  maxRange: number,
): GameMessageResponse {
  const target = rt.randomInt(1, maxRange);
  const prompt = `Tebak angka dari 1 sampai ${String(maxRange)}.`;

  rt.quizSessions.set(context.chatJid, {
    type: "tebakangka",
    groupJid: context.chatJid,
    startedBy: context.senderUserJid,
    question: { prompt, answers: [String(target)] },
    answered: new Set(),
    createdAt: Date.now(),
    roundId: randomUUID(),
    correlationId: generateCorrelationId(),
    attemptsByUser: new Map(),
    wrongParticipants: new Set(),
    family100EarnedByUser: new Map(),
    family100AnswererByAnswer: new Map(),
    clueCount: 0,
    revealedCluePositions: new Set(),
    numberTarget: target,
    numberMax: maxRange,
  });

  return { text: ["Game dimulai: tebak angka.", prompt, answerHint("tebakangka")].join("\n") };
}

export async function startOrAnswerQuizEngine(
  rt: GameEngineRuntime,
  context: CommandContext,
  type: QuizType,
): Promise<GameMessageResponse> {
  rt.assertGroup(context);
  rt.cleanupExpired(context.chatJid);

  const active = rt.quizSessions.get(context.chatJid);
  const answerText = context.argsText.trim();

  if (answerText.length > 0) {
    if (type === "tebakangka" && !active && /^\d+$/.test(answerText)) {
      const parsedMax = Number(answerText);
      if (parsedMax >= 10 && parsedMax <= 1000) {
        return startNumberGuessSession(rt, context, parsedMax);
      }
      return {
        text: "Rentang angka maksimal harus antara *10* sampai *1000*.\nContoh: *.tebakangka 100*",
      };
    }
    return answerQuizEngine(rt, context, type, answerText);
  }

  if (active) {
    return {
      text: `Masih ada game aktif di grup ini (${formatGameName(active.type)}). Jawab dulu atau ketik .nyerah.`,
    };
  }
  if (type === "tebakangka") return startNumberGuessSession(rt, context, DEFAULT_TEBAKANGKA_MAX);
  if (type === "katla") return startKatla(rt, context);
  if (type === "bom") return startBom(rt, context);

  const question =
    type === "mtk"
      ? generateMixedMtkQuestion()
      : rt.deckManager.draw(`${context.chatJid}:${type}`, rt.quizBank[type]);

  const session: QuizSession = {
    type,
    groupJid: context.chatJid,
    startedBy: context.senderUserJid,
    question,
    answered: new Set(),
    createdAt: Date.now(),
    roundId: randomUUID(),
    correlationId: generateCorrelationId(),
    attemptsByUser: new Map(),
    wrongParticipants: new Set(),
    family100EarnedByUser: new Map(),
    family100AnswererByAnswer: new Map(),
    clueCount: 0,
    revealedCluePositions: new Set(),
  };
  rt.quizSessions.set(context.chatJid, session);

  if (type === "family100") {
    const board = formatFamily100Board(session);
    return {
      text: [
        `Game dimulai: ${formatGameName(type)}`,
        "",
        question.prompt,
        "",
        board.text,
        "",
        answerHint(type),
      ].join("\n"),
      mentions: board.mentions,
    };
  }

  if (type === "caklontong") {
    const pattern = buildMaskedAnswerHint(question.answers[0] ?? "", new Set());
    return {
      text: [
        `Game dimulai: ${formatGameName(type)}`,
        "",
        question.prompt,
        "",
        `Pola jawaban: ${pattern}`,
        "",
        answerHint(type),
      ].join("\n"),
    };
  }

  return {
    text: [`Game dimulai: ${formatGameName(type)}`, "", question.prompt, "", answerHint(type)].join(
      "\n",
    ),
  };
}

export async function answerQuizEngine(
  rt: GameEngineRuntime,
  context: CommandContext,
  type: QuizType,
  answerText: string,
): Promise<GameMessageResponse> {
  if (rt.inFlightResolutions.has(context.chatJid)) {
    return { text: "Jawaban sedang diproses. Silakan coba sesaat lagi." };
  }
  rt.inFlightResolutions.add(context.chatJid);

  try {
    const session = rt.quizSessions.get(context.chatJid);
    if (!session) {
      return { text: `Belum ada ${formatGameName(type)} aktif. Gunakan .${type} untuk mulai.` };
    }
    if (session.type !== type) {
      return { text: `Game aktif saat ini adalah ${formatGameName(session.type)}.` };
    }
    if (type === "tebakangka") return await answerNumberGuessSession(rt, context, session, answerText);
    if (type === "katla") {
      return session.katlaState
        ? await answerKatla(rt, context, session, session.katlaState, answerText)
        : { text: "Sesi Katla tidak valid. Silakan mulai ulang dengan .katla." };
    }
    if (type === "bom") {
      return session.bomState
        ? await answerBom(rt, context, session, session.bomState, answerText)
        : { text: "Sesi Tebak Bom tidak valid. Silakan mulai ulang dengan .bom." };
    }
    if (type === "family100") return await answerFamily100(rt, context, session, answerText);

    return await resolveStandardQuizAnswer(rt, context, session, type, answerText);
  } finally {
    rt.inFlightResolutions.delete(context.chatJid);
  }
}

async function resolveStandardQuizAnswer(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  type: "kuis" | "mtk" | "tebakkata" | "caklontong" | "tebakemoji",
  answerText: string,
): Promise<GameMessageResponse> {
  const normalizedAnswer = normalizeGameAnswer(answerText);
  const matchedAnswer = session.question.answers.find(
    (answer) => normalizeGameAnswer(answer) === normalizedAnswer,
  );

  if (!matchedAnswer) {
    if (!session.wrongParticipants.has(context.senderUserJid)) {
      session.wrongParticipants.add(context.senderUserJid);
      if (type === "kuis") {
        await rt.rewardService.awardKuisWrongParticipation(
          context.chatJid,
          context.senderUserJid,
          session.roundId,
          session.correlationId,
        );
      } else if (type === "mtk") {
        await rt.rewardService.awardMtkWrongParticipation(
          context.chatJid,
          context.senderUserJid,
          session.roundId,
          session.correlationId,
        );
      }
    }
    return { text: "Belum pas nih, coba lagi!" };
  }

  if (session.answered.has(normalizedAnswer)) return { text: "Jawaban itu sudah ditemukan." };
  session.answered.add(normalizedAnswer);
  rt.quizSessions.delete(context.chatJid);

  const reward = await awardStandardQuizWinner(rt, context, session, type);
  const winnerM = formatMention(context.senderUserJid);

  return {
    text: [
      `Benar! Selamat ${winnerM.tag}!`,
      `Jawaban: *${matchedAnswer}*`,
      ...(session.question.reason ? [`Alasan: ${session.question.reason}`] : []),
      ...formatQuizOutcomeRewardLines(reward),
      "Game selesai.",
    ].join("\n"),
    mentions: [winnerM.jid],
  };
}

async function awardStandardQuizWinner(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  type: "kuis" | "mtk" | "tebakkata" | "caklontong" | "tebakemoji",
): Promise<{ points: number; xp: number; money: bigint; levelMultiplier?: number }> {
  if (type === "kuis") {
    return rt.rewardService.awardKuisCorrect(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
      session.clueCount,
    );
  }
  if (type === "mtk") {
    return rt.rewardService.awardMtkCorrect(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
    );
  }
  if (type === "tebakkata") {
    return rt.rewardService.awardTebakKataCorrect(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
      session.clueCount,
    );
  }
  if (type === "caklontong") {
    return rt.rewardService.awardCakLontongCorrect(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
      session.clueCount,
    );
  }
  return rt.rewardService.awardTebakEmojiCorrect(
    context.chatJid,
    context.senderUserJid,
    session.roundId,
    session.correlationId,
    session.clueCount,
  );
}

async function answerNumberGuessSession(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  answerText: string,
): Promise<GameMessageResponse> {
  const guess = Number(answerText);
  const target = session.numberTarget;
  if (!Number.isInteger(guess) || !target) return { text: "Jawaban harus berupa angka." };

  const attempts = (session.attemptsByUser.get(context.senderUserJid) ?? 0) + 1;
  session.attemptsByUser.set(context.senderUserJid, attempts);
  session.wrongParticipants.add(context.senderUserJid);

  if (guess !== target) {
    const diff = Math.abs(guess - target);
    const direction = guess < target ? "Terlalu kecil" : "Terlalu besar";
    if (diff <= 3) return { text: `${direction}, tapi udah panas banget (selisih dekat)!` };
    if (diff <= 10) return { text: `${direction}, sudah dekat!` };
    return { text: `${direction}, masih lumayan jauh.` };
  }

  rt.quizSessions.delete(context.chatJid);
  const reward = await rt.rewardService.awardTebakAngkaCorrect(
    context.chatJid,
    context.senderUserJid,
    session.roundId,
    attempts,
    session.correlationId,
    session.clueCount,
  );
  const winnerM = formatMention(context.senderUserJid);

  return {
    text: [
      `Benar! Selamat ${winnerM.tag}, angkanya *${String(target)}*.`,
      `Percobaan ke-${String(attempts)}.`,
      ...formatQuizOutcomeRewardLines(reward),
    ].join("\n"),
    mentions: [winnerM.jid],
  };
}
