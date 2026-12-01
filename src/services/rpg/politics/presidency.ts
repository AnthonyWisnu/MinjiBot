import { AppUserError } from "../../../errors/appUserError";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { formatRemainingDuration } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { BUDGET_COOLDOWN_MS, COUP_GROUP_COOLDOWN_MS } from "../cooldownCatalog";
import {
  ELECTION_EARLY_CLOSE_MIN_ELAPSED_MS,
  PRESIDENCY_TERM_MS,
  PRESIDENCY_INAUGURATION_XP,
} from "./politics.constants";
import type {
  GroupPresidency,
  ElectionFinalizeResult,
  PresidentStatusSnapshot,
} from "./politics.types";
import { summarizeElectionCandidates } from "./politics.rules";
import { ElectionVoting } from "./electionVoting";

export abstract class Presidency extends ElectionVoting {
  finalizeElection(
    groupJid: string,
    isPrivileged: boolean,
    now = new Date(),
    isSuperOwner = false,
  ) {
    return this.politicsMutex.run(groupJid, () =>
      this.finalizeElectionLocked(groupJid, isPrivileged, now, isSuperOwner),
    );
  }

  protected async finalizeElectionLocked(
    groupJid: string,
    isPrivileged: boolean,
    now: Date = new Date(),
    isSuperOwner = false,
  ): Promise<ElectionFinalizeResult> {
    await this.hydratePoliticsState(groupJid);
    const nowMs = now.getTime();
    const session = this.elections.get(groupJid);
    if (!session) {
      throw new AppUserError("Tidak ada sesi Pemilu yang sedang berlangsung di grup ini.");
    }
    if (nowMs < session.endsAt && !isPrivileged) {
      throw new AppUserError(
        `Pemilu masih berlangsung (${formatRemainingDuration(session.endsAt - nowMs)} lagi). Hanya Admin/Owner yang dapat melantik lebih awal.`,
      );
    }
    if (nowMs < session.endsAt && !isSuperOwner) {
      const elapsedMs = Math.max(0, nowMs - session.startedAt);
      if (elapsedMs < ELECTION_EARLY_CLOSE_MIN_ELAPSED_MS) {
        throw new AppUserError(
          `Pemilu baru bisa ditutup lebih awal setelah berjalan minimal 6 jam (sisa ${formatRemainingDuration(ELECTION_EARLY_CLOSE_MIN_ELAPSED_MS - elapsedMs)}).`,
        );
      }
    }

    const ranking = summarizeElectionCandidates(session);
    const totalVotes = session.votes.size;
    const minimumVoters = 3;
    if (totalVotes < minimumVoters && nowMs < session.endsAt) {
      throw new AppUserError(`Pelantikan memerlukan minimal ${String(minimumVoters)} pemilih.`);
    }

    const winner = totalVotes >= minimumVoters ? ranking[0] : undefined;
    if (!winner) {
      await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        this.elections.delete(groupJid);
        await this.persistPoliticsState(groupJid, nowMs, tx);
      });
      return {
        winnerJid: null,
        winnerSlogan: "",
        winnerVotes: 0,
        totalVotes,
        termEndsAt: 0,
        xpAwarded: 0,
        ranking,
      };
    }

    const correlationId = generateCorrelationId();
    const presidency: GroupPresidency = {
      groupJid,
      presidentJid: winner.userJid,
      slogan: winner.slogan,
      electedAt: nowMs,
      termEndsAt: nowMs + PRESIDENCY_TERM_MS,
      totalDistributed: 0n,
      lastBudgetAt: 0,
      coupsRepelled: 0,
      viaCoup: false,
    };
    await this.db.$transaction(async (tx) => {
      await this.lockPoliticsInTx(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, winner.userJid);
      await this.grantXpInTx(
        tx,
        groupJid,
        winner.userJid,
        PRESIDENCY_INAUGURATION_XP,
        "presiden_dilantik",
        correlationId,
      );
      this.elections.delete(groupJid);
      this.presidencies.set(groupJid, presidency);
      await this.persistPoliticsState(groupJid, nowMs, tx);
    });

    return {
      winnerJid: winner.userJid,
      winnerSlogan: winner.slogan,
      winnerVotes: winner.votes,
      totalVotes,
      termEndsAt: presidency.termEndsAt,
      xpAwarded: PRESIDENCY_INAUGURATION_XP,
      ranking,
    };
  }

  async getPresidentStatus(
    groupJid: string,
    now: Date = new Date(),
  ): Promise<PresidentStatusSnapshot> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const hadPresident = this.presidencies.has(groupJid);
      const nowMs = now.getTime();
      const president = this.getActivePresident(groupJid, now);
      if (hadPresident && !president) {
        await this.persistPoliticsState(groupJid);
      }
      const treasuryBalance = await this.getTreasuryBalance(groupJid);
      const election = this.elections.get(groupJid);
      const electionRemainingMs = election && election.endsAt > nowMs ? election.endsAt - nowMs : 0;

      let budgetCooldownMs = 0;
      if (president && president.lastBudgetAt > 0) {
        const elapsed = nowMs - president.lastBudgetAt;
        budgetCooldownMs = elapsed >= BUDGET_COOLDOWN_MS ? 0 : BUDGET_COOLDOWN_MS - elapsed;
      }

      const lastCoup = this.coupCooldowns.get(groupJid) ?? 0;
      const coupCooldownMs =
        lastCoup > 0 && nowMs - lastCoup < COUP_GROUP_COOLDOWN_MS
          ? COUP_GROUP_COOLDOWN_MS - (nowMs - lastCoup)
          : 0;

      return {
        president,
        termRemainingMs: president ? Math.max(0, president.termEndsAt - nowMs) : 0,
        budgetCooldownMs,
        coupCooldownMs,
        treasuryBalance,
        hasActiveElection: Boolean(election),
        electionRemainingMs,
      };
    });
  }
}
