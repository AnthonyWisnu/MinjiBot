import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import {
  getNextPetEvolutionSpec,
  getPetDisplayName,
  MAX_PET_STAGE,
  PET_EVOLUTION_PATHS,
  PET_LABELS,
  PET_SPECIES_PERKS,
  SHOP_ITEM_MAP,
} from "../rpgCatalog";
import {
  calculateFeaturedPetPower,
  clampPetStage,
  parseRpgState,
  PET_TYPES,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  type PetType,
} from "../rpgState";
import type { PetEvolutionOverviewEntry, PetEvolutionOverviewResult, PetEvolutionResult } from "./petAndInventory.types";
import { ToolRepair } from "./toolRepair";

export abstract class PetEvolution extends ToolRepair {
  async getPetEvolutionOverview(
    groupJid: string,
    userJid: string,
  ): Promise<PetEvolutionOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const entries: PetEvolutionOverviewEntry[] = PET_TYPES.map((petId) => {
      const pet = state.pets[petId];
      const stage = clampPetStage(pet.stage);
      const path = PET_EVOLUTION_PATHS[petId];
      const perkSpec = PET_SPECIES_PERKS[petId];
      const next = getNextPetEvolutionSpec(petId, stage);
      const owned = pet.level > 0;
      const hasAllMaterials =
        next !== null &&
        Object.entries(next.materials).every(([k, qty]) => (state.items[k] ?? 0) >= qty);
      const readyAll =
        owned &&
        next !== null &&
        pet.level >= next.minPetLevel &&
        profile.moneyBalance >= next.costMoney &&
        hasAllMaterials;

      return {
        id: petId,
        owned,
        level: pet.level,
        stage,
        currentName: getPetDisplayName(petId, stage),
        currentPower: calculateFeaturedPetPower(pet.level, stage),
        perkTitle: perkSpec.title,
        currentPerk: perkSpec.perkSummaryByStage[stage],
        stages: path.map((s) => ({
          stage: s.stage,
          name: s.name,
          minPetLevel: s.minPetLevel,
          costMoney: s.costMoney,
          materials: { ...s.materials },
          powerMultiplier: s.powerMultiplier,
          perkSummary: perkSpec.perkSummaryByStage[s.stage],
        })),
        nextStage: next
          ? {
              stage: next.stage,
              name: next.name,
              minPetLevel: next.minPetLevel,
              costMoney: next.costMoney,
              materials: { ...next.materials },
              readyByLevel: owned && pet.level >= next.minPetLevel,
              readyAllRequirements: readyAll,
            }
          : null,
      };
    });

    return {
      moneyBalance: profile.moneyBalance,
      items: { ...state.items },
      entries,
    };
  }

  async evolvePet(groupJid: string, userJid: string, pet: PetType): Promise<PetEvolutionResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const cur = state.pets[pet];
      const oldStage = clampPetStage(cur.stage);
      const oldName = getPetDisplayName(pet, oldStage);

      if (cur.level <= 0) {
        throw new AppUserError(
          `Kamu belum memiliki pet *${PET_LABELS[pet]}*! Dapatkan dulu lewat *.petshop*, *.telurpet*, *.open*, atau *.fight${pet}*.`,
        );
      }

      if (state.petExpedition?.pet === pet) {
        throw new AppUserError(
          `Pet *${oldName}* sedang menjalankan ekspedisi! Klaim atau tunggu ekspedisi selesai sebelum berevolusi.`,
        );
      }

      const nextSpec = getNextPetEvolutionSpec(pet, oldStage);
      if (!nextSpec) {
        throw new AppUserError(
          `Pet *${oldName}* sudah mencapai tahap evolusi maksimal (*Stage ${String(MAX_PET_STAGE)}*)!`,
        );
      }

      if (cur.level < nextSpec.minPetLevel) {
        throw new AppUserError(
          `Syarat evolusi ke *${nextSpec.name}* minimal Pet Lv.${String(nextSpec.minPetLevel)} (level saat ini Lv.${String(cur.level)}).`,
        );
      }

      const missingMats: string[] = [];
      for (const [matId, qty] of Object.entries(nextSpec.materials)) {
        const have = state.items[matId] ?? 0;
        if (have < qty) {
          const matLabel = SHOP_ITEM_MAP.get(matId)?.label ?? matId;
          missingMats.push(`${matLabel} (${String(have)}/${String(qty)})`);
        }
      }
      if (missingMats.length > 0) {
        throw new AppUserError(
          `Bahan ritual evolusi *${nextSpec.name}* kurang: ${missingMats.join(", ")}. Cari lewat *.nambang*, *.ekspedisipet*, atau beli di *.shop*!`,
        );
      }

      if (profile.moneyBalance < nextSpec.costMoney) {
        throw new AppUserError(
          `Biaya ritual evolusi *${nextSpec.name}* adalah ${formatRupiah(nextSpec.costMoney)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const materialDeltas: Record<string, number> = {};
      for (const [matId, qty] of Object.entries(nextSpec.materials)) {
        materialDeltas[matId] = -qty;
      }

      const oldPower = calculateFeaturedPetPower(cur.level, oldStage);
      const newPower = calculateFeaturedPetPower(cur.level, nextSpec.stage);
      const xpGained = applyGroupXpEvent(groupJid, nextSpec.stage * 150);

      let nextState = withItemsDelta(state, materialDeltas);
      nextState = withPetState(nextState, pet, {
        level: cur.level,
        exp: cur.exp,
        hunger: 100,
        stage: nextSpec.stage,
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: nextSpec.costMoney } },
        data: {
          moneyBalance: { decrement: nextSpec.costMoney },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses ritual evolusi pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -nextSpec.costMoney,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `pet_evolve_${pet}_s${String(nextSpec.stage)}`,
        },
        tx,
      );

      const perkSpec = PET_SPECIES_PERKS[pet];
      return {
        pet,
        oldName,
        newName: nextSpec.name,
        oldStage,
        newStage: nextSpec.stage,
        petLevel: cur.level,
        oldPower,
        newPower,
        perkTitle: perkSpec.title,
        perkSummary: perkSpec.perkSummaryByStage[nextSpec.stage],
        moneySpent: nextSpec.costMoney,
        materialsSpent: { ...nextSpec.materials },
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
