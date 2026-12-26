import { AppUserError } from "../../errors/appUserError";
import type { CommandContext } from "../../types/command";
import {
  type BankQuizOverride,
  type GameEngineRuntime,
  type GameMessageResponse,
  type KatlaBankData,
  MOVE_TTL_MS,
  type QuizSession,
  type QuizType,
  SESSION_TTL_MS,
  type TicTacToeSession,
  WAITING_TTL_MS,
} from "./core/gameCore.types";
import { defaultRandomInt } from "./core/gameFormatters.helper";
import { resolveQuizClue } from "./core/quizClue.helper";
import { answerQuizEngine, startOrAnswerQuizEngine } from "./core/quizSession.engine";
import { surrenderActiveSession } from "./core/surrender.engine";
import { playTicTacToeEngine } from "./core/ticTacToe.engine";
import {
  type QuizBankData,
  ShuffleDeckManager,
  loadDefaultQuizBank,
  normalizeFamily100Question,
} from "./gameBank";
import { resolveDefaultDeckPersistPath } from "./bank/mathAndDeck.helper";
import { type GameRewardService, gameRewardService } from "./gameReward.service";
import { identityResolverService } from "../identity/identityResolver.service";

export type { BankQuizOverride, GameMessageResponse, QuizType } from "./core/gameCore.types";

const DEFAULT_BANK = loadDefaultQuizBank();

export class GameService {
  private readonly quizSessions = new Map<string, QuizSession>();
  private readonly ticTacToeSessions = new Map<string, TicTacToeSession>();
  private readonly inFlightResolutions = new Set<string>();
  private readonly deckManager: ShuffleDeckManager;
  private readonly quizBank: QuizBankData;
  private readonly katlaValidSet: ReadonlySet<string>;
  private lastSweepAt = 0;
  private readonly runtime: GameEngineRuntime;

  constructor(
    private readonly rewardService: GameRewardService = gameRewardService,
    private readonly randomInt: (min: number, max: number) => number = defaultRandomInt,
    quizBankOverride?: BankQuizOverride,
    katlaBankOverride?: KatlaBankData,
    deckManager?: ShuffleDeckManager,
  ) {
    this.deckManager = deckManager ?? new ShuffleDeckManager(resolveDefaultDeckPersistPath("game-decks.json"));
    this.quizBank = {
      kuis: quizBankOverride?.kuis ?? DEFAULT_BANK.kuis,
      family100: quizBankOverride?.family100
        ? quizBankOverride.family100.map((q) => normalizeFamily100Question(q))
        : DEFAULT_BANK.family100,
      tebakkata: quizBankOverride?.tebakkata ?? DEFAULT_BANK.tebakkata,
      tebakemoji: quizBankOverride?.tebakemoji ?? DEFAULT_BANK.tebakemoji,
      caklontong: quizBankOverride?.caklontong ?? DEFAULT_BANK.caklontong,
      katla: katlaBankOverride ?? DEFAULT_BANK.katla,
    };

    this.katlaValidSet = new Set(
      [...this.quizBank.katla.targets, ...this.quizBank.katla.validWords].map((w) =>
        w.trim().toLowerCase(),
      ),
    );

    this.runtime = {
      quizSessions: this.quizSessions,
      ticTacToeSessions: this.ticTacToeSessions,
      inFlightResolutions: this.inFlightResolutions,
      deckManager: this.deckManager,
      quizBank: this.quizBank,
      katlaValidSet: this.katlaValidSet,
      rewardService: this.rewardService,
      randomInt: this.randomInt,
      cleanupExpired: (groupJid) => {
        this.cleanupExpired(groupJid);
      },
      assertGroup: (context) => {
        this.assertGroup(context);
      },
    };
  }

  async startOrAnswerQuiz(context: CommandContext, type: QuizType): Promise<string> {
    return (await this.startOrAnswerQuizRich(context, type)).text;
  }

  async startOrAnswerQuizRich(
    context: CommandContext,
    type: QuizType,
  ): Promise<GameMessageResponse> {
    const resolvedContext = await this.withCanonicalGroupSender(context);
    return startOrAnswerQuizEngine(this.runtime, resolvedContext, type);
  }

  getClue(context: CommandContext): GameMessageResponse {
    this.assertGroup(context);
    this.cleanupExpired(context.chatJid);
    const session = this.quizSessions.get(context.chatJid);
    if (!session) return { text: "Belum ada game aktif di grup ini untuk dikasih petunjuk." };
    return resolveQuizClue(session);
  }

  async surrender(context: CommandContext): Promise<string> {
    return (await this.surrenderRich(context)).text;
  }

  async surrenderRich(context: CommandContext): Promise<GameMessageResponse> {
    return surrenderActiveSession(this.runtime, context);
  }

  async playTicTacToe(context: CommandContext): Promise<string> {
    return (await this.playTicTacToeRich(context)).text;
  }

  async playTicTacToeRich(context: CommandContext): Promise<GameMessageResponse> {
    const resolvedContext = await this.withCanonicalGroupSender(context);
    return playTicTacToeEngine(this.runtime, resolvedContext);
  }

  hasActiveQuiz(groupJid: string): boolean {
    this.cleanupExpired(groupJid);
    return this.quizSessions.has(groupJid);
  }

  getActiveQuiz(groupJid: string): QuizSession | undefined {
    this.cleanupExpired(groupJid);
    return this.quizSessions.get(groupJid);
  }

  setQuizMessageId(groupJid: string, messageId: string): void {
    const session = this.quizSessions.get(groupJid);
    if (session) session.messageId = messageId;
  }

  getActiveTicTacToe(groupJid: string): TicTacToeSession | undefined {
    return this.ticTacToeSessions.get(groupJid);
  }

  setTicTacToeMessageId(groupJid: string, messageId: string): void {
    const session = this.ticTacToeSessions.get(groupJid);
    if (session) session.messageId = messageId;
  }

  async answerQuizFromDirectText(context: CommandContext, answerText: string): Promise<string | null> {
    return (await this.answerQuizFromDirectTextRich(context, answerText))?.text ?? null;
  }

  async answerQuizFromDirectTextRich(
    context: CommandContext,
    answerText: string,
  ): Promise<GameMessageResponse | null> {
    this.cleanupExpired(context.chatJid);
    const session = this.quizSessions.get(context.chatJid);
    if (!session) return null;
    const resolvedContext = await this.withCanonicalGroupSender(context);
    return answerQuizEngine(this.runtime, resolvedContext, session.type, answerText);
  }

  private async withCanonicalGroupSender(context: CommandContext): Promise<CommandContext> {
    const socket = context.socket as unknown as { groupMetadata?: unknown } | undefined;
    if (!context.isGroup || !socket) return context;
    const canonical = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.senderUserJid,
      context.senderAltJids,
    );
    if (!canonical || canonical === context.senderUserJid.trim().toLowerCase()) return context;
    return {
      ...context,
      senderAltJids: [...new Set([context.senderUserJid, ...context.senderAltJids])],
      senderUserJid: canonical,
    };
  }

  sweepExpiredSessions(): void {
    const now = Date.now();
    for (const [groupJid, quiz] of this.quizSessions.entries()) {
      if (now - quiz.createdAt > SESSION_TTL_MS) this.quizSessions.delete(groupJid);
    }

    for (const [groupJid, ttt] of this.ticTacToeSessions.entries()) {
      const ttl = ttt.state === "waiting" ? WAITING_TTL_MS : MOVE_TTL_MS;
      const lastActivity = ttt.state === "waiting" ? ttt.createdAt : ttt.lastMoveAt;
      if (now - lastActivity > ttl * 2) this.ticTacToeSessions.delete(groupJid);
    }
  }

  clearCacheForSeasonReset(): void {
    this.quizSessions.clear();
    this.ticTacToeSessions.clear();
  }

  private cleanupExpired(groupJid: string): void {
    const now = Date.now();
    if (now - this.lastSweepAt > 60_000) {
      this.lastSweepAt = now;
      this.sweepExpiredSessions();
    }
    const quiz = this.quizSessions.get(groupJid);
    if (quiz && now - quiz.createdAt > SESSION_TTL_MS) this.quizSessions.delete(groupJid);
  }

  private assertGroup(context: CommandContext): void {
    if (!context.isGroup) throw new AppUserError("Permainan ini hanya bisa dimainkan di grup aktif.");
  }
}

export const gameService = new GameService();
