import { randomUUID } from "node:crypto";

import type { CommandContext } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { getBotCanonicalJids, normalizeUserJid } from "../../../utils/jid";
import { identityResolverService } from "../../identity/identityResolver.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { TICTACTOE_REWARD } from "../gameReward.constants";
import {
  type GameEngineRuntime,
  type GameMessageResponse,
  MOVE_TTL_MS,
  type TicTacToeCell,
  type TicTacToeSession,
  WAITING_TTL_MS,
} from "./gameCore.types";
import { formatBoard, formatMention, hasWinner } from "./gameFormatters.helper";

export async function playTicTacToeEngine(
  rt: GameEngineRuntime,
  context: CommandContext,
): Promise<GameMessageResponse> {
  rt.assertGroup(context);
  const timeoutResult = await checkTicTacToeTimeout(rt, context.chatJid);
  if (timeoutResult !== null) return timeoutResult;

  if (context.mentionedJids.length > 0) return handleChallenge(rt, context);
  const positionText = context.args[0];
  if (positionText && /^\d+$/.test(positionText)) return handleMove(rt, context, positionText);
  return handleAccept(rt, context);
}

function handleChallenge(rt: GameEngineRuntime, context: CommandContext): GameMessageResponse {
  const challengedJid = context.mentionedJids[0];
  if (!challengedJid) return { text: "Mention pemain yang ingin ditantang. Contoh: .tictactoe @pemain" };

  const challengedNorm = normalizeUserJid(challengedJid);
  if (getBotCanonicalJids(context.socket).has(challengedNorm)) {
    return { text: "Tidak bisa menantang bot bermain TicTacToe." };
  }
  const senderSet = identityResolverService.getCanonicalCandidateSet(context.senderUserJid, context.senderAltJids);
  if (senderSet.has(challengedNorm)) return { text: "Tidak bisa menantang diri sendiri." };
  if (rt.ticTacToeSessions.has(context.chatJid)) return { text: "Sudah ada sesi tic tac toe aktif di grup ini." };

  const session: TicTacToeSession = {
    groupJid: context.chatJid,
    player1Jid: normalizeUserJid(context.senderUserJid),
    player2Jid: challengedNorm,
    currentTurn: "X",
    board: Array.from<TicTacToeCell>({ length: 9 }).fill(null),
    createdAt: Date.now(),
    lastMoveAt: Date.now(),
    roundId: randomUUID(),
    correlationId: generateCorrelationId(),
    state: "waiting",
  };
  rt.ticTacToeSessions.set(context.chatJid, session);
  const challengerM = formatMention(session.player1Jid);
  const challengedM = formatMention(session.player2Jid);

  return {
    text: [
      `Tantangan dikirim ke ${formatMention(challengedJid).tag}!`,
      `Penantang: ${challengerM.tag} (X)`,
      "",
      "Balas/reply pesan ini untuk menerima tantangan, atau ketik .tictactoe.",
    ].join("\n"),
    mentions: [challengedM.jid, challengerM.jid],
  };
}

function handleAccept(rt: GameEngineRuntime, context: CommandContext): GameMessageResponse {
  const session = rt.ticTacToeSessions.get(context.chatJid);
  if (!session) return { text: "Belum ada tantangan tic tac toe. Gunakan .tictactoe @anggota untuk mulai." };
  if (session.state === "active") {
    const turnM = formatMention(session.currentTurn === "X" ? session.player1Jid : session.player2Jid);
    return {
      text: [
        `Game sedang berjalan. Giliran: ${turnM.tag} (${session.currentTurn})`,
        "",
        formatBoard(session.board),
        "",
        "Balas/reply pesan ini dengan angka 1-9 untuk melangkah.",
      ].join("\n"),
      mentions: [turnM.jid],
    };
  }

  const candidateSet = identityResolverService.getCanonicalCandidateSet(context.senderUserJid, context.senderAltJids);
  if (!candidateSet.has(normalizeUserJid(session.player2Jid))) return { text: "Tantangan ini bukan untukmu." };

  session.player2Jid = normalizeUserJid(context.senderUserJid);
  session.state = "active";
  session.lastMoveAt = Date.now();
  const p1M = formatMention(session.player1Jid);

  return {
    text: [
      "Game dimulai: Tic Tac Toe.",
      `Giliran pertama: ${p1M.tag} (X)`,
      "",
      formatBoard(session.board),
      "",
      "Balas/reply pesan ini dengan angka 1-9 untuk melangkah, atau ketik .tictactoe <1-9>.",
    ].join("\n"),
    mentions: [p1M.jid],
  };
}

async function handleMove(
  rt: GameEngineRuntime,
  context: CommandContext,
  positionText: string,
): Promise<GameMessageResponse> {
  const session = rt.ticTacToeSessions.get(context.chatJid);
  if (!session) return { text: "Belum ada tantangan tic tac toe. Gunakan .tictactoe @anggota untuk mulai." };
  if (session.state === "waiting") {
    return { text: "Tantangan belum diterima. Tunggu pemain kedua menerimanya terlebih dahulu." };
  }

  const candidateSet = identityResolverService.getCanonicalCandidateSet(context.senderUserJid, context.senderAltJids);
  const isPlayer1 = candidateSet.has(normalizeUserJid(session.player1Jid));
  const isPlayer2 = candidateSet.has(normalizeUserJid(session.player2Jid));
  if (!isPlayer1 && !isPlayer2) return { text: "Kamu bukan pemain dalam sesi ini." };

  const playerMark: "X" | "O" = isPlayer1 ? "X" : "O";
  if (playerMark !== session.currentTurn) return { text: `Bukan giliranmu. Saat ini giliran ${session.currentTurn}.` };

  const position = Number(positionText);
  if (!Number.isInteger(position) || position < 1 || position > 9) return { text: "Pilih posisi angka 1 sampai 9." };
  if (session.board[position - 1] !== null) return { text: "Kotak tersebut sudah diisi." };

  session.board[position - 1] = session.currentTurn;
  session.lastMoveAt = Date.now();

  if (hasWinner(session.board, session.currentTurn)) return finalizeTicTacToeWinner(rt, context.chatJid, session);
  if (session.board.every((cell) => cell !== null)) return finalizeTicTacToeDraw(rt, context.chatJid, session);

  session.currentTurn = session.currentTurn === "X" ? "O" : "X";
  const nextM = formatMention(session.currentTurn === "X" ? session.player1Jid : session.player2Jid);
  return {
    text: [
      "Langkah diterima.",
      `Giliran: ${nextM.tag} (${session.currentTurn})`,
      "",
      formatBoard(session.board),
      "",
      "Balas/reply pesan ini dengan angka 1-9 untuk melangkah, atau ketik .tictactoe <1-9>.",
    ].join("\n"),
    mentions: [nextM.jid],
  };
}

async function finalizeTicTacToeWinner(
  rt: GameEngineRuntime,
  chatJid: string,
  session: TicTacToeSession,
): Promise<GameMessageResponse> {
  rt.ticTacToeSessions.delete(chatJid);
  const winnerJid = session.currentTurn === "X" ? session.player1Jid : session.player2Jid;
  const loserJid = session.currentTurn === "X" ? session.player2Jid : session.player1Jid;
  const winM = formatMention(winnerJid);
  const loseM = formatMention(loserJid);

  if (session.board.filter((c) => c !== null).length < 5) {
    return {
      text: [
        `Pemenang: ${winM.tag} (${session.currentTurn}) menang!`,
        `Kalah: ${loseM.tag}`,
        "Permainan berakhir terlalu cepat (< 5 langkah) sehingga tidak memberikan hadiah.",
        "",
        formatBoard(session.board),
      ].join("\n"),
      mentions: [winM.jid, loseM.jid],
    };
  }

  const [winReward] = await Promise.allSettled([
    rt.rewardService.awardTicTacToeWin(chatJid, winnerJid, session.roundId, session.correlationId),
    rt.rewardService.awardTicTacToeLoss(chatJid, loserJid, session.roundId, session.correlationId),
  ]);
  const winRewardRes = winReward.status === "fulfilled" ? winReward.value : null;
  const winMoney = winRewardRes ? winRewardRes.money : TICTACTOE_REWARD.WIN_MONEY;
  const quotaNote =
    winRewardRes?.reason === "daily_cap" ? ["Info: Kuota hadiah harian pemenang sudah penuh (20/20 menang)."] : [];

  return {
    text: [
      `Pemenang: ${winM.tag} (${session.currentTurn}) menang!`,
      `Kalah: ${loseM.tag}`,
      `Hadiah menang: +${String(winRewardRes?.points ?? TICTACTOE_REWARD.WIN_POINTS)} Poin, +${String(winRewardRes?.xp ?? TICTACTOE_REWARD.WIN_XP)} XP & +${formatRupiah(winMoney)}`,
      ...quotaNote,
      "",
      formatBoard(session.board),
    ].join("\n"),
    mentions: [winM.jid, loseM.jid],
  };
}

async function finalizeTicTacToeDraw(
  rt: GameEngineRuntime,
  chatJid: string,
  session: TicTacToeSession,
): Promise<GameMessageResponse> {
  rt.ticTacToeSessions.delete(chatJid);
  const [draw1] = await Promise.allSettled([
    rt.rewardService.awardTicTacToeDraw(chatJid, session.player1Jid, session.roundId, session.correlationId),
    rt.rewardService.awardTicTacToeDraw(chatJid, session.player2Jid, session.roundId, `${session.correlationId}-p2`),
  ]);
  const drawRes = draw1.status === "fulfilled" ? draw1.value : null;
  const drawMoney = drawRes ? drawRes.money : TICTACTOE_REWARD.DRAW_MONEY;
  const quotaNote =
    drawRes?.reason === "daily_cap" ? ["Info: Kuota hadiah harian salah satu pemain sudah penuh (20/20 menang)."] : [];
  const p1M = formatMention(session.player1Jid);
  const p2M = formatMention(session.player2Jid);

  return {
    text: [
      "Permainan berakhir seri.",
      `${p1M.tag} & ${p2M.tag} masing-masing dapat +${String(drawRes?.points ?? TICTACTOE_REWARD.DRAW_POINTS)} Poin, +${String(drawRes?.xp ?? TICTACTOE_REWARD.DRAW_XP)} XP & +${formatRupiah(drawMoney)}!`,
      ...quotaNote,
      "",
      formatBoard(session.board),
    ].join("\n"),
    mentions: [p1M.jid, p2M.jid],
  };
}

async function checkTicTacToeTimeout(
  rt: GameEngineRuntime,
  groupJid: string,
): Promise<GameMessageResponse | null> {
  const now = Date.now();
  const session = rt.ticTacToeSessions.get(groupJid);
  if (!session) return null;

  if (session.state === "waiting" && now - session.createdAt > WAITING_TTL_MS) {
    rt.ticTacToeSessions.delete(groupJid);
    return { text: "Tantangan tic tac toe sudah kedaluwarsa dan dibatalkan." };
  }

  if (session.state === "active" && now - session.lastMoveAt > MOVE_TTL_MS) {
    rt.ticTacToeSessions.delete(groupJid);
    const timedOutJid = session.currentTurn === "X" ? session.player1Jid : session.player2Jid;
    const winnerJid = session.currentTurn === "X" ? session.player2Jid : session.player1Jid;
    const toM = formatMention(timedOutJid);
    const winM = formatMention(winnerJid);

    if (session.board.filter((c) => c !== null).length < 5) {
      await rt.rewardService.recordTicTacToeTimeout(groupJid, timedOutJid, session.roundId, session.correlationId);
      return {
        text: [
          `${toM.tag} habis waktu. ${winM.tag} menang!`,
          "Permainan berakhir terlalu cepat (< 5 langkah) sehingga tidak memberikan hadiah.",
        ].join("\n"),
        mentions: [toM.jid, winM.jid],
      };
    }

    const [, winRes] = await Promise.allSettled([
      rt.rewardService.recordTicTacToeTimeout(groupJid, timedOutJid, session.roundId, session.correlationId),
      rt.rewardService.awardTicTacToeWin(groupJid, winnerJid, session.roundId, session.correlationId),
    ]);
    const rewardLine =
      winRes.status === "fulfilled" && winRes.value.capped
        ? "Kuota hadiah game harian pemenang sudah penuh."
        : `Pemenang mendapat +${String(winRes.status === "fulfilled" ? winRes.value.points : TICTACTOE_REWARD.WIN_POINTS)} Poin dan +${String(winRes.status === "fulfilled" ? winRes.value.xp : TICTACTOE_REWARD.WIN_XP)} XP.`;
    return {
      text: [
        `${toM.tag} habis waktu. ${winM.tag} menang!`,
        rewardLine,
      ].join("\n"),
      mentions: [toM.jid, winM.jid],
    };
  }

  return null;
}
