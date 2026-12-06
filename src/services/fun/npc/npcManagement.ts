import type { NpcSlotBuyResult, NpcBreakupResult, NpcRomanceOverview, GroupNpcClaimEntry } from "./npc.types";
import { NPC_SLOT_UPGRADE_COSTS } from "./npc.constants";
import { selectPartnerFromList } from "./npc.utils";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { parseRpgState, MAX_NPC_PARTNER_SLOTS, withNpcRomance, serializeRpgState, type NpcPartnerEntry, getPrimaryNpcPartner } from "../../rpg/rpgState";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { resolveEffectiveLevel } from "../../member/level.service";
import { NpcPartnership } from "./npcPartnership";

export abstract class NpcManagement extends NpcPartnership {


  async buyExtraSlot(groupJid: string, userJid: string): Promise<NpcSlotBuyResult> {
    const normUser = normalizeUserJid(userJid);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      const currentSlots = state.npcRomance.maxSlots;
      if (currentSlots >= MAX_NPC_PARTNER_SLOTS) {
        throw new AppUserError(
          `Slot pasangan NPC kamu sudah maksimal (${String(MAX_NPC_PARTNER_SLOTS)}/${String(MAX_NPC_PARTNER_SLOTS)})!`,
        );
      }

      const nextSlots = currentSlots + 1;
      const cost = NPC_SLOT_UPGRADE_COSTS[nextSlots] ?? 200_000_000n;
      if (profile.moneyBalance < cost) {
        throw new AppUserError(
          `Biaya buka Slot ke-${String(nextSlots)} adalah ${formatRupiah(cost)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withNpcRomance(state, { ...state.npcRomance, maxSlots: nextSlots });
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: cost } },
        data: {
          moneyBalance: { decrement: cost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat membeli slot.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -cost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `npc_buy_slot_${String(nextSlots)}`,
        },
        tx,
      );

      return {
        oldSlots: currentSlots,
        newSlots: nextSlots,
        costPaid: cost,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async setPrimaryPartner(
    groupJid: string,
    userJid: string,
    partnerQuery: string,
  ): Promise<NpcPartnerEntry> {
    const normUser = normalizeUserJid(userJid);
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      const target = selectPartnerFromList(state.npcRomance.partners, partnerQuery);
      if (!target) {
        throw new AppUserError(
          `Karakter "${partnerQuery}" tidak ditemukan di daftar pasanganmu. Cek nomor/nama lewat *.waifuku*.`,
        );
      }
      const nextState = withNpcRomance(state, {
        ...state.npcRomance,
        primaryKey: target.characterKey,
      });
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });
      return target;
    });
  }

  async breakupNpcPartner(
    groupJid: string,
    userJid: string,
    partnerQuery?: string,
  ): Promise<NpcBreakupResult> {
    const normUser = normalizeUserJid(userJid);
    const claims = await this.hydrateClaims(groupJid);

    const res = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      if (state.npcRomance.partners.length === 0) {
        throw new AppUserError("Kamu sedang tidak punya pasangan karakter anime/game.");
      }

      const target = selectPartnerFromList(state.npcRomance.partners, partnerQuery);
      if (!target) {
        throw new AppUserError(
          `Pasangan "${partnerQuery ?? ""}" tidak ditemukan di *.waifuku*. Masukkan nomor atau nama karakternya.`,
        );
      }

      const remaining = state.npcRomance.partners.filter(
        (p) => p.characterKey !== target.characterKey,
      );
      const nextPrimary =
        state.npcRomance.primaryKey === target.characterKey
          ? (remaining[0]?.characterKey ?? null)
          : state.npcRomance.primaryKey;
      const nextState = withNpcRomance(state, {
        ...state.npcRomance,
        primaryKey: nextPrimary,
        partners: remaining,
      });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return { removed: target, remainingCount: remaining.length };
    });

    const existingClaim = claims.get(res.removed.characterKey);
    if (existingClaim?.ownerJid === normUser) {
      claims.delete(res.removed.characterKey);
      await this.persistClaims(groupJid);
    }

    return res;
  }

  async getOverview(groupJid: string, userJid: string): Promise<NpcRomanceOverview> {
    const normUser = normalizeUserJid(userJid);
    const profile = await this.profileRepo.findOrCreate(groupJid, normUser);
    const state = parseRpgState(profile.rpgState);
    const nextSlots = state.npcRomance.maxSlots + 1;
    const nextSlotCost =
      nextSlots <= MAX_NPC_PARTNER_SLOTS ? (NPC_SLOT_UPGRADE_COSTS[nextSlots] ?? null) : null;
    return {
      userJid: normUser,
      ownerLevel: resolveEffectiveLevel(profile),
      maxSlots: state.npcRomance.maxSlots,
      primary: getPrimaryNpcPartner(state),
      partners: state.npcRomance.partners,
      nextSlotCost,
      lockedByMemberJid: state.spouseJid ?? profile.partnerJid ?? null,
    };
  }

  async listGroupClaims(groupJid: string): Promise<GroupNpcClaimEntry[]> {
    const claims = await this.hydrateClaims(groupJid);
    return Array.from(claims.values()).sort((a, b) => b.claimedAt - a.claimedAt);
  }
}
