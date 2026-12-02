import { AppUserError } from "../../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { formatRupiah } from "../../../utils/currency";
import { KeyedMutex } from "../../../utils/keyedMutex";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import { CASINO_MIN_BET, CASINO_MAX_BET } from "./casino.constants";
import type { BlackjackCard, BlackjackSession, HiLowSession, SuitChallenge } from "./casino.types";
import type { CasinoProfileStore, CasinoTxStore, CasinoDb } from "./casino.ports";
import { RANKS, SUITS } from "./casinoRules";

export abstract class CasinoState {
  protected readonly bjSessions = new Map<string, BlackjackSession>();

  protected readonly hilowSessions = new Map<string, HiLowSession>();

  protected readonly suitChallenges = new Map<string, SuitChallenge>();

  protected readonly pendingRefunds = new Set<Promise<void>>();

  protected readonly sessionMutex = new KeyedMutex();

  constructor(
    protected readonly profileRepo: CasinoProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: CasinoTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: CasinoDb = prisma,
  ) {}

  protected drawCard(): BlackjackCard {
    const r = RANKS[this.random.intBetween(0, RANKS.length - 1)] ?? { rank: "A", value: 11 };
    const s = SUITS[this.random.intBetween(0, SUITS.length - 1)] ?? "Sekop";
    return { rank: r.rank, suit: s, value: r.value };
  }

  protected validateBet(bet: bigint): void {
    if (bet < CASINO_MIN_BET || bet > CASINO_MAX_BET) {
      throw new AppUserError(
        `Taruhan harus antara ${formatRupiah(CASINO_MIN_BET)} sampai ${formatRupiah(CASINO_MAX_BET)}.`,
      );
    }
  }

  async flushPendingRefunds(): Promise<void> {
    if (this.pendingRefunds.size === 0) return;
    await Promise.allSettled([...this.pendingRefunds]);
  }

  clearCacheForSeasonReset(): void {
    this.bjSessions.clear();
    this.hilowSessions.clear();
    this.suitChallenges.clear();
    this.pendingRefunds.clear();
  }

  protected abstract sweep(nowMs: number): void;
}
