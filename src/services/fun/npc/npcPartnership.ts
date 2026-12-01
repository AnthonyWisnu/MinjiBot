import type { NpcDateResult, NpcMarryResult } from "./npc.types";
import { NPC_DATE_XP, DATE_STORIES, NPC_DATE_COST, NPC_DATE_AFFECTION_EXP, NPC_MAX_AFFECTION_LEVEL, NPC_MARRY_MIN_AFFECTION_LEVEL, NPC_MARRY_XP, NPC_MARRY_COST } from "./npc.constants";
import { selectPartnerFromList, formatNpcRelationLabel, defaultMarriageRelation } from "./npc.utils";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { parseRpgState, type NpcPartnerEntry, withNpcRomance, serializeRpgState } from "../../rpg/rpgState";
import { AppUserError } from "../../../errors/appUserError";
import { NPC_DATE_COOLDOWN_MS } from "../../rpg/cooldownCatalog";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { NpcProposal } from "./npcProposal";

export abstract class NpcPartnership extends NpcProposal {


  async dateNpcPartner(
    groupJid: string,
    userJid: string,
    partnerQuery?: string,
    now: Date = new Date(),
  ): Promise<NpcDateResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();
    const xpGained = applyGroupXpEvent(groupJid, NPC_DATE_XP, nowMs);
    const story =
      DATE_STORIES[this.random.intBetween(0, DATE_STORIES.length - 1)] ?? DATE_STORIES[0];
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      const target = selectPartnerFromList(state.npcRomance.partners, partnerQuery);
      if (!target) {
        throw new AppUserError(
          state.npcRomance.partners.length === 0
            ? "Kamu belum punya pasangan karakter anime/game! Cari kecocokan >=90% dulu lewat *.cocoknpc <nama>*."
            : `Pasangan "${partnerQuery ?? ""}" tidak ditemukan di daftarmu. Cek lewat *.waifuku*.`,
        );
      }

      if (target.lastDateAt > 0 && nowMs - target.lastDateAt < NPC_DATE_COOLDOWN_MS) {
        const rem = NPC_DATE_COOLDOWN_MS - (nowMs - target.lastDateAt);
        throw new AppUserError(
          `Kamu baru saja berkencan dengan *${target.name}*. Tunggu *${formatRemainingDuration(rem)}* lagi ya!`,
        );
      }

      if (profile.moneyBalance < NPC_DATE_COST) {
        throw new AppUserError(
          `Biaya kencan adalah ${formatRupiah(NPC_DATE_COST)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const oldLevel = target.affectionLevel;
      let nextLevel = oldLevel;
      let nextExp = target.affectionExp + NPC_DATE_AFFECTION_EXP;
      while (nextLevel < NPC_MAX_AFFECTION_LEVEL && nextExp >= nextLevel * 50) {
        nextExp -= nextLevel * 50;
        nextLevel += 1;
      }

      const updatedPartner: NpcPartnerEntry = {
        ...target,
        affectionLevel: nextLevel,
        affectionExp: nextExp,
        lastDateAt: nowMs,
      };
      const nextPartners = state.npcRomance.partners.map((p) =>
        p.characterKey === target.characterKey ? updatedPartner : p,
      );
      const nextState = withNpcRomance(state, { ...state.npcRomance, partners: nextPartners });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: NPC_DATE_COST } },
        data: {
          moneyBalance: { decrement: NPC_DATE_COST },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk biaya kencan.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -NPC_DATE_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `npc_date:${target.characterKey}`,
        },
        tx,
      );

      return {
        partner: updatedPartner,
        story,
        costPaid: NPC_DATE_COST,
        xpGained,
        oldAffectionLevel: oldLevel,
        newAffectionLevel: nextLevel,
        readyToMarry:
          updatedPartner.relation === "pacar" &&
          updatedPartner.affectionLevel >= NPC_MARRY_MIN_AFFECTION_LEVEL,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async marryNpcPartner(
    groupJid: string,
    userJid: string,
    partnerQuery?: string,
    requestedRelation?: string,
    now: Date = new Date(),
  ): Promise<NpcMarryResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();
    const claims = await this.hydrateClaims(groupJid);
    const xpGained = applyGroupXpEvent(groupJid, NPC_MARRY_XP, nowMs);
    const correlationId = generateCorrelationId();

    const result = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      if (profile.partnerJid || state.spouseJid) {
        throw new AppUserError(
          "Kamu sedang terikat hubungan dengan member asli! Selesaikan dulu lewat *.putus* / *.cerai*.",
        );
      }

      const target = selectPartnerFromList(state.npcRomance.partners, partnerQuery);
      if (!target) {
        throw new AppUserError(
          state.npcRomance.partners.length === 0
            ? "Kamu belum punya pacar karakter NPC untuk dinikahi!"
            : `Pasangan "${partnerQuery ?? ""}" tidak ditemukan di *.waifuku*.`,
        );
      }
      if (target.relation !== "pacar") {
        throw new AppUserError(
          `*${target.name}* sudah resmi menjadi *${formatNpcRelationLabel(target.relation)}*-mu!`,
        );
      }
      if (target.affectionLevel < NPC_MARRY_MIN_AFFECTION_LEVEL) {
        throw new AppUserError(
          `Level Cinta dengan *${target.name}* masih Lv.${String(target.affectionLevel)}/${String(NPC_MARRY_MIN_AFFECTION_LEVEL)}. Ajak *.kencan* dulu sampai minimal Lv.${String(NPC_MARRY_MIN_AFFECTION_LEVEL)} sebelum melamar nikah!`,
        );
      }
      if (profile.moneyBalance < NPC_MARRY_COST) {
        throw new AppUserError(
          `Biaya cincin & resepsi nikah adalah ${formatRupiah(NPC_MARRY_COST)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextRelation = defaultMarriageRelation(target.gender, requestedRelation);
      const updatedPartner: NpcPartnerEntry = {
        ...target,
        relation: nextRelation,
        marriedAt: nowMs,
      };
      const nextPartners = state.npcRomance.partners.map((p) =>
        p.characterKey === target.characterKey ? updatedPartner : p,
      );
      const nextState = withNpcRomance(state, { ...state.npcRomance, partners: nextPartners });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: NPC_MARRY_COST } },
        data: {
          moneyBalance: { decrement: NPC_MARRY_COST },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk biaya pernikahan.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -NPC_MARRY_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `npc_marry:${target.characterKey}:${nextRelation}`,
        },
        tx,
      );

      return {
        partner: updatedPartner,
        costPaid: NPC_MARRY_COST,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });

    claims.set(result.partner.characterKey, {
      characterKey: result.partner.characterKey,
      ownerJid: normUser,
      name: result.partner.name,
      sourceTitle: result.partner.sourceTitle,
      relation: result.partner.relation,
      claimedAt: result.partner.startedAt || nowMs,
    });
    await this.persistClaims(groupJid);

    return result;
  }
}
