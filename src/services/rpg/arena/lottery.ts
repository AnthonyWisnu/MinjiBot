import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockTenantRow } from "../../../repositories/economyLocks.repository";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  MAX_SAFE_MONEY_BIGINT,
  minBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { reserveCasinoXp } from "../../game/casino/casinoXp.policy";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { parseRpgState, serializeRpgState } from "../rpgState";
import {
  LOTTERY_BASE_SEED_POOL,
  LOTTERY_DRAW_COOLDOWN_MS,
  LOTTERY_MAX_TICKETS_PER_USER,
  LOTTERY_TICKET_PRICE,
} from "./arena.constants";
import type {
  GroupLotteryState,
  LotteryBuyResult,
  LotteryDrawResult,
  LotteryTicketEntry,
} from "./arena.types";
import { newLottery } from "./lotteryState";
import { MemberTreats } from "./memberTreats";

const LOTTERY_MIN_UNIQUE_PARTICIPANTS = 5;
const LOTTERY_CONSOLATION_MAX_DISTANCE = 2;

export abstract class Lottery extends MemberTreats {
  // ======================== 2. LOTERE JACKPOT GRUP ========================

  getLotteryOverview(groupJid: string): GroupLotteryState {
    const state = this.lotteries.get(groupJid) ?? newLottery(groupJid);
    return {
      ...state,
      tickets: [...state.tickets],
      lastWinners: [...state.lastWinners],
    };
  }

  async loadLotteryOverview(groupJid: string): Promise<GroupLotteryState> {
    await this.hydrateLotteryState(groupJid);
    return this.getLotteryOverview(groupJid);
  }

  async buyLotteryTicket(
    groupJid: string,
    userJid: string,
    ticketNumber: number,
    nowMs = Date.now(),
  ): Promise<LotteryBuyResult> {
    if (!Number.isInteger(ticketNumber) || ticketNumber < 0 || ticketNumber > 99) {
      throw new AppUserError(
        "Pilih nomor lotere 2 digit antara *00* sampai *99*! Contoh: .belitiket 42",
      );
    }

    const normUser = normalizeUserJid(userJid);
    return this.transactLottery(groupJid, async (tx, lottery) => {
      const myTickets = lottery.tickets.filter((t) => t.userJid === normUser);

      if (myTickets.length >= LOTTERY_MAX_TICKETS_PER_USER) {
        throw new AppUserError(
          `Kamu sudah membeli maksimal ${String(LOTTERY_MAX_TICKETS_PER_USER)} tiket di ronde #${String(lottery.roundNumber)}. Tunggu hasil *.undilotere*!`,
        );
      }
      if (myTickets.some((t) => t.number === ticketNumber)) {
        throw new AppUserError(
          `Kamu sudah memiliki tiket nomor *${String(ticketNumber).padStart(2, "0")}* di ronde ini.`,
        );
      }

      const correlationId = generateCorrelationId();
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const buyerState = assertEligibleForP2pEconomy(profile, nowMs);
      assertPlayerFree(buyerState, nowMs, "membeli tiket lotere");
      if (profile.moneyBalance < LOTTERY_TICKET_PRICE) {
        throw new AppUserError(
          `Harga 1 tiket lotere ${formatRupiah(LOTTERY_TICKET_PRICE)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: LOTTERY_TICKET_PRICE } },
        data: { moneyBalance: { decrement: LOTTERY_TICKET_PRICE } },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup membeli tiket lotere.");
      }

      const saved = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -LOTTERY_TICKET_PRICE,
          balanceBefore: profile.moneyBalance,
          balanceAfter: saved.moneyBalance,
          correlationId,
          note: `lotere_r${String(lottery.roundNumber)}_n${String(ticketNumber).padStart(2, "0")}`,
        },
        tx,
      );

      const treasuryRake = LOTTERY_TICKET_PRICE / 10n;
      const poolShare = LOTTERY_TICKET_PRICE - treasuryRake;
      if (treasuryRake > 0n) {
        await creditTreasuryInTx(tx, groupJid, treasuryRake);
      }

      // Reset placeholder pool ronde #1 sebelum tiket pertama dibeli agar tidak cetak uang tanpa seed riil
      if (!lottery.seedFunded && lottery.roundNumber === 1 && lottery.tickets.length === 0) {
        lottery.jackpotPool = 0n;
      }

      lottery.tickets.push({ userJid: normUser, number: ticketNumber });
      lottery.jackpotPool = minBigInt(MAX_SAFE_MONEY_BIGINT, lottery.jackpotPool + poolShare);
      return {
        roundNumber: lottery.roundNumber,
        number: ticketNumber,
        pricePaid: LOTTERY_TICKET_PRICE,
        jackpotPool: lottery.jackpotPool,
        userTicketCount: myTickets.length + 1,
        totalTickets: lottery.tickets.length,
        currentMoney: saved.moneyBalance,
      };
    });
  }

  async drawLottery(
    groupJid: string,
    actorJid: string,
    isAdminOrOwner: boolean,
    nowMs = Date.now(),
  ): Promise<LotteryDrawResult> {
    return this.transactLottery(groupJid, async (tx, lottery) => {
      const normActor = normalizeUserJid(actorJid);
      const lastDrawn = lottery.lastDrawnAt ?? 0;
      if (lastDrawn > 0 && nowMs - lastDrawn < LOTTERY_DRAW_COOLDOWN_MS) {
        const rem = LOTTERY_DRAW_COOLDOWN_MS - (nowMs - lastDrawn);
        throw new AppUserError(
          `Lotere baru saja diundi! Undian berikutnya tersedia dalam *${formatRemainingDuration(rem)}*.`,
        );
      }

      const uniqueBuyers = new Set(lottery.tickets.map((t) => t.userJid)).size;
      if (uniqueBuyers < LOTTERY_MIN_UNIQUE_PARTICIPANTS) {
        throw new AppUserError(
          `Minimal harus ada ${String(LOTTERY_MIN_UNIQUE_PARTICIPANTS)} peserta berbeda yang membeli tiket sebelum *.undilotere* dijalankan (saat ini: ${String(uniqueBuyers)} peserta).`,
        );
      }

      const actorBought = lottery.tickets.some((t) => t.userJid === normActor);
      if (!isAdminOrOwner && !actorBought) {
        throw new AppUserError(
          "Hanya peserta yang sudah beli tiket atau Admin grup yang bisa mengundi lotere!",
        );
      }

      const roundNumber = lottery.roundNumber;
      const ticketsSnapshot = [...lottery.tickets];
      // Subsidi seed Kas Negara hanya proporsional maks 25% dari pool tiket ronde ini (cap LOTTERY_BASE_SEED_POOL)
      const roundTicketPool =
        BigInt(ticketsSnapshot.length) * (LOTTERY_TICKET_PRICE - LOTTERY_TICKET_PRICE / 10n);
      let pool = lottery.jackpotPool;
      let seedFundedThisRound = lottery.seedFunded ?? false;
      if (!seedFundedThisRound && tx.tenantGroup && roundTicketPool > 0n) {
        await lockTenantRow(tx, groupJid);
        const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
        const maxPropSeed = minBigInt(LOTTERY_BASE_SEED_POOL, roundTicketPool / 4n);
        const seedDebit = tenant ? minBigInt(tenant.treasuryBalance, maxPropSeed) : 0n;
        if (tenant && seedDebit > 0n) {
          await tx.tenantGroup.update({
            where: { groupJid },
            data: { treasuryBalance: tenant.treasuryBalance - seedDebit },
          });
          pool = minBigInt(MAX_SAFE_MONEY_BIGINT, pool + seedDebit);
        }
        seedFundedThisRound = true;
      }

      const winningNumber = this.random.intBetween(0, 99);

      const exactMatches = ticketsSnapshot.filter((t) => t.number === winningNumber);
      let outcome: "jackpot" | "consolation" | "rollover" = "rollover";
      let matchedEntries: LotteryTicketEntry[] = [];
      let payoutPool = 0n;
      let nextPool = pool;
      let nextSeedFunded = seedFundedThisRound;
      let xpReward = 0;

      if (exactMatches.length > 0) {
        outcome = "jackpot";
        matchedEntries = exactMatches;
        payoutPool = pool;
        nextPool = 0n;
        nextSeedFunded = false;
        xpReward = applyGroupXpEvent(groupJid, 60, nowMs);
      } else {
        let minDist = 100;
        for (const t of ticketsSnapshot) {
          const dist = Math.abs(t.number - winningNumber);
          if (dist < minDist) minDist = dist;
        }
        if (minDist <= LOTTERY_CONSOLATION_MAX_DISTANCE) {
          outcome = "consolation";
          matchedEntries = ticketsSnapshot.filter(
            (t) => Math.abs(t.number - winningNumber) === minDist,
          );
          payoutPool = pool / 4n;
          nextPool = pool - payoutPool;
          xpReward = applyGroupXpEvent(groupJid, 24, nowMs);
        }
      }

      const winners: { userJid: string; ticketNumber: number; payout: bigint }[] = [];
      let totalPaid = 0n;

      if (matchedEntries.length > 0 && payoutPool > 0n) {
        const shareEach = payoutPool / BigInt(matchedEntries.length);
        const correlationId = generateCorrelationId();

        await lockMemberProfilesInTx(tx, groupJid, ...matchedEntries.map(({ userJid }) => userJid));
        for (const entry of matchedEntries) {
          const prof = await this.profileRepo.findOrCreate(groupJid, entry.userJid, tx);
          const credit = clampMoneyCredit(prof.moneyBalance, shareEach);
          const casinoXp = reserveCasinoXp(parseRpgState(prof.rpgState), xpReward, nowMs);
          const appliedXp = casinoXp.xp;
          const updated = await tx.groupMemberProfile.update({
            where: { id: prof.id },
            data: {
              moneyBalance: { increment: credit },
              totalMoneyEarned: { increment: credit },
              experience: { increment: appliedXp },
              rpgState: serializeRpgState(casinoXp.nextState),
            },
          });
          await this.txRepo.create(
            {
              profileId: prof.id,
              groupJid,
              userJid: entry.userJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.GAME_REWARD,
              amount: credit,
              balanceBefore: prof.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: `lotere_${outcome}_r${String(roundNumber)}`,
            },
            tx,
          );
          await applyIncomePolicyInTx({
            tx,
            profile: updated,
            grossIncome: credit,
            correlationId,
            txRepo: this.txRepo,
            now: new Date(nowMs),
          });
          winners.push({ userJid: entry.userJid, ticketNumber: entry.number, payout: credit });
          totalPaid += credit;
        }
      }

      lottery.roundNumber += 1;
      lottery.tickets = [];
      lottery.jackpotPool = nextPool;
      lottery.seedFunded = nextSeedFunded;
      lottery.lastDrawnAt = nowMs;
      lottery.lastWinningNumber = winningNumber;
      lottery.lastWinners = winners.map((w) => w.userJid);
      lottery.lastPayoutEach = winners[0]?.payout ?? 0n;
      lottery.lastOutcome = outcome;
      return {
        roundNumber,
        winningNumber,
        outcome,
        winners,
        totalPaid,
        nextJackpotPool: nextPool,
        xpGained: xpReward,
      };
    });
  }
}
