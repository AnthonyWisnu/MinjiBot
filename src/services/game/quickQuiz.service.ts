import { normalizeUserJid } from "../../utils/jid";
import { formatRupiah } from "../../utils/currency";
import { KeyedMutex } from "../../utils/keyedMutex";
import { generateCorrelationId, MemberEconomyService } from "../member/memberEconomy.service";
import type { GameWinInput, GameWinSettlement } from "../member/economy/gameRewardsEconomy";
import {
  drawQuickQuizQuestion,
  QUICK_QUIZ_LABELS,
  type QuickQuizKind,
  type QuickQuizQuestion,
} from "./quickQuizBank";

export interface QuickQuizSession {
  groupJid: string;
  kind: QuickQuizKind;
  question: QuickQuizQuestion;
  createdAt: number;
  expiresAt: number;
  messageId?: string;
}

export interface QuickQuizAnswerResult {
  matched: boolean;
  correct: boolean;
  text: string;
  mentions?: string[];
}

export const QUICK_QUIZ_TTL_MS = 5 * 60 * 1000;
export const QUICK_QUIZ_REWARD_MONEY = 7_000n;
export const QUICK_QUIZ_REWARD_POINTS = 5;
export const QUICK_QUIZ_REWARD_XP = 25;
const MAX_QUICK_QUIZ_ROOMS = 80;

interface QuickQuizEconomy {
  awardGameWinBundle?(input: GameWinInput): Promise<GameWinSettlement>;
  creditMoney(input: {
    groupJid: string;
    userJid: string;
    amount: bigint;
    type: "GAME_REWARD";
    scaleByLevel?: boolean;
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditXp(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
}

function normalizeAnswer(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export class QuickQuizService {
  private readonly sessions = new Map<string, QuickQuizSession>();
  private readonly submitMutex = new KeyedMutex();

  constructor(
    private readonly economy: QuickQuizEconomy = new MemberEconomyService(),
    private readonly drawer: (kind: QuickQuizKind, groupJid?: string) => QuickQuizQuestion = (
      kind,
      groupJid,
    ) => drawQuickQuizQuestion(kind, groupJid),
  ) {}

  getActiveSession(groupJid: string, nowMs = Date.now()): QuickQuizSession | null {
    this.sweepExpired(nowMs);
    return this.sessions.get(groupJid) ?? null;
  }

  setMessageId(groupJid: string, messageId: string): void {
    const s = this.sessions.get(groupJid);
    if (s) s.messageId = messageId;
  }

  clearCacheForSeasonReset(): void {
    this.sessions.clear();
  }

  startQuiz(
    groupJid: string,
    kind: QuickQuizKind,
    nowMs = Date.now(),
  ): { alreadyActive: boolean; session: QuickQuizSession; text: string } {
    this.sweepExpired(nowMs);
    const existing = this.sessions.get(groupJid);
    if (existing) {
      return {
        alreadyActive: true,
        session: existing,
        text: [
          `*[ ${QUICK_QUIZ_LABELS[existing.kind]} MASIH AKTIF ]*`,
          existing.question.prompt,
          "",
          `_Swipe/reply pesan ini untuk menjawab, atau ketik *.nyerah* / *.${existing.kind} skip*._`,
        ].join("\n"),
      };
    }

    if (this.sessions.size >= MAX_QUICK_QUIZ_ROOMS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest) this.sessions.delete(oldest);
    }

    const question = this.drawer(kind, groupJid);
    const session: QuickQuizSession = {
      groupJid,
      kind,
      question,
      createdAt: nowMs,
      expiresAt: nowMs + QUICK_QUIZ_TTL_MS,
    };
    this.sessions.set(groupJid, session);

    const text = [
      `*[ ${QUICK_QUIZ_LABELS[kind]} ]*`,
      question.prompt,
      "",
      `Hadiah standar: ${formatRupiah(QUICK_QUIZ_REWARD_MONEY)} + ${String(QUICK_QUIZ_REWARD_POINTS)} Poin + ${String(QUICK_QUIZ_REWARD_XP)} XP (kuota berhadiah 20 menang/hari WIB)`,
      "_Swipe/reply pesan ini langsung dengan jawabanmu._",
    ].join("\n");

    return { alreadyActive: false, session, text };
  }

  giveUp(groupJid: string, nowMs = Date.now()): { text: string } | null {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (!session) return null;
    this.sessions.delete(groupJid);
    return {
      text: [
        `*${QUICK_QUIZ_LABELS[session.kind]} SELESAI*`,
        `Jawaban yang benar: *${session.question.answers[0] ?? "-"}*`,
      ].join("\n"),
    };
  }

  async submitAnswer(
    groupJid: string,
    userJid: string,
    rawGuess: string,
    nowMs = Date.now(),
  ): Promise<QuickQuizAnswerResult> {
    return this.submitMutex.run(groupJid, async () => {
      this.sweepExpired(nowMs);
      const session = this.sessions.get(groupJid);
      if (!session) {
        return { matched: false, correct: false, text: "" };
      }

      const guess = normalizeAnswer(rawGuess);
      if (!guess) {
        return { matched: false, correct: false, text: "" };
      }

      const isCorrect = session.question.answers.some((ans) => normalizeAnswer(ans) === guess);
      if (!isCorrect) {
        return {
          matched: true,
          correct: false,
          text: "Belum tepat! Coba lagi atau ketik *.nyerah* jika menyerah.",
        };
      }

      this.sessions.delete(groupJid);
      const normUser = normalizeUserJid(userJid);
      const correlationId = generateCorrelationId();

      const settlement = this.economy.awardGameWinBundle
        ? await this.economy.awardGameWinBundle({
          groupJid, userJid: normUser, points: QUICK_QUIZ_REWARD_POINTS, xp: QUICK_QUIZ_REWARD_XP,
          money: QUICK_QUIZ_REWARD_MONEY, idempotencyKey: `quickquiz:${groupJid}:${String(session.createdAt)}:${normUser}`,
          correlationId, note: `quick_quiz_${session.kind}`, now: new Date(nowMs),
        })
        : null;
      if (!settlement) await Promise.all([
        this.economy.creditMoney({
          groupJid,
          userJid: normUser,
          amount: QUICK_QUIZ_REWARD_MONEY,
          type: "GAME_REWARD",
          scaleByLevel: true,
          correlationId,
          note: `quick_quiz_${session.kind}`,
        }),
        this.economy.creditPoints({
          groupJid,
          userJid: normUser,
          amount: QUICK_QUIZ_REWARD_POINTS,
          type: "GAME_REWARD",
          correlationId,
          note: `quick_quiz_${session.kind}`,
        }),
        this.economy.creditXp({
          groupJid,
          userJid: normUser,
          amount: QUICK_QUIZ_REWARD_XP,
          type: "GAME_REWARD",
          correlationId,
          note: `quick_quiz_${session.kind}`,
        }),
      ]);

      const tag = `@${normUser.split("@")[0] ?? normUser}`;
      const capNote =
        settlement?.reason === "daily_cap"
          ? ["Info: Kuota hadiah harian kamu sudah penuh (20/20 menang). Kamu tetap bisa bermain untuk seru-seruan dan peringkat .topmenang."]
          : settlement?.reason === "cooldown"
            ? ["Info: Hadiah ditahan karena cooldown hadiah game 15 detik."]
            : [];
      return {
        matched: true,
        correct: true,
        mentions: [normUser],
        text: [
          `*[ BENAR! ${QUICK_QUIZ_LABELS[session.kind]} ]*`,
          `Pemenang: ${tag}`,
          `Jawaban: *${session.question.answers[0] ?? rawGuess}*`,
          `Hadiah: ${formatRupiah(settlement?.money ?? QUICK_QUIZ_REWARD_MONEY)} + ${String(settlement?.points ?? QUICK_QUIZ_REWARD_POINTS)} Poin + ${String(settlement?.xp ?? QUICK_QUIZ_REWARD_XP)} XP`,
          ...capNote,
        ].join("\n"),
      };
    });
  }

  private sweepExpired(nowMs: number): void {
    for (const [k, s] of this.sessions.entries()) {
      if (s.expiresAt <= nowMs) this.sessions.delete(k);
    }
  }
}

export const quickQuizService = new QuickQuizService();
