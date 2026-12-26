import { randomUUID } from "node:crypto";

import type { CommandContext } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import {
  BOM_BOARD_SIZE,
  BOM_SAFE_TOTAL,
  type BomState,
  createBomState,
  formatBomBoard,
  pickBomCell,
} from "../bomEngine";
import { formatQuizOutcomeRewardLines } from "../gameRewardFormatter.helper";
import {
  KATLA_MAX_ATTEMPTS,
  type KatlaState,
  evaluateKatlaGuess,
  formatKatlaBoard,
  formatKatlaPatternHint,
  validateKatlaGuess,
} from "../katlaEngine";
import type { GameEngineRuntime, GameMessageResponse, QuizSession } from "./gameCore.types";
import { answerHint, formatMention } from "./gameFormatters.helper";

export function startKatla(rt: GameEngineRuntime, context: CommandContext): GameMessageResponse {
  const byLength = new Map<number, string[]>([
    [5, rt.quizBank.katla.targets.filter((w) => w.length === 5)],
    [6, rt.quizBank.katla.targets.filter((w) => w.length === 6)],
    [7, rt.quizBank.katla.targets.filter((w) => w.length === 7)],
  ]);
  const availableLengths = [5, 6, 7].filter((len) => (byLength.get(len)?.length ?? 0) > 0);
  const pickedLength = availableLengths[Math.floor(Math.random() * availableLengths.length)] ?? 5;
  const pool = byLength.get(pickedLength) ?? rt.quizBank.katla.targets;
  const targetWord = rt.deckManager.draw(`${context.chatJid}:katla:${String(pickedLength)}`, pool).toLowerCase();

  const katlaState: KatlaState = {
    target: targetWord,
    length: targetWord.length,
    maxAttempts: KATLA_MAX_ATTEMPTS,
    guesses: [],
    revealedIndices: [],
  };
  const prompt = `Tebak kata rahasia *${String(targetWord.length)} huruf* dalam maksimal ${String(KATLA_MAX_ATTEMPTS)} percobaan bersama.`;

  rt.quizSessions.set(context.chatJid, {
    type: "katla",
    groupJid: context.chatJid,
    startedBy: context.senderUserJid,
    question: { prompt, answers: [targetWord] },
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
    katlaState,
  });

  return {
    text: [
      "Game dimulai: Katla.",
      prompt,
      "",
      `Pola: ${formatKatlaPatternHint(katlaState)} (${String(targetWord.length)} huruf)`,
      "🟩 = posisi tepat | 🟨 = huruf ada tapi salah posisi | ⬛ = gak ada",
      "",
      answerHint("katla"),
    ].join("\n"),
  };
}

export async function answerKatla(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  katlaState: KatlaState,
  answerText: string,
): Promise<GameMessageResponse> {
  const validation = validateKatlaGuess(answerText, katlaState.length, rt.katlaValidSet);
  if (!validation.valid) return { text: validation.reason };

  const marks = evaluateKatlaGuess(validation.word, katlaState.target);
  katlaState.guesses.push({ guess: validation.word, marks, byUserJid: context.senderUserJid });
  session.wrongParticipants.add(context.senderUserJid);

  if (validation.word === katlaState.target) {
    rt.quizSessions.delete(context.chatJid);
    const reward = await rt.rewardService.awardKatlaWin(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      katlaState.guesses.length,
      session.correlationId,
      session.clueCount,
    );
    const winM = formatMention(context.senderUserJid);

    return {
      text: [
        `Benar! ${winM.tag} berhasil menebak kata *${katlaState.target.toUpperCase()}* pada percobaan ke-${String(katlaState.guesses.length)}!`,
        "",
        formatKatlaBoard(katlaState),
        "",
        ...formatQuizOutcomeRewardLines(reward),
        "Game selesai.",
      ].join("\n"),
      mentions: [winM.jid],
    };
  }

  if (katlaState.guesses.length >= katlaState.maxAttempts) {
    rt.quizSessions.delete(context.chatJid);
    await Promise.allSettled(
      [...session.wrongParticipants].map((userJid) =>
        rt.rewardService.awardKatlaParticipation(
          context.chatJid,
          userJid,
          session.roundId,
          session.correlationId,
        ),
      ),
    );
    return {
      text: [
        `Kesempatan habis (${String(katlaState.maxAttempts)}/${String(katlaState.maxAttempts)}). Kata rahasianya adalah *${katlaState.target.toUpperCase()}*.`,
        "",
        formatKatlaBoard(katlaState),
        "",
        "Semua peserta mendapat +10 XP hiburan. Game selesai.",
      ].join("\n"),
    };
  }

  const remaining = katlaState.maxAttempts - katlaState.guesses.length;
  return {
    text: [
      formatKatlaBoard(katlaState),
      "",
      `Pola huruf aman: ${formatKatlaPatternHint(katlaState)}`,
      `Sisa kesempatan: ${String(remaining)}/${String(katlaState.maxAttempts)}`,
    ].join("\n"),
  };
}

export function startBom(rt: GameEngineRuntime, context: CommandContext): GameMessageResponse {
  const bomState = createBomState(rt.randomInt(0, BOM_BOARD_SIZE - 1));
  const prompt = `Pilih kotak aman bernomor 1-${String(BOM_BOARD_SIZE)} dan hindari 1 bom tersembunyi!`;

  rt.quizSessions.set(context.chatJid, {
    type: "bom",
    groupJid: context.chatJid,
    startedBy: context.senderUserJid,
    question: { prompt, answers: [String(bomState.bombIndex + 1)] },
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
    bomState,
  });

  return {
    text: [
      "Game dimulai: Tebak Bom.",
      prompt,
      "Aman kena poin bertingkat; kena bom tetap aman *0 minus poin* (+5 XP hiburan).",
      "",
      formatBomBoard(bomState, false),
      "",
      answerHint("bom"),
    ].join("\n"),
  };
}

export async function answerBom(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  bomState: BomState,
  answerText: string,
): Promise<GameMessageResponse> {
  if (!/^\d+$/.test(answerText.trim())) {
    return { text: "Pilih nomor kotak 1 sampai 9 ya (contoh: .bom 4 atau reply dengan angka 1-9)." };
  }

  const outcome = pickBomCell(bomState, Number(answerText.trim()), context.senderUserJid);
  if (outcome.status === "invalid") return { text: "Nomor kotak harus 1 sampai 9." };
  if (outcome.status === "already_open") {
    return {
      text: [`Kotak ${String(outcome.cell)} sudah aman dibuka sebelumnya.`, "", formatBomBoard(bomState, false)].join(
        "\n",
      ),
    };
  }

  const actorM = formatMention(context.senderUserJid);
  if (outcome.status === "bomb") {
    rt.quizSessions.delete(context.chatJid);
    await rt.rewardService.recordBomHit(context.chatJid, context.senderUserJid, session.roundId, session.correlationId);
    return {
      text: [
        `BOOM! ${actorM.tag} membuka kotak *${String(outcome.cell)}* dan mengenai bom!`,
        "Tenang, saldo poin kamu aman (*0 minus*), dan kamu dapat +5 XP hiburan.",
        "",
        formatBomBoard(bomState, true, outcome.cell),
        "",
        "Game selesai.",
      ].join("\n"),
      mentions: [actorM.jid],
    };
  }

  const stepReward = await rt.rewardService.awardBomSafeStep(
    context.chatJid,
    context.senderUserJid,
    session.roundId,
    outcome.cell,
    outcome.steps,
    session.correlationId,
  );

  if (outcome.cleanSweep) {
    rt.quizSessions.delete(context.chatJid);
    const bonus = await rt.rewardService.awardBomCleanSweepBonus(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
    );
    const stepLine = stepReward.capped
      ? "Hadiah kotak: Kuota hadiah game harian sudah penuh."
      : `Hadiah kotak: +${String(stepReward.points)} Poin, +${String(stepReward.xp)} XP, +${formatRupiah(stepReward.money)}`;
    const bonusLine = bonus.capped
      ? "Bonus sapu bersih: Kuota hadiah game harian sudah penuh."
      : `Bonus sapu bersih: +${String(bonus.points)} Poin, +${String(bonus.xp)} XP, +${formatRupiah(bonus.money)}`;
    return {
      text: [
        `SAPU BERSIH! ${actorM.tag} membuka kotak terakhir aman (*${String(outcome.cell)}*)!`,
        `Bom tadi bersembunyi di kotak nomor *${String(bomState.bombIndex + 1)}*.`,
        "",
        formatBomBoard(bomState, true),
        "",
        stepLine,
        bonusLine,
        "Game selesai.",
      ].join("\n"),
      mentions: [actorM.jid],
    };
  }

  return {
    text: [
      `Aman! ${actorM.tag} membuka kotak *${String(outcome.cell)}*.`,
      stepReward.capped
        ? "_Kuota hadiah game harian sudah penuh (tetap bisa lanjut main!)._"
        : `+${String(stepReward.points)} Poin · +${String(stepReward.xp)} XP · +${formatRupiah(stepReward.money)}`,
      "",
      formatBomBoard(bomState, false),
      "",
      `Kotak aman tersisa: ${String(outcome.remainingSafe)}/${String(BOM_SAFE_TOTAL)}`,
    ].join("\n"),
    mentions: [actorM.jid],
  };
}
