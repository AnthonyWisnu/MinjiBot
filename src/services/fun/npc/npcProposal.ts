import type { NpcProposeResult } from "./npc.types";
import { NPC_COMPAT_THRESHOLD, NPC_SLOT_UPGRADE_COSTS, NPC_PROPOSE_COST } from "./npc.constants";
import { formatNpcRelationLabel } from "./npc.utils";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { parseRpgState, MAX_NPC_PARTNER_SLOTS, withNpcRomance, serializeRpgState } from "../../rpg/rpgState";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { NpcCompatibility } from "./npcCompatibility";

export abstract class NpcProposal extends NpcCompatibility {


  async proposeToNpc(
    groupJid: string,
    userJid: string,
    optionalNameQuery?: string,
    now: Date = new Date(),
  ): Promise<NpcProposeResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();
    const claims = await this.hydrateClaims(groupJid);

    const correlationId = generateCorrelationId();
    const xpOnAccept = applyGroupXpEvent(groupJid, 120, nowMs);
    const xpOnReject = applyGroupXpEvent(groupJid, 25, nowMs);

    const outcome = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      if (profile.partnerJid || state.spouseJid) {
        throw new AppUserError(
          "Kamu sudah berpasangan/menikah dengan member asli di grup ini! Sistem saling mengunci aktif, selesaikan dulu lewat *.putus* atau *.cerai*.",
        );
      }

      const ticket = state.npcRomance.pendingTicket;
      if (!ticket || ticket.expiresAt <= nowMs) {
        throw new AppUserError(
          `Kamu belum punya tiket kecocokan >=${String(NPC_COMPAT_THRESHOLD)}% yang aktif (atau sudah kedaluwarsa 15 menit). Roll dulu lewat *.cocoknpc <nama karakter>*!`,
        );
      }

      const q = (optionalNameQuery ?? "").trim().toLowerCase();
      if (q && !ticket.name.toLowerCase().includes(q) && !ticket.sourceTitle.toLowerCase().includes(q)) {
        throw new AppUserError(
          `Tiket >=90% aktifmu saat ini adalah untuk *${ticket.name}* (${String(ticket.score)}%). Ketik *.tembaknpc* langsung untuk menembaknya, atau roll ulang *.cocoknpc ${optionalNameQuery ?? ""}*.`,
        );
      }

      const claimed = claims.get(ticket.characterKey);
      if (claimed && claimed.ownerJid !== normUser) {
        throw new AppUserError(
          `Yah telat! *${ticket.name}* baru saja resmi menjadi ${formatNpcRelationLabel(claimed.relation)} milik @${claimed.ownerJid.split("@")[0] ?? claimed.ownerJid} di grup ini.`,
        );
      }
      if (state.npcRomance.partners.some((p) => p.characterKey === ticket.characterKey)) {
        throw new AppUserError(`*${ticket.name}* sudah ada di daftar pasanganmu!`);
      }

      if (state.npcRomance.partners.length >= state.npcRomance.maxSlots) {
        const nextSlot = state.npcRomance.maxSlots + 1;
        const nextCost = NPC_SLOT_UPGRADE_COSTS[nextSlot];
        throw new AppUserError(
          nextCost
            ? `Slot pasangan NPC kamu penuh (${String(state.npcRomance.partners.length)}/${String(state.npcRomance.maxSlots)}). Tambah slot lewat *.waifuslot* (${formatRupiah(nextCost)}) atau putuskan salah satu lewat *.putusnpc*.`
            : `Slot pasangan NPC kamu sudah mencapai batas maksimal (${String(MAX_NPC_PARTNER_SLOTS)}/${String(MAX_NPC_PARTNER_SLOTS)}). Putuskan salah satu lewat *.putusnpc* jika ingin ganti.`,
        );
      }

      if (profile.moneyBalance < NPC_PROPOSE_COST) {
        throw new AppUserError(
          `Biaya bunga & kencan penembakan adalah ${formatRupiah(NPC_PROPOSE_COST)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const accepted = ticket.score >= 95 ? true : this.random.chance(0.8);
      const xpGained = accepted ? xpOnAccept : xpOnReject;

      const nextPartners = [...state.npcRomance.partners];
      if (accepted) {
        nextPartners.push({
          characterKey: ticket.characterKey,
          name: ticket.name,
          sourceTitle: ticket.sourceTitle,
          kind: ticket.kind,
          gender: ticket.gender,
          relation: "pacar",
          affectionLevel: 1,
          affectionExp: 0,
          startedAt: nowMs,
          marriedAt: 0,
          lastDateAt: 0,
          imageUrl: ticket.imageUrl,
        });
      }

      const nextState = withNpcRomance(state, {
        ...state.npcRomance,
        primaryKey: state.npcRomance.primaryKey ?? (accepted ? ticket.characterKey : null),
        partners: nextPartners,
        pendingTicket: null,
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: NPC_PROPOSE_COST } },
        data: {
          moneyBalance: { decrement: NPC_PROPOSE_COST },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses penembakan.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -NPC_PROPOSE_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `npc_propose:${ticket.characterKey}:${accepted ? "accepted" : "rejected"}`,
        },
        tx,
      );

      return {
        accepted,
        ticket,
        xpGained,
        partnerCount: nextPartners.length,
        maxSlots: nextState.npcRomance.maxSlots,
        currentMoney: updated.moneyBalance,
      };
    });

    if (outcome.accepted) {
      claims.set(outcome.ticket.characterKey, {
        characterKey: outcome.ticket.characterKey,
        ownerJid: normUser,
        name: outcome.ticket.name,
        sourceTitle: outcome.ticket.sourceTitle,
        relation: "pacar",
        claimedAt: nowMs,
      });
      await this.persistClaims(groupJid);
    }

    return {
      accepted: outcome.accepted,
      characterName: outcome.ticket.name,
      sourceTitle: outcome.ticket.sourceTitle,
      kind: outcome.ticket.kind,
      score: outcome.ticket.score,
      costPaid: NPC_PROPOSE_COST,
      xpGained: outcome.xpGained,
      partnerCount: outcome.partnerCount,
      maxSlots: outcome.maxSlots,
      currentMoney: outcome.currentMoney,
      imageUrl: outcome.ticket.imageUrl,
    };
  }
}
