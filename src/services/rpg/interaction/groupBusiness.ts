import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, percentOfBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { BUSINESS_COOLDOWN_MS } from "../cooldownCatalog";
import {
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
} from "../rpgState";
import { BUSINESS_CAPITAL_PER_PERSON, BUSINESS_VENTURES } from "./interaction.constants";
import type {
  GroupBusinessAcceptResult,
  GroupBusinessInitiateResult,
  GroupBusinessResult,
} from "./interaction.types";
import { InteractionContext } from "./interactionContext";

const BUSINESS_INVITE_TTL_MS = 2 * 60 * 1000;

export abstract class GroupBusiness extends InteractionContext {
  private sweepExpiredBusinessInvites(nowMs: number): void {
    for (const [key, invite] of this.pendingBusinessInvites.entries()) {
      if (invite.expiresAt <= nowMs) {
        this.pendingBusinessInvites.delete(key);
      }
    }
  }

  private normalizePartners(initiatorJid: string, rawPartnerJids: string[]): { normInit: string; uniquePartners: string[] } {
    const normInit = normalizeUserJid(initiatorJid);
    const uniquePartners: string[] = [];
    for (const raw of rawPartnerJids) {
      const norm = normalizeUserJid(raw);
      if (norm && norm !== normInit && !uniquePartners.includes(norm)) {
        uniquePartners.push(norm);
      }
    }
    if (uniquePartners.length === 0 || uniquePartners.length > 3) {
      throw new AppUserError(
        "Tag 1 sampai 3 teman grup untuk patungan bisnis!\nContoh: .berbisnis @teman1 @teman2",
      );
    }
    return { normInit, uniquePartners };
  }

  async initiateGroupBusiness(
    groupJid: string,
    initiatorJid: string,
    rawPartnerJids: string[],
    now: Date = new Date(),
  ): Promise<GroupBusinessInitiateResult> {
    const nowMs = now.getTime();
    this.sweepExpiredBusinessInvites(nowMs);
    const { normInit, uniquePartners } = this.normalizePartners(initiatorJid, rawPartnerJids);
    const existing = this.pendingBusinessInvites.get(groupJid);
    if (existing) {
      throw new AppUserError(
        `Masih ada tawaran patungan bisnis aktif dari @${existing.initiatorJid.split("@")[0] ?? existing.initiatorJid}. Ketik *.terimabisnis* atau *.tolakbisnis* (kadaluarsa ${formatRemainingDuration(existing.expiresAt - nowMs)}).`,
      );
    }

    const participants = [normInit, ...uniquePartners];
    const profiles = await Promise.all(
      participants.map((jid) => this.profileRepo.findOrCreate(groupJid, jid)),
    );
    for (let i = 0; i < profiles.length; i += 1) {
      const p = profiles[i];
      if (!p) continue;
      assertEligibleForP2pEconomy(p, nowMs);
      const pState = parseRpgState(p.rpgState);
      if (i === 0) {
        assertPlayerFree(pState, nowMs, "memulai patungan bisnis");
      } else {
        const phone = p.userJid.split("@")[0] ?? p.userJid;
        if (getRemainingJailMs(pState, nowMs) > 0) {
          throw new AppUserError(`@${phone} sedang di penjara dan tidak bisa ikut berbisnis.`);
        }
        if (getRemainingUgdMs(pState, nowMs) > 0) {
          throw new AppUserError(`@${phone} sedang dirawat di UGD dan tidak bisa ikut berbisnis.`);
        }
      }
      const cdRem = getRemainingCooldownMs(pState, "berbisnis", BUSINESS_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        const phone = p.userJid.split("@")[0] ?? p.userJid;
        throw new AppUserError(
          `@${phone} masih dalam cooldown .berbisnis (${formatRemainingDuration(cdRem)} lagi).`,
        );
      }
      if (p.moneyBalance < BUSINESS_CAPITAL_PER_PERSON) {
        const phone = p.userJid.split("@")[0] ?? p.userJid;
        throw new AppUserError(
          `Dompet @${phone} belum cukup untuk modal patungan (${formatRupiah(BUSINESS_CAPITAL_PER_PERSON)}).`,
        );
      }
    }

    this.pendingBusinessInvites.set(groupJid, {
      groupJid,
      initiatorJid: normInit,
      invitedPartners: uniquePartners,
      acceptedPartners: [],
      createdAt: nowMs,
      expiresAt: nowMs + BUSINESS_INVITE_TTL_MS,
    });
    return {
      initiatorJid: normInit,
      invitedPartners: uniquePartners,
      capitalPerPerson: BUSINESS_CAPITAL_PER_PERSON,
      expiresInMs: BUSINESS_INVITE_TTL_MS,
    };
  }

  async acceptGroupBusiness(
    groupJid: string,
    responderJid: string,
    now: Date = new Date(),
  ): Promise<GroupBusinessAcceptResult> {
    const nowMs = now.getTime();
    this.sweepExpiredBusinessInvites(nowMs);
    const invite = this.pendingBusinessInvites.get(groupJid);
    if (!invite) {
      throw new AppUserError("Tidak ada tawaran patungan .berbisnis yang aktif di grup ini.");
    }
    const normResponder = normalizeUserJid(responderJid);
    if (!invite.invitedPartners.includes(normResponder)) {
      throw new AppUserError("Kamu tidak termasuk mitra yang diundang pada patungan bisnis ini.");
    }
    if (invite.acceptedPartners.includes(normResponder)) {
      throw new AppUserError("Kamu sudah menyetujui patungan bisnis ini. Menunggu mitra lain.");
    }
    invite.acceptedPartners.push(normResponder);
    const pendingPartners = invite.invitedPartners.filter(
      (jid) => !invite.acceptedPartners.includes(jid),
    );
    if (pendingPartners.length > 0) {
      return {
        completed: false,
        initiatorJid: invite.initiatorJid,
        acceptedPartners: [...invite.acceptedPartners],
        pendingPartners,
      };
    }

    this.pendingBusinessInvites.delete(groupJid);
    const result = await this.executeGroupBusinessTx(
      groupJid,
      invite.initiatorJid,
      invite.invitedPartners,
      now,
    );
    return {
      completed: true,
      initiatorJid: invite.initiatorJid,
      acceptedPartners: [...invite.acceptedPartners],
      pendingPartners: [],
      result,
    };
  }

  rejectGroupBusiness(
    groupJid: string,
    actorJid: string,
    now: Date = new Date(),
  ): { initiatorJid: string } {
    const nowMs = now.getTime();
    this.sweepExpiredBusinessInvites(nowMs);
    const invite = this.pendingBusinessInvites.get(groupJid);
    if (!invite) {
      throw new AppUserError("Tidak ada tawaran patungan .berbisnis yang aktif.");
    }
    const normActor = normalizeUserJid(actorJid);
    if (normActor !== invite.initiatorJid && !invite.invitedPartners.includes(normActor)) {
      throw new AppUserError("Hanya pengundang atau mitra yang diundang dapat membatalkan bisnis.");
    }
    this.pendingBusinessInvites.delete(groupJid);
    return { initiatorJid: invite.initiatorJid };
  }

  async runGroupBusiness(
    groupJid: string,
    initiatorJid: string,
    rawPartnerJids: string[],
    now: Date = new Date(),
  ): Promise<GroupBusinessResult> {
    const { normInit, uniquePartners } = this.normalizePartners(initiatorJid, rawPartnerJids);
    return this.executeGroupBusinessTx(groupJid, normInit, uniquePartners, now);
  }

  private async executeGroupBusinessTx(
    groupJid: string,
    normInit: string,
    uniquePartners: string[],
    now: Date,
  ): Promise<GroupBusinessResult> {
    const participants = [normInit, ...uniquePartners];
    const nowMs = now.getTime();
    const profitable = this.random.chance(0.75);
    const ventureName =
      BUSINESS_VENTURES[this.random.intBetween(0, BUSINESS_VENTURES.length - 1)] ??
      BUSINESS_VENTURES[0];
    const baseGross = BigInt(this.random.intBetween(320_000, 460_000));
    const synergyBasis = BigInt(100 + uniquePartners.length * 10);
    const grossReturn = (baseGross * synergyBasis) / 100n;
    const profitEach =
      grossReturn > BUSINESS_CAPITAL_PER_PERSON
        ? grossReturn - BUSINESS_CAPITAL_PER_PERSON
        : 0n;
    const lossEach = percentOfBigInt(BUSINESS_CAPITAL_PER_PERSON, 60);
    const xpGained = applyGroupXpEvent(groupJid, profitable ? 50 + uniquePartners.length * 10 : 25, nowMs);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, ...participants);
      const profiles: GroupMemberProfile[] = [];
      for (const jid of participants) {
        profiles.push(await this.profileRepo.findOrCreate(groupJid, jid, tx));
      }
      if (!profiles[0]) throw new AppUserError("Profil inisiator bisnis tidak ditemukan.");

      for (let i = 0; i < profiles.length; i += 1) {
        const p = profiles[i];
        if (!p) continue;
        assertEligibleForP2pEconomy(p, nowMs);
        const pState = parseRpgState(p.rpgState);
        if (i === 0) {
          assertPlayerFree(pState, nowMs, "menjalankan patungan bisnis");
        } else {
          const phone = p.userJid.split("@")[0] ?? p.userJid;
          if (getRemainingJailMs(pState, nowMs) > 0) {
            throw new AppUserError(`@${phone} sedang di penjara sehingga bisnis dibatalkan.`);
          }
          if (getRemainingUgdMs(pState, nowMs) > 0) {
            throw new AppUserError(`@${phone} sedang di UGD sehingga bisnis dibatalkan.`);
          }
        }
        const cdRem = getRemainingCooldownMs(pState, "berbisnis", BUSINESS_COOLDOWN_MS, nowMs);
        if (cdRem > 0) {
          const phone = p.userJid.split("@")[0] ?? p.userJid;
          throw new AppUserError(
            `${i === 0 ? "Tim bisnismu" : `@${phone}`} masih cooldown .berbisnis (*${formatRemainingDuration(cdRem)}*).`,
          );
        }
        if (p.moneyBalance < BUSINESS_CAPITAL_PER_PERSON) {
          const phone = p.userJid.split("@")[0] ?? p.userJid;
          throw new AppUserError(
            `Dompet @${phone} belum cukup untuk modal patungan (${formatRupiah(BUSINESS_CAPITAL_PER_PERSON)}).`,
          );
        }
      }

      for (const p of profiles) {
        const nextParticipantState = withUpdatedCooldown(parseRpgState(p.rpgState), "berbisnis", nowMs);
        if (profitable) {
          const gained = clampMoneyCredit(p.moneyBalance, profitEach);
          const winRes = await tx.groupMemberProfile.updateMany({
            where: { id: p.id, moneyBalance: { gte: BUSINESS_CAPITAL_PER_PERSON } },
            data: {
              ...(gained > 0n
                ? { moneyBalance: { increment: gained }, totalMoneyEarned: { increment: gained } }
                : {}),
              experience: { increment: xpGained },
              rpgState: serializeRpgState(nextParticipantState),
            },
          });
          if (winRes.count === 0) throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
          const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: p.id } });
          await this.txRepo.create(
            {
              profileId: p.id,
              groupJid,
              userJid: p.userJid,
              actorJid: normInit,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: gained,
              balanceBefore: p.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "berbisnis_profit",
            },
            tx,
          );
          await applyIncomePolicyInTx({
            tx, profile: updated, grossIncome: gained, correlationId, txRepo: this.txRepo, now,
          });
        } else {
          const debitRes = await tx.groupMemberProfile.updateMany({
            where: { id: p.id, moneyBalance: { gte: BUSINESS_CAPITAL_PER_PERSON } },
            data: {
              moneyBalance: { decrement: lossEach },
              experience: { increment: xpGained },
              rpgState: serializeRpgState(nextParticipantState),
            },
          });
          if (debitRes.count === 0) throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
          const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: p.id } });
          await this.txRepo.create(
            {
              profileId: p.id,
              groupJid,
              userJid: p.userJid,
              actorJid: normInit,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_LOSS,
              amount: -lossEach,
              balanceBefore: p.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "berbisnis_loss",
            },
            tx,
          );
        }
      }

      return {
        ventureName,
        profitable,
        participants,
        capitalPerPerson: BUSINESS_CAPITAL_PER_PERSON,
        netDeltaPerPerson: profitable ? profitEach : -lossEach,
        xpGained,
      };
    });
  }
}
