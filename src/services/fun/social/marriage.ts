import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, percentOfBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../../rpg/economy/p2pSecurity.guard";
import {
  getRemainingCooldownMs,
  hasActiveNpcPartner,
  parseRpgState,
  serializeRpgState,
  withMarriage,
  withUpdatedCooldown,
} from "../../rpg/rpgState";
import { CustomTitles } from "./customTitles";
import {
  MARRIAGE_DEFAULT_DOWRY,
  MARRIAGE_MAX_DOWRY,
  MARRIAGE_MIN_DOWRY,
  MARRIAGE_PROPOSAL_TTL_MS,
  MARRIAGE_XP_BONUS,
  MARRIAGE_XP_COOLDOWN_MS,
  MAX_PROPOSALS,
} from "./social.constants";
import type { MarriageProposal, MarriageRecordInfo } from "./social.types";

const MARRIAGE_CYCLE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export abstract class Marriage extends CustomTitles {
  // ======================== PERNIKAHAN ========================

  async proposeMarriage(
    groupJid: string,
    proposerJid: string,
    targetJid: string,
    dowry: bigint = MARRIAGE_DEFAULT_DOWRY,
    nowMs = Date.now(),
  ): Promise<MarriageProposal> {
    this.sweepProposals(nowMs);
    const normProposer = normalizeUserJid(proposerJid);
    const normTarget = normalizeUserJid(targetJid);
    if (normProposer === normTarget) {
      throw new AppUserError("Tidak bisa melamar diri sendiri dong!");
    }
    if (dowry < MARRIAGE_MIN_DOWRY || dowry > MARRIAGE_MAX_DOWRY) {
      throw new AppUserError(
        `Mahar nikah antara ${formatRupiah(MARRIAGE_MIN_DOWRY)} sampai ${formatRupiah(MARRIAGE_MAX_DOWRY)}.`,
      );
    }

    const [pProf, tProf] = await Promise.all([
      this.profileRepo.findOrCreate(groupJid, normProposer),
      this.profileRepo.findOrCreate(groupJid, normTarget),
    ]);

    const pState = dowry > 0n ? assertEligibleForP2pEconomy(pProf, nowMs) : parseRpgState(pProf.rpgState);
    const tState = dowry > 0n ? assertEligibleForP2pEconomy(tProf, nowMs) : parseRpgState(tProf.rpgState);
    const pCycleCd = getRemainingCooldownMs(pState, "marriage_cycle", MARRIAGE_CYCLE_COOLDOWN_MS, nowMs);
    if (pCycleCd > 0) {
      throw new AppUserError(`Masa tunggu nikah/cerai aktif! Coba lagi dalam *${formatRemainingDuration(pCycleCd)}*.`);
    }
    const tCycleCd = getRemainingCooldownMs(tState, "marriage_cycle", MARRIAGE_CYCLE_COOLDOWN_MS, nowMs);
    if (tCycleCd > 0) {
      throw new AppUserError(`Target sedang dalam masa tunggu nikah/cerai (*${formatRemainingDuration(tCycleCd)}*).`);
    }
    if (pState.spouseJid) {
      throw new AppUserError(
        "Kamu sudah menikah! Selesaikan dulu dengan *.cerai* kalau mau ganti pasangan.",
      );
    }
    if (hasActiveNpcPartner(pState)) {
      throw new AppUserError(
        "Kamu masih memiliki pasangan karakter anime/game! Selesaikan dulu lewat *.putusnpc* jika ingin menikahi member asli.",
      );
    }
    if (tState.spouseJid) {
      throw new AppUserError("Target yang kamu lamar sudah menikah dengan orang lain!");
    }
    if (hasActiveNpcPartner(tState)) {
      throw new AppUserError(
        "Target masih memiliki pasangan karakter anime/game! Tidak bisa dilamar sebelum dia *.putusnpc*.",
      );
    }
    if (pProf.moneyBalance < dowry) {
      throw new AppUserError(
        `Uang dompetmu belum cukup untuk mahar ${formatRupiah(dowry)} (dompet: ${formatRupiah(pProf.moneyBalance)}).`,
      );
    }

    if (this.proposals.size >= MAX_PROPOSALS) {
      const oldest = this.proposals.keys().next().value;
      if (oldest) this.proposals.delete(oldest);
    }

    const proposal: MarriageProposal = {
      groupJid,
      proposerJid: normProposer,
      targetJid: normTarget,
      dowry,
      expiresAt: nowMs + MARRIAGE_PROPOSAL_TTL_MS,
    };
    this.proposals.set(`${groupJid}::${normTarget}`, proposal);
    return proposal;
  }

  async acceptMarriage(
    groupJid: string,
    targetJid: string,
    nowMs = Date.now(),
  ): Promise<MarriageRecordInfo> {
    this.sweepProposals(nowMs);
    const normTarget = normalizeUserJid(targetJid);
    const key = `${groupJid}::${normTarget}`;
    const proposal = this.proposals.get(key);
    if (!proposal) {
      throw new AppUserError("Tidak ada lamaran nikah aktif untukmu di grup ini.");
    }

    const correlationId = generateCorrelationId();
    const record = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, proposal.proposerJid, normTarget);
      const pProf = await this.profileRepo.findOrCreate(groupJid, proposal.proposerJid, tx);
      const tProf = await this.profileRepo.findOrCreate(groupJid, normTarget, tx);

      const pState = proposal.dowry > 0n ? assertEligibleForP2pEconomy(pProf, nowMs) : parseRpgState(pProf.rpgState);
      const tState = proposal.dowry > 0n ? assertEligibleForP2pEconomy(tProf, nowMs) : parseRpgState(tProf.rpgState);
      if (
        getRemainingCooldownMs(pState, "marriage_cycle", MARRIAGE_CYCLE_COOLDOWN_MS, nowMs) > 0 ||
        getRemainingCooldownMs(tState, "marriage_cycle", MARRIAGE_CYCLE_COOLDOWN_MS, nowMs) > 0
      ) {
        throw new AppUserError("Masa tunggu nikah/cerai 24 jam masih aktif untuk salah satu pihak.");
      }
      if (pState.spouseJid || tState.spouseJid) {
        throw new AppUserError("Salah satu pihak sudah menikah.");
      }
      if (hasActiveNpcPartner(pState) || hasActiveNpcPartner(tState)) {
        throw new AppUserError(
          "Salah satu pihak masih memiliki pasangan karakter anime/game (.putusnpc dulu).",
        );
      }
      if (pProf.moneyBalance < proposal.dowry) {
        throw new AppUserError("Saldo pelamar tidak lagi cukup untuk membayar mahar.");
      }

      const treasuryFee = proposal.dowry > 0n ? percentOfBigInt(proposal.dowry, 5) : 0n;
      const spouseDowry = proposal.dowry - treasuryFee;
      const dowryStr = spouseDowry.toString();
      const xpEligible =
        getRemainingCooldownMs(pState, "marriage_xp", MARRIAGE_XP_COOLDOWN_MS, nowMs) === 0 &&
        getRemainingCooldownMs(tState, "marriage_xp", MARRIAGE_XP_COOLDOWN_MS, nowMs) === 0;
      const awardedXp = xpEligible ? MARRIAGE_XP_BONUS : 0;

      let nextPState = withUpdatedCooldown(withMarriage(pState, normTarget, nowMs, dowryStr), "marriage_cycle", nowMs);
      let nextTState = withUpdatedCooldown(withMarriage(tState, proposal.proposerJid, nowMs, dowryStr), "marriage_cycle", nowMs);
      if (xpEligible) {
        nextPState = withUpdatedCooldown(nextPState, "marriage_xp", nowMs);
        nextTState = withUpdatedCooldown(nextTState, "marriage_xp", nowMs);
      }

      const creditDowry = clampMoneyCredit(tProf.moneyBalance, spouseDowry);

      const updatedP = await tx.groupMemberProfile.update({
        where: { id: pProf.id },
        data: {
          moneyBalance: { decrement: proposal.dowry },
          ...(awardedXp > 0 ? { experience: { increment: awardedXp } } : {}),
          partnerJid: normTarget,
          partnerSince: new Date(nowMs),
          rpgState: serializeRpgState(nextPState),
        },
      });

      const updatedT = await tx.groupMemberProfile.update({
        where: { id: tProf.id },
        data: {
          moneyBalance: { increment: creditDowry },
          totalMoneyEarned: { increment: creditDowry },
          ...(awardedXp > 0 ? { experience: { increment: awardedXp } } : {}),
          partnerJid: proposal.proposerJid,
          partnerSince: new Date(nowMs),
          rpgState: serializeRpgState(nextTState),
        },
      });
      if (treasuryFee > 0n) {
        await creditTreasuryInTx(tx, groupJid, treasuryFee);
      }

      await this.txRepo.create(
        {
          profileId: pProf.id,
          groupJid,
          userJid: proposal.proposerJid,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_SENT,
          amount: -proposal.dowry,
          balanceBefore: pProf.moneyBalance,
          balanceAfter: updatedP.moneyBalance,
          correlationId,
          note: "marriage_dowry_sent",
        },
        tx,
      );
      await this.txRepo.create(
        {
          profileId: tProf.id,
          groupJid,
          userJid: normTarget,
          targetUserJid: proposal.proposerJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_RECEIVED,
          amount: creditDowry,
          balanceBefore: tProf.moneyBalance,
          balanceAfter: updatedT.moneyBalance,
          correlationId,
          note: "marriage_dowry_received",
        },
        tx,
      );

      return {
        userJid: proposal.proposerJid,
        spouseJid: normTarget,
        marriedAt: nowMs,
        dowryAmount: proposal.dowry,
        xpBonus: awardedXp,
      };
    });

    this.proposals.delete(key);
    return record;
  }

  declineMarriage(groupJid: string, targetJid: string, nowMs = Date.now()): MarriageProposal {
    this.sweepProposals(nowMs);
    const key = `${groupJid}::${normalizeUserJid(targetJid)}`;
    const proposal = this.proposals.get(key);
    if (!proposal) {
      throw new AppUserError("Tidak ada lamaran nikah aktif untukmu.");
    }
    this.proposals.delete(key);
    return proposal;
  }

  async getMarriageRecord(groupJid: string, userJid: string): Promise<MarriageRecordInfo | null> {
    const normUser = normalizeUserJid(userJid);
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, normUser);
    if (!profile) return null;
    const state = parseRpgState(profile.rpgState);
    if (!state.spouseJid) return null;
    return {
      userJid: normUser,
      spouseJid: state.spouseJid,
      marriedAt: state.marriedAt || Date.now(),
      dowryAmount: BigInt(state.dowryAmount || "0"),
    };
  }

  async divorce(groupJid: string, userJid: string, nowMs = Date.now()): Promise<{ formerSpouseJid: string }> {
    const normUser = normalizeUserJid(userJid);
    const hintProfile = await this.profileRepo.findByGroupAndUser(groupJid, normUser);
    const hintSpouse = hintProfile ? parseRpgState(hintProfile.rpgState).spouseJid : null;
    const lockJids = hintSpouse ? [normUser, hintSpouse] : [normUser];

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, ...lockJids);
      const prof = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(prof.rpgState);
      if (!state.spouseJid) {
        throw new AppUserError("Kamu belum menikah di grup ini.");
      }
      const cycleCd = getRemainingCooldownMs(state, "marriage_cycle", MARRIAGE_CYCLE_COOLDOWN_MS, nowMs);
      if (cycleCd > 0) {
        throw new AppUserError(`Masa tunggu nikah/cerai aktif! Coba .cerai lagi dalam *${formatRemainingDuration(cycleCd)}*.`);
      }

      const spouseJid = state.spouseJid;
      if (spouseJid !== hintSpouse) {
        await lockMemberProfilesInTx(tx, groupJid, spouseJid);
      }
      await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          partnerJid: null,
          partnerSince: null,
          rpgState: serializeRpgState(withUpdatedCooldown(withMarriage(state, null), "marriage_cycle", nowMs)),
        },
      });

      const spouseProf = await this.profileRepo.findByGroupAndUser(groupJid, spouseJid, tx);
      if (spouseProf) {
        const spouseState = parseRpgState(spouseProf.rpgState);
        await tx.groupMemberProfile.update({
          where: { id: spouseProf.id },
          data: {
            partnerJid: null,
            partnerSince: null,
            rpgState: serializeRpgState(withUpdatedCooldown(withMarriage(spouseState, null), "marriage_cycle", nowMs)),
          },
        });
      }

      return { formerSpouseJid: spouseJid };
    });
  }

  private sweepProposals(nowMs: number): void {
    for (const [k, p] of this.proposals.entries()) {
      if (p.expiresAt <= nowMs) this.proposals.delete(k);
    }
  }
}
