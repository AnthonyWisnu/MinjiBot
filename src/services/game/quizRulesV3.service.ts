import type { CommandContext } from "../../types/command";
import { gameService, type GameMessageResponse } from "./game.service";
import { suppressTicTacToeRound } from "./rewards/ticTacToeRewardGuard";

export async function startNumberGuessV3(context: CommandContext): Promise<GameMessageResponse> {
  const requested = context.argsText.trim();
  if (!gameService.hasActiveQuiz(context.chatJid) && /^\d+$/.test(requested) && Number(requested) < 100) {
    return { text: "Rentang tebak angka minimal 1 sampai 100." };
  }
  return gameService.startOrAnswerQuizRich(context, "tebakangka");
}

export async function surrenderGameV3(context: CommandContext): Promise<GameMessageResponse> {
  const active = !gameService.hasActiveQuiz(context.chatJid) ? gameService.getActiveTicTacToe(context.chatJid) : undefined;
  const moves = active?.board.filter((cell) => cell !== null).length ?? 0;
  if (active?.state !== "active" || moves >= 5) return gameService.surrenderRich(context);
  return suppressTicTacToeRound(active.roundId, async () => {
    const result = await gameService.surrenderRich(context);
    if (!result.mentions) return result;
    return { text: "Menyerah. Game selesai tanpa hadiah karena papan belum mencapai lima langkah.", mentions: result.mentions };
  });
}
