import type { CommandContext } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { normalizeGameAnswer } from "../gameBank";
import type { GameEngineRuntime, GameMessageResponse, QuizSession } from "./gameCore.types";
import { formatFamily100Board, formatMention, uniqueMentions } from "./gameFormatters.helper";

export async function answerFamily100(
  rt: GameEngineRuntime,
  context: CommandContext,
  session: QuizSession,
  rawAnswerText: string,
): Promise<GameMessageResponse> {
  const normalizedInput = normalizeGameAnswer(rawAnswerText);
  const slots = session.question.familySlots ?? [];
  const matchedIndex = slots.findIndex((slot) =>
    slot.aliases.some((alias) => normalizeGameAnswer(alias) === normalizedInput),
  );
  const matchedSlot = matchedIndex >= 0 ? slots[matchedIndex] : undefined;
  if (!matchedSlot) return { text: "Belum ada di papan jawaban nih, coba jawaban lain!" };

  const canonicalKey = normalizeGameAnswer(matchedSlot.text);
  if (session.answered.has(canonicalKey)) return { text: "Jawaban itu sudah ditemukan!" };

  session.answered.add(canonicalKey);
  session.family100AnswererByAnswer.set(canonicalKey, context.senderUserJid);

  const earned = session.family100EarnedByUser.get(context.senderUserJid) ?? { points: 0, xp: 0 };
  const result = await rt.rewardService.awardFamily100Answer(
    context.chatJid,
    context.senderUserJid,
    session.roundId,
    canonicalKey,
    session.correlationId,
    earned.points,
    earned.xp,
  );
  session.family100EarnedByUser.set(context.senderUserJid, {
    points: earned.points + result.points,
    xp: earned.xp + result.xp,
  });

  const isLastAnswer = session.answered.size >= slots.length;
  const answerNumber = matchedIndex + 1;
  const actorM = formatMention(context.senderUserJid);
  const board = formatFamily100Board(session);

  if (isLastAnswer) {
    const updatedEarned = session.family100EarnedByUser.get(context.senderUserJid) ?? {
      points: 0,
      xp: 0,
    };
    const bonusResult = await rt.rewardService.awardFamily100FinalBonus(
      context.chatJid,
      context.senderUserJid,
      session.roundId,
      session.correlationId,
      updatedEarned.points,
      updatedEarned.xp,
    );
    await Promise.allSettled(
      [...session.family100EarnedByUser.keys()].map((userJid) =>
        rt.rewardService.recordFamily100GamePlayed(
          context.chatJid,
          userJid,
          session.roundId,
          session.correlationId,
        ),
      ),
    );
    rt.quizSessions.delete(context.chatJid);
    const bonusLines = bonusResult.capped
      ? ["• Bonus jawaban terakhir tidak diterima (kuota hadiah harian sudah penuh)."]
      : [
          `• Bonus jawaban terakhir: +${String(bonusResult.points)} Poin, +${String(bonusResult.xp)} XP, +${formatRupiah(bonusResult.money)}`,
        ];

    return {
      text: [
        `Benar! ${actorM.tag}`,
        `Jawaban nomor ${String(answerNumber)}: *${matchedSlot.text}*`,
        result.capped
          ? "• Kuota hadiah harian sudah penuh."
          : `• Poin bertambah: +${String(result.points)}, XP: +${String(result.xp)}, Uang: +${formatRupiah(result.money)}`,
        ...bonusLines,
        "",
        board.text,
        "",
        `Terjawab: ${String(session.answered.size)}/${String(slots.length)}`,
        "Game selesai.",
      ].join("\n"),
      mentions: uniqueMentions([actorM.jid, ...board.mentions]),
    };
  }

  return {
    text: [
      `Benar! ${actorM.tag}`,
      `Jawaban nomor ${String(answerNumber)}: *${matchedSlot.text}*`,
      result.capped
        ? "• Kuota hadiah harian sudah penuh."
        : `• Poin bertambah: +${String(result.points)}, XP: +${String(result.xp)}, Uang: +${formatRupiah(result.money)}`,
      "",
      board.text,
      "",
      `Terjawab: ${String(session.answered.size)}/${String(slots.length)} (Sisa ${String(slots.length - session.answered.size)} slot)`,
    ].join("\n"),
    mentions: uniqueMentions([actorM.jid, ...board.mentions]),
  };
}
