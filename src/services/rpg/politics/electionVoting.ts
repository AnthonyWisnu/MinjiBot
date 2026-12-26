import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertAccountMinAge } from "../economy/p2pSecurity.guard";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { parseRpgState } from "../rpgState";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  ELECTION_DURATION_MS,
  ELECTION_MAX_CANDIDATES,
  CANDIDATE_MIN_LEVEL,
  CANDIDATE_REGISTRATION_FEE,
  VOTE_MIN_LEVEL,
  VOTE_PARTICIPATION_XP,
} from "./politics.constants";
import type {
  ElectionCandidate,
  GroupElectionSession,
  ElectionInspectResult,
  RegisterCandidateResult,
  CastVoteResult,
} from "./politics.types";
import { summarizeElectionCandidates } from "./politics.rules";
import { PoliticsState } from "./politicsState";

export abstract class ElectionVoting extends PoliticsState {
  // ==================== 1. PEMILU & PRESIDEN GRUP ====================

  async inspectOrStartElection(
    groupJid: string,
    actorJid: string,
    now: Date = new Date(),
  ): Promise<ElectionInspectResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const nowMs = now.getTime();
      const activeElection = this.elections.get(groupJid);

      if (activeElection) {
        if (nowMs >= activeElection.endsAt) {
          const fin = await this.finalizeElectionLocked(groupJid, true, now);
          return {
            mode: "auto_finalized",
            remainingMs: 0,
            totalVotes: fin.totalVotes,
            candidates: fin.ranking,
            president: this.getActivePresident(groupJid, now),
            winnerJid: fin.winnerJid,
            winnerVotes: fin.winnerVotes,
            winnerXpBonus: fin.xpAwarded,
          };
        }

        return {
          mode: "active",
          remainingMs: activeElection.endsAt - nowMs,
          totalVotes: activeElection.votes.size,
          candidates: summarizeElectionCandidates(activeElection),
          president: this.getActivePresident(groupJid, now),
          winnerJid: null,
          winnerVotes: 0,
          winnerXpBonus: 0,
        };
      }

      const activePres = this.getActivePresident(groupJid, now);
      if (activePres) {
        return {
          mode: "president_serving",
          remainingMs: activePres.termEndsAt - nowMs,
          totalVotes: 0,
          candidates: [],
          president: activePres,
          winnerJid: activePres.presidentJid,
          winnerVotes: 0,
          winnerXpBonus: 0,
        };
      }

      const session: GroupElectionSession = {
        groupJid,
        startedByJid: normalizeUserJid(actorJid),
        startedAt: nowMs,
        endsAt: nowMs + ELECTION_DURATION_MS,
        candidates: [],
        votes: new Map<string, string>(),
      };
      await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        this.elections.set(groupJid, session);
        await this.persistPoliticsState(groupJid, nowMs, tx);
      });

      return {
        mode: "started",
        remainingMs: ELECTION_DURATION_MS,
        totalVotes: 0,
        candidates: [],
        president: null,
        winnerJid: null,
        winnerVotes: 0,
        winnerXpBonus: 0,
      };
    });
  }

  async registerCandidate(
    groupJid: string,
    userJid: string,
    rawSlogan?: string,
    now: Date = new Date(),
  ): Promise<RegisterCandidateResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const normUser = normalizeUserJid(userJid);
      const nowMs = now.getTime();
      const session = this.elections.get(groupJid);
      if (!session) {
        throw new AppUserError(
          "Belum ada Pemilu aktif di grup ini. Ketik *.pemilu* untuk membuka kotak suara!",
        );
      }
      if (nowMs >= session.endsAt) {
        throw new AppUserError(
          "Masa pemungutan suara Pemilu sudah berakhir! Ketik *.pemilu* untuk melantik pemenang.",
        );
      }
      if (session.candidates.some((c) => c.userJid === normUser)) {
        throw new AppUserError("Kamu sudah terdaftar sebagai calon Presiden pada Pemilu ini.");
      }
      if (session.candidates.length >= ELECTION_MAX_CANDIDATES) {
        throw new AppUserError(
          `Kuota calon Presiden sudah penuh (maksimal ${String(ELECTION_MAX_CANDIDATES)} kandidat).`,
        );
      }

      const cleanedSlogan = (rawSlogan ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
      const slogan =
        cleanedSlogan.length > 0 ? cleanedSlogan : "Membangun grup lebih sejahtera & anti-sider!";
      const correlationId = generateCorrelationId();

      const txResult = await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normUser);
        const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
        assertPlayerFree(parseRpgState(profile.rpgState), nowMs, "mendaftar sebagai calon Presiden");
        const playerLevel = resolveEffectiveLevel(profile);
        if (playerLevel < CANDIDATE_MIN_LEVEL) {
          throw new AppUserError(
            `Syarat daftar calon Presiden minimal Level ${String(CANDIDATE_MIN_LEVEL)} (levelmu saat ini Lv.${String(playerLevel)}).`,
          );
        }
        if (profile.moneyBalance < CANDIDATE_REGISTRATION_FEE) {
          throw new AppUserError(
            `Biaya pendaftaran calon Presiden adalah ${formatRupiah(CANDIDATE_REGISTRATION_FEE)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
          );
        }

        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: CANDIDATE_REGISTRATION_FEE } },
          data: { moneyBalance: { decrement: CANDIDATE_REGISTRATION_FEE } },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Saldo dompet tidak cukup untuk biaya pendaftaran calon Presiden.");
        }

        const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -CANDIDATE_REGISTRATION_FEE,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: "pemilu_daftar_calon",
          },
          tx,
        );

        const treasuryBalance = await this.creditTreasuryInTx(
          tx,
          groupJid,
          CANDIDATE_REGISTRATION_FEE,
        );
        session.candidates.push({
          userJid: normUser,
          slogan,
          registeredAt: nowMs,
        });
        await this.persistPoliticsState(groupJid, nowMs, tx);
        return { currentMoney: updated.moneyBalance, treasuryBalance };
      });

      return {
        candidateJid: normUser,
        slogan,
        feePaid: CANDIDATE_REGISTRATION_FEE,
        candidateNumber: session.candidates.length,
        totalCandidates: session.candidates.length,
        currentMoney: txResult.currentMoney,
        treasuryBalance: txResult.treasuryBalance,
      };
    });
  }

  async castVote(
    groupJid: string,
    voterJid: string,
    targetCandidateJidOrNumber: string | number,
    now: Date = new Date(),
  ): Promise<CastVoteResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const normVoter = normalizeUserJid(voterJid);
      const nowMs = now.getTime();
      const session = this.elections.get(groupJid);
      if (!session) {
        throw new AppUserError("Belum ada Pemilu aktif di grup ini. Ketik *.pemilu* untuk memulai!");
      }
      if (nowMs >= session.endsAt) {
        throw new AppUserError(
          "Masa pemungutan suara sudah selesai. Ketik *.pemilu* untuk melantik pemenang.",
        );
      }
      if (session.candidates.length === 0) {
        throw new AppUserError(
          "Belum ada calon yang mendaftar. Daftar dulu pakai *.daftarcalon <slogan>*!",
        );
      }
      if (session.votes.has(normVoter)) {
        throw new AppUserError(
          "Kamu sudah menggunakan hak suaramu di Pemilu ini (1 orang = 1 suara).",
        );
      }

      let candidate: ElectionCandidate | undefined;
      if (typeof targetCandidateJidOrNumber === "number") {
        candidate = session.candidates[targetCandidateJidOrNumber - 1];
      } else {
        const normTarget = normalizeUserJid(targetCandidateJidOrNumber);
        candidate = session.candidates.find((c) => c.userJid === normTarget);
      }

      if (!candidate) {
        throw new AppUserError(
          "Target belum terdaftar sebagai calon Presiden. Cek nomor/daftar kandidat di *.pemilu*.",
        );
      }
      if (candidate.userJid === normVoter) {
        throw new AppUserError("Calon Presiden tidak boleh memilih dirinya sendiri di Pemilu.");
      }

      const correlationId = generateCorrelationId();
      await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normVoter);
        const voterProfile = await this.profileRepo.findOrCreate(groupJid, normVoter, tx);
        assertAccountMinAge(voterProfile, nowMs);
        const voterLevel = resolveEffectiveLevel(voterProfile);
        if (voterLevel < VOTE_MIN_LEVEL) {
          throw new AppUserError(
            `Syarat menggunakan hak suara (*.coblos*) minimal *Level ${String(VOTE_MIN_LEVEL)}* (levelmu saat ini Lv.${String(voterLevel)}).`,
          );
        }
        assertPlayerFree(parseRpgState(voterProfile.rpgState), nowMs, "memberikan suara Pemilu");
        await this.grantXpInTx(
          tx,
          groupJid,
          normVoter,
          VOTE_PARTICIPATION_XP,
          "pemilu_vote_bonus",
          correlationId,
        );
        session.votes.set(normVoter, candidate.userJid);
        await this.persistPoliticsState(groupJid, nowMs, tx);
      });
      let candidateVotes = 0;
      for (const v of session.votes.values()) {
        if (v === candidate.userJid) candidateVotes += 1;
      }

      return {
        voterJid: normVoter,
        candidateJid: candidate.userJid,
        candidateVotes,
        totalVotes: session.votes.size,
        xpGained: VOTE_PARTICIPATION_XP,
      };
    });
  }
}
