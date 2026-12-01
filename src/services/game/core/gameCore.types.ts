import type { CommandContext } from "../../../types/command";
import type { BomState } from "../bomEngine";
import type { KatlaBankData, Question, QuizBankData, ShuffleDeckManager } from "../gameBank";
import type { GameRewardService } from "../gameReward.service";
import type { KatlaState } from "../katlaEngine";

export type QuizType =
  | "kuis"
  | "family100"
  | "tebakkata"
  | "tebakemoji"
  | "tebakangka"
  | "mtk"
  | "katla"
  | "caklontong"
  | "bom";

export type TicTacToeCell = "X" | "O" | null;

export interface GameMessageResponse {
  text: string;
  mentions?: string[];
}

export type BankQuizOverride = Partial<
  Record<
    "kuis" | "family100" | "tebakkata" | "tebakemoji" | "caklontong",
    (Question | { prompt: string; answers: string[]; reason?: string })[]
  >
>;

export interface QuizSession {
  type: QuizType;
  groupJid: string;
  startedBy: string;
  question: Question;
  answered: Set<string>;
  createdAt: number;
  roundId: string;
  correlationId: string;
  attemptsByUser: Map<string, number>;
  wrongParticipants: Set<string>;
  family100EarnedByUser: Map<string, { points: number; xp: number }>;
  family100AnswererByAnswer: Map<string, string>;
  clueCount: number;
  revealedCluePositions: Set<number>;
  numberTarget?: number;
  numberMax?: number;
  katlaState?: KatlaState;
  bomState?: BomState;
  messageId?: string;
}

export interface TicTacToeSession {
  groupJid: string;
  player1Jid: string;
  player2Jid: string;
  currentTurn: "X" | "O";
  board: TicTacToeCell[];
  createdAt: number;
  lastMoveAt: number;
  roundId: string;
  correlationId: string;
  state: "waiting" | "active";
  messageId?: string;
}

export interface GameEngineRuntime {
  quizSessions: Map<string, QuizSession>;
  ticTacToeSessions: Map<string, TicTacToeSession>;
  inFlightResolutions: Set<string>;
  deckManager: ShuffleDeckManager;
  quizBank: QuizBankData;
  katlaValidSet: ReadonlySet<string>;
  rewardService: GameRewardService;
  randomInt: (min: number, max: number) => number;
  cleanupExpired: (groupJid: string) => void;
  assertGroup: (context: CommandContext) => void;
}

export type { KatlaBankData };

export const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

export const SESSION_TTL_MS = 10 * 60 * 1000;
export const WAITING_TTL_MS = 5 * 60 * 1000;
export const MOVE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_TEBAKANGKA_MAX = 100;
export const MAX_QUIZ_CLUES = 2;
