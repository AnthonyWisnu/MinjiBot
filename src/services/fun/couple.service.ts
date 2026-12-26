import type {
  CoupleAcceptResult,
  CoupleDb,
  CoupleProfileStore,
  CoupleStatusResult,
  PendingProposal,
} from "./social/couple.types";
export type {
  CoupleAcceptResult,
  CoupleStatusResult,
  PendingProposal,
} from "./social/couple.types";
import { pickRandomMatch } from "./social/randomCoupleMatch";
import { buildCoupleStatus } from "./social/coupleStatus";
import { applyIncomePolicyInTx } from "../rpg/economy/incomePolicy.service";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { clampMoneyCredit } from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { lockMemberProfilesInTx } from "../rpg/economy/concurrencyLock.helper";
import type { AutoWealthTaxTxRepo } from "../rpg/economy/wealthTax.types";
import { generateCorrelationId } from "../member/memberEconomy.service";
import {
  getRemainingCooldownMs,
  hasActiveNpcPartner,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
} from "../rpg/rpgState";

const PROPOSAL_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_PROPOSALS = 500;
const PROPOSAL_COOLDOWN_MS = 60_000;
export const COUPLE_BONUS_MONEY = 150_000n;
export const COUPLE_BONUS_XP = 50;
export const COUPLE_BONUS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export class CoupleService {
  private readonly pendingByTarget = new Map<string, PendingProposal>();
  private readonly lastProposalBySender = new Map<string, number>();

  constructor(
    private readonly profileRepo: CoupleProfileStore = new GroupMemberProfileRepository(),
    private readonly db: CoupleDb = prisma,
    private readonly txRepo: AutoWealthTaxTxRepo = new GroupMemberTransactionRepository(),
  ) {}

  clearCacheForSeasonReset(): void {
    this.pendingByTarget.clear();
    this.lastProposalBySender.clear();
  }

  async propose(
    groupJid: string,
    proposerJid: string,
    targetJid: string,
    nowMs = Date.now(),
  ): Promise<PendingProposal> {
    const normProposer = normalizeUserJid(proposerJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normProposer || !normTarget || normProposer === normTarget) {
      throw new AppUserError("Tidak bisa menembak diri sendiri, cari pasangan di grup ini dong!");
    }

    const proposer = await this.profileRepo.findOrCreate(groupJid, normProposer);
    if (proposer.partnerJid) {
      throw new AppUserError(
        "Kamu sudah punya pasangan di grup ini! Ketik .putus dulu kalau mau cari baru.",
      );
    }
    if (hasActiveNpcPartner(parseRpgState(proposer.rpgState))) {
      throw new AppUserError(
        "Kamu masih punya pasangan karakter anime/game! Putuskan dulu lewat *.putusnpc* jika ingin menembak member asli.",
      );
    }

    const target = await this.profileRepo.findOrCreate(groupJid, normTarget);
    if (target.partnerJid) {
      throw new AppUserError(
        "Target sudah punya pasangan di grup ini. Jangan jadi orang ketiga ya!",
      );
    }
    if (hasActiveNpcPartner(parseRpgState(target.rpgState))) {
      throw new AppUserError(
        "Target masih setia dengan pasangan karakter anime/game-nya! Tunggu dia putus lewat *.putusnpc* dulu.",
      );
    }

    const key = `${groupJid}:${normTarget}`;
    const senderKey = `${groupJid}:${normProposer}`;
    for (const [id, sentAt] of this.lastProposalBySender) {
      if (nowMs - sentAt >= PROPOSAL_COOLDOWN_MS) this.lastProposalBySender.delete(id);
    }
    for (const [id, entry] of this.pendingByTarget) {
      if (entry.expiresAt <= nowMs) this.pendingByTarget.delete(id);
    }
    if (this.lastProposalBySender.has(senderKey)) {
      throw new AppUserError("Tunggu satu menit sebelum mengirim lamaran berikutnya.");
    }
    const existing = this.pendingByTarget.get(key);
    if (existing && existing.expiresAt > nowMs) {
      throw new AppUserError(
        "Target sedang mendapat lamaran dari member lain. Tunggu dijawab dulu!",
      );
    }
    if (
      this.pendingByTarget.size >= MAX_PENDING_PROPOSALS ||
      this.lastProposalBySender.size >= MAX_PENDING_PROPOSALS
    ) {
      throw new AppUserError("Terlalu banyak lamaran menunggu jawaban. Coba lagi nanti.");
    }

    const proposal: PendingProposal = {
      groupJid,
      proposerJid: normProposer,
      targetJid: normTarget,
      expiresAt: nowMs + PROPOSAL_TTL_MS,
    };
    this.pendingByTarget.set(key, proposal);
    this.lastProposalBySender.set(senderKey, nowMs);
    return proposal;
  }

  async acceptProposal(
    groupJid: string,
    acceptorJid: string,
    expectedProposerJid?: string,
    now: Date = new Date(),
  ): Promise<CoupleAcceptResult> {
    const normAcceptor = normalizeUserJid(acceptorJid);
    const key = `${groupJid}:${normAcceptor}`;
    const pending = this.pendingByTarget.get(key);

    if (!pending || pending.expiresAt <= now.getTime()) {
      this.pendingByTarget.delete(key);
      throw new AppUserError("Tidak ada yang sedang menembakmu di grup ini.");
    }

    if (expectedProposerJid && normalizeUserJid(expectedProposerJid) !== pending.proposerJid) {
      throw new AppUserError("Orang yang kamu tag bukan yang sedang menembakmu.");
    }

    this.pendingByTarget.delete(key);

    try {
      return await this.db.$transaction(async (tx) => {
        await lockMemberProfilesInTx(tx, groupJid, pending.proposerJid, pending.targetJid);
        const proposer = await this.profileRepo.findOrCreate(groupJid, pending.proposerJid, tx);
        const acceptor = await this.profileRepo.findOrCreate(groupJid, pending.targetJid, tx);

        const pState = parseRpgState(proposer.rpgState);
        const aState = parseRpgState(acceptor.rpgState);

        if (proposer.partnerJid || acceptor.partnerJid) {
          throw new AppUserError("Salah satu pihak sudah berpasangan.");
        }
        if (hasActiveNpcPartner(pState) || hasActiveNpcPartner(aState)) {
          throw new AppUserError(
            "Salah satu pihak masih punya pasangan karakter anime/game (.putusnpc dulu agar saling setia).",
          );
        }

        const nowMs = now.getTime();
        const bonusEligible =
          getRemainingCooldownMs(pState, "couple_bonus", COUPLE_BONUS_COOLDOWN_MS, nowMs) === 0 &&
          getRemainingCooldownMs(aState, "couple_bonus", COUPLE_BONUS_COOLDOWN_MS, nowMs) === 0;

        const awardMoney = bonusEligible ? COUPLE_BONUS_MONEY : 0n;
        const awardXp = bonusEligible ? COUPLE_BONUS_XP : 0;
        const bonusP = awardMoney > 0n ? clampMoneyCredit(proposer.moneyBalance, awardMoney) : 0n;
        const bonusA = awardMoney > 0n ? clampMoneyCredit(acceptor.moneyBalance, awardMoney) : 0n;
        const nextPState = bonusEligible
          ? withUpdatedCooldown(pState, "couple_bonus", nowMs)
          : pState;
        const nextAState = bonusEligible
          ? withUpdatedCooldown(aState, "couple_bonus", nowMs)
          : aState;

        const updatedProposer = await tx.groupMemberProfile.update({
          where: { id: proposer.id },
          data: {
            partnerJid: pending.targetJid,
            partnerSince: now,
            ...(bonusP > 0n
              ? { moneyBalance: { increment: bonusP }, totalMoneyEarned: { increment: bonusP } }
              : {}),
            ...(awardXp > 0 ? { experience: { increment: awardXp } } : {}),
            ...(bonusEligible ? { rpgState: serializeRpgState(nextPState) } : {}),
          },
        });

        const updatedAcceptor = await tx.groupMemberProfile.update({
          where: { id: acceptor.id },
          data: {
            partnerJid: pending.proposerJid,
            partnerSince: now,
            ...(bonusA > 0n
              ? { moneyBalance: { increment: bonusA }, totalMoneyEarned: { increment: bonusA } }
              : {}),
            ...(awardXp > 0 ? { experience: { increment: awardXp } } : {}),
            ...(bonusEligible ? { rpgState: serializeRpgState(nextAState) } : {}),
          },
        });

        const correlationId = generateCorrelationId();
        for (const [before, after, money] of [
          [proposer, updatedProposer, bonusP],
          [acceptor, updatedAcceptor, bonusA],
        ] as const) {
          for (const entry of [
            {
              asset: MemberTransactionAsset.MONEY,
              amount: money,
              balanceBefore: before.moneyBalance,
              balanceAfter: after.moneyBalance,
            },
            {
              asset: MemberTransactionAsset.EXPERIENCE,
              amount: awardXp,
              balanceBefore: before.experience,
              balanceAfter: after.experience,
            },
          ]) {
            if (entry.amount <= 0) continue;
            await this.txRepo.create(
              {
                ...entry,
                profileId: before.id,
                groupJid,
                userJid: before.userJid,
                correlationId,
                type: MemberTransactionType.GAME_REWARD,
                note: "couple_bonus",
              },
              tx,
            );
          }
          if (money > 0n) {
            await applyIncomePolicyInTx({
              tx,
              profile: after,
              grossIncome: money,
              correlationId,
              txRepo: this.txRepo,
              now: now,
            });
          }
        }
        return {
          proposerJid: pending.proposerJid,
          targetJid: pending.targetJid,
          bonusMoney: awardMoney,
          bonusXp: awardXp,
        };
      });
    } catch (error) {
      if (
        !(error instanceof AppUserError) &&
        pending.expiresAt > Date.now() &&
        !this.pendingByTarget.has(key)
      ) {
        this.pendingByTarget.set(key, pending);
      }
      throw error;
    }
  }

  rejectProposal(
    groupJid: string,
    rejectorJid: string,
    expectedProposerJid?: string,
    nowMs = Date.now(),
  ): PendingProposal {
    const normRejector = normalizeUserJid(rejectorJid);
    const key = `${groupJid}:${normRejector}`;
    const pending = this.pendingByTarget.get(key);

    if (!pending || pending.expiresAt <= nowMs) {
      this.pendingByTarget.delete(key);
      throw new AppUserError("Tidak ada lamaran aktif yang perlu ditolak.");
    }

    if (expectedProposerJid && normalizeUserJid(expectedProposerJid) !== pending.proposerJid) {
      throw new AppUserError("Orang yang kamu tag bukan yang sedang menembakmu.");
    }

    this.pendingByTarget.delete(key);
    return pending;
  }

  async breakUp(
    groupJid: string,
    userJid: string,
  ): Promise<{ userJid: string; exPartnerJid: string }> {
    const normUser = normalizeUserJid(userJid);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      if (state.spouseJid) {
        throw new AppUserError("Kamu sudah menikah resmi! Gunakan *.cerai* untuk mengakhiri pernikahan.");
      }
      if (!profile.partnerJid) {
        throw new AppUserError("Kamu kan masih jomblo, mau putus sama siapa?");
      }

      const exPartnerJid = profile.partnerJid;
      await lockMemberProfilesInTx(tx, groupJid, exPartnerJid);
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { partnerJid: null, partnerSince: null },
      });

      const exProfile = await this.profileRepo.findByGroupAndUser(groupJid, exPartnerJid, tx);
      if (exProfile?.partnerJid === normUser) {
        await tx.groupMemberProfile.update({
          where: { id: exProfile.id },
          data: { partnerJid: null, partnerSince: null },
        });
      }

      return { userJid: normUser, exPartnerJid };
    });
  }

  async checkPartner(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<CoupleStatusResult> {
    const normUser = normalizeUserJid(userJid);
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, normUser);
    return buildCoupleStatus(normUser, profile, now);
  }

  pickRandomMatch(memberJids: string[]) {
    return pickRandomMatch(memberJids);
  }
}

export const coupleService = new CoupleService();
