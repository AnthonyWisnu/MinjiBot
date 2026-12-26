import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import {
  getPetDisplayName,
  PET_CENTAUR_HUNGER_DISCOUNT,
  PET_EXPEDITION_DURATION_MS,
  PET_EXPEDITION_HUNGER_COST,
  PET_EXPEDITION_ZONE_MAP,
  PET_EXPEDITION_ZONES,
  PET_LABELS,
} from "../rpgCatalog";
import {
  clampPetStage,
  getFeaturedPet,
  parseRpgState,
  PET_TYPES,
  serializeRpgState,
  withPetExpedition,
  withPetState,
  type PetType,
} from "../rpgState";
import type { PetExpeditionStatus, PetExpeditionStartResult } from "./petAndInventory.types";
import { PetAcquisition } from "./petAcquisition";

export abstract class PetExpeditionStart extends PetAcquisition {
  async getPetExpeditionStatus(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetExpeditionStatus> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();

    const ownedPets = PET_TYPES.filter((id) => state.pets[id].level > 0).map((id) => ({
      id,
      label: getPetDisplayName(id, state.pets[id].stage),
      level: state.pets[id].level,
      hunger: state.pets[id].hunger,
    }));

    if (!state.petExpedition) {
      return { active: null, ownedPets };
    }

    const exp = state.petExpedition;
    const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);
    const remainingMs = Math.max(0, exp.endsAt - nowMs);

    return {
      active: {
        pet: exp.pet,
        petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
        petLevel: state.pets[exp.pet].level,
        zoneName: zone?.name ?? "Zona Petualangan",
        remainingMs,
        ready: remainingMs <= 0,
      },
      ownedPets,
    };
  }

  async startPetExpedition(
    groupJid: string,
    userJid: string,
    requestedPet?: PetType,
    now: Date = new Date(),
  ): Promise<PetExpeditionStartResult> {
    const nowMs = now.getTime();
    const zone = PET_EXPEDITION_ZONES[
      this.random.intBetween(0, PET_EXPEDITION_ZONES.length - 1)
    ] ?? {
      id: "lembah_bambu",
      name: "Lembah Bambu Berkabut",
      desc: "Kaya kayu, batu & pakan alami",
    };

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mengirim pet ekspedisi");

      if (state.petExpedition) {
        const rem = Math.max(0, state.petExpedition.endsAt - nowMs);
        const expPetLabel = getPetDisplayName(
          state.petExpedition.pet,
          state.pets[state.petExpedition.pet].stage,
        );
        if (rem <= 0) {
          throw new AppUserError(
            `Ekspedisi *${expPetLabel}* sudah selesai! Ketik *.ekspedisipet klaim* dulu untuk ambil hadiahnya.`,
          );
        }
        throw new AppUserError(
          `Pet *${expPetLabel}* masih dalam ekspedisi (sisa *${formatRemainingDuration(rem)}*).`,
        );
      }

      const chosenPet: PetType | null = requestedPet ?? getFeaturedPet(state)?.id ?? null;
      if (!chosenPet || state.pets[chosenPet].level <= 0) {
        throw new AppUserError(
          requestedPet
            ? `Kamu belum memiliki pet *${PET_LABELS[requestedPet]}*. Dapatkan lewat *.petshop* atau *.telurpet*!`
            : "Kamu belum memiliki pet di kandang! Adopsi dulu di *.petshop* atau *.telurpet*.",
        );
      }

      const petState = state.pets[chosenPet];
      const petStage = clampPetStage(petState.stage);
      const petLabel = getPetDisplayName(chosenPet, petStage);
      const centaurDiscount = chosenPet === "centaur" ? PET_CENTAUR_HUNGER_DISCOUNT[petStage] : 0;
      const hungerCost = Math.max(5, PET_EXPEDITION_HUNGER_COST - centaurDiscount);
      if (petState.hunger < hungerCost) {
        throw new AppUserError(
          `Pet *${petLabel}* terlalu lapar (${String(petState.hunger)}%). Beri makan dulu lewat *.feed ${chosenPet}*!`,
        );
      }

      const hungerAfter = Math.max(0, petState.hunger - hungerCost);
      let nextState = withPetState(state, chosenPet, {
        ...petState,
        hunger: hungerAfter,
      });
      nextState = withPetExpedition(nextState, {
        pet: chosenPet,
        zoneId: zone.id,
        startedAt: nowMs,
        endsAt: nowMs + PET_EXPEDITION_DURATION_MS,
      });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        pet: chosenPet,
        petLabel,
        petLevel: petState.level,
        zoneName: zone.name,
        durationMs: PET_EXPEDITION_DURATION_MS,
        hungerAfter,
      };
    });
  }
}
