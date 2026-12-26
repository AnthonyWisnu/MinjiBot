import type { CommandContext } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { identityResolverService } from "../../identity/identityResolver.service";
import { formatBomBoard } from "../bomEngine";
import { TICTACTOE_REWARD } from "../gameReward.constants";
import { formatKatlaBoard } from "../katlaEngine";
import type { GameEngineRuntime, GameMessageResponse, QuizSession, TicTacToeSession } from "./gameCore.types";
import { formatMention } from "./gameFormatters.helper";

export async function surrenderActiveSession(
  rt: GameEngineRuntime,
  context: CommandContext,
): Promise<GameMessageResponse> {
  rt.assertGroup(context);
  rt.cleanupExpired(context.chatJid);

  const quiz = rt.quizSessions.get(context.chatJid);
  if (quiz) return surrenderQuizSession(rt, context, quiz);

  const tictactoe = rt.ticTacToeSessions.get(context.chatJid);
  if (tictactoe) return surrenderTicTacToeSession(rt, context, tictactoe);

  return { text: "Tidak ada game aktif di grup ini." };
}

async function surrenderQuizSession(
  rt: GameEngineRuntime,
  context: CommandContext,
  quiz: QuizSession,
): Promise<GameMessageResponse> {
  rt.quizSessions.delete(context.chatJid);

  if (quiz.type === "katla" && quiz.katlaState) {
    if (quiz.wrongParticipants.size > 0) {
      await Promise.allSettled(
        [...quiz.wrongParticipants].map((userJid) =>
          rt.rewardService.awardKatlaParticipation(context.chatJid, userJid, quiz.roundId, quiz.correlationId),
        ),
      );
    }
    return {
      text: [
        "Game dihentikan.",
        `Kata rahasia: *${quiz.katlaState.target.toUpperCase()}*`,
        ...(quiz.katlaState.guesses.length > 0 ? ["", formatKatlaBoard(quiz.katlaState)] : []),
      ].join("\n"),
    };
  }

  if (quiz.type === "bom" && quiz.bomState) {
    return {
      text: [
        "Game dihentikan.",
        `Posisi bom tadi berada di kotak nomor *${String(quiz.bomState.bombIndex + 1)}*.`,
        "",
        formatBomBoard(quiz.bomState, true),
      ].join("\n"),
    };
  }

  const lines = ["Game dihentikan.", `Jawaban: ${quiz.question.answers.join(", ")}`];
  if (quiz.question.reason) lines.push(`Penjelasan: ${quiz.question.reason}`);

  if (quiz.type === "tebakkata" || quiz.type === "tebakemoji" || quiz.type === "caklontong") {
    await Promise.allSettled(
      [...quiz.wrongParticipants].map((userJid) => {
        if (quiz.type === "tebakkata") {
          return rt.rewardService.awardTebakKataSurrender(context.chatJid, userJid, quiz.roundId, quiz.correlationId);
        }
        if (quiz.type === "tebakemoji") {
          return rt.rewardService.awardTebakEmojiSurrender(context.chatJid, userJid, quiz.roundId, quiz.correlationId);
        }
        return rt.rewardService.awardCakLontongSurrender(context.chatJid, userJid, quiz.roundId, quiz.correlationId);
      }),
    );
  }

  if (quiz.type === "family100") {
    await Promise.allSettled(
      [...quiz.family100EarnedByUser.keys()].map((userJid) =>
        rt.rewardService.recordFamily100GamePlayed(context.chatJid, userJid, quiz.roundId, quiz.correlationId),
      ),
    );
  }

  return { text: lines.join("\n") };
}

async function surrenderTicTacToeSession(
  rt: GameEngineRuntime,
  context: CommandContext,
  tictactoe: TicTacToeSession,
): Promise<GameMessageResponse> {
  const candidateSet = identityResolverService.getCanonicalCandidateSet(context.senderUserJid, context.senderAltJids);
  const isPlayer1 = candidateSet.has(normalizeUserJid(tictactoe.player1Jid));
  const isPlayer2 = candidateSet.has(normalizeUserJid(tictactoe.player2Jid));
  if (!isPlayer1 && !isPlayer2) return { text: "Kamu bukan pemain dalam sesi ini." };

  rt.ticTacToeSessions.delete(context.chatJid);
  if (tictactoe.state === "waiting") return { text: "Tantangan dibatalkan." };

  const loserJid = isPlayer1 ? tictactoe.player1Jid : tictactoe.player2Jid;
  const winnerJid = isPlayer1 ? tictactoe.player2Jid : tictactoe.player1Jid;
  const winnerMention = formatMention(winnerJid);
  if (tictactoe.board.filter((c) => c !== null).length < 5) {
    return {
      text: [
        "Menyerah. Game selesai.",
        `Pemenang: ${winnerMention.tag}`,
        "Permainan berakhir terlalu cepat (< 5 langkah) sehingga tidak memberikan hadiah.",
      ].join("\n"),
      mentions: [winnerMention.jid],
    };
  }

  const [, winReward] = await Promise.allSettled([
    rt.rewardService.awardTicTacToeLoss(context.chatJid, loserJid, tictactoe.roundId, tictactoe.correlationId),
    rt.rewardService.awardTicTacToeWin(context.chatJid, winnerJid, tictactoe.roundId, tictactoe.correlationId),
  ]);
  const rewardLine =
    winReward.status === "fulfilled" && winReward.value.capped
      ? "Kuota hadiah game harian pemenang sudah penuh."
      : `Hadiah: +${String(winReward.status === "fulfilled" ? winReward.value.points : TICTACTOE_REWARD.WIN_POINTS)} Poin · +${String(winReward.status === "fulfilled" ? winReward.value.xp : TICTACTOE_REWARD.WIN_XP)} XP · +${formatRupiah(winReward.status === "fulfilled" ? winReward.value.money : TICTACTOE_REWARD.WIN_MONEY)}`;
  return {
    text: [
      "Menyerah. Game selesai.",
      `Pemenang: ${winnerMention.tag}`,
      rewardLine,
    ].join("\n"),
    mentions: [winnerMention.jid],
  };
}
