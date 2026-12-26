import { AppUserError } from "../../../errors/appUserError";
import { toWibDateKey } from "../../../utils/wibDate";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import {
  applyPetExpGain,
  getNextPetEvolutionSpec,
  getPetDisplayName,
  getPetExpToNextLevel,
  getRamuanExpPerBottle,
  normalizePetType,
  PET_LABELS,
} from "../rpgCatalog";
import {
  clampPetStage,
  getDailyActivityForDay,
  MAX_PET_LEVEL,
  parseRpgState,
  serializeRpgState,
  withActivePetId,
  withDailyActivityUpdated,
  withItemDelta,
  withPetState,
  type PetType,
} from "../rpgState";
import { MAX_PET_CARE_BATCH } from "./infinite.constants";
import type { PetCareResult } from "./combatAndGear.types";
import type { ChooseActivePetResult } from "./petAndInventory.types";
import { OpenCrates } from "./openCrates";

const PET_CARE_DAILY_XP_CAP = 600;

export abstract class PetCare extends OpenCrates {
  async careForPet(
    groupJid: string,
    userJid: string,
    pet: PetType,
    mode: "feed" | "ramuan",
    requestedQuantity: number | "all" = 1,
    now: Date = new Date(),
  ): Promise<PetCareResult> {
    const supplyKey = mode === "feed" ? "makananpet" : "ramuanpet";
    const supplyLabel = mode === "feed" ? "Pakan Pet (makananpet)" : "Ramuan Kuat Pet (ramuanpet)";
    const useAll = requestedQuantity === "all";

    if (!useAll && (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0 || requestedQuantity > MAX_PET_CARE_BATCH)) {
      throw new AppUserError(
        `Jumlah ${mode} harus antara 1 sampai ${String(MAX_PET_CARE_BATCH)} (atau gunakan *all*).`,
      );
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, now.getTime(), "merawat pet");
      const currentPet = state.pets[pet];
      const stage = clampPetStage(currentPet.stage);
      const petLabel = getPetDisplayName(pet, stage);

      if (currentPet.level <= 0) {
        throw new AppUserError(
          `Kamu belum memiliki pet *${PET_LABELS[pet]}*. Dapatkan dari *.open* peti atau menang *.fight${pet}*!`,
        );
      }

      const ownedSupply = state.items[supplyKey] ?? 0;
      if (ownedSupply <= 0) {
        throw new AppUserError(
          `Stok ${supplyLabel} kosong! Beli dulu dengan *.shop buy ${supplyKey} 5*`,
        );
      }

      if (!useAll && ownedSupply < requestedQuantity) {
        throw new AppUserError(
          `Stok ${supplyLabel} kurang! Diminta *${String(requestedQuantity)}*, stokmu baru *${String(ownedSupply)}*. Beli dulu di *.shop buy ${supplyKey}*!`,
        );
      }

      if (mode === "ramuan" && currentPet.level >= MAX_PET_LEVEL) {
        throw new AppUserError(
          `Pet *${petLabel}* kamu sudah mencapai level maksimal (Lv. ${String(MAX_PET_LEVEL)})!`,
        );
      }

      const maxIterations = useAll
        ? Math.min(ownedSupply, MAX_PET_CARE_BATCH)
        : requestedQuantity;

      let newLevel = currentPet.level;
      let newExp = currentPet.exp;
      let newHunger = currentPet.hunger;
      let expGained = 0;
      let usedCount = 0;
      let stoppedAtMax = false;

      const berkahPetActive = isFlashWeatherActive(groupJid, "berkah_pet");
      const petExpMultiplier = berkahPetActive ? 1.3 : 1;

      if (mode === "feed") {
        if (useAll && newLevel >= MAX_PET_LEVEL && newHunger >= 100) {
          throw new AppUserError(
            `Pet *${petLabel}* sudah kenyang 100% dan level maksimal (Lv. ${String(MAX_PET_LEVEL)})!`,
          );
        }
        for (let i = 0; i < maxIterations; i += 1) {
          if (useAll && newLevel >= MAX_PET_LEVEL && newHunger >= 100) {
            stoppedAtMax = true;
            break;
          }
          usedCount += 1;
          newHunger = Math.min(100, newHunger + 40);
          if (newLevel < MAX_PET_LEVEL) {
            const gain = Math.round(60 * petExpMultiplier);
            expGained += gain;
            const res = applyPetExpGain(newLevel, newExp, gain, MAX_PET_LEVEL);
            newLevel = res.level;
            newExp = res.exp;
            if (newLevel >= MAX_PET_LEVEL && newHunger >= 100 && i < maxIterations - 1) {
              stoppedAtMax = true;
              break;
            }
          }
        }
      } else {
        for (let i = 0; i < maxIterations; i += 1) {
          if (newLevel >= MAX_PET_LEVEL) {
            stoppedAtMax = true;
            break;
          }
          usedCount += 1;
          newHunger = 100;
          const baseBottleExp = getRamuanExpPerBottle(newLevel);
          if (baseBottleExp === null) {
            newLevel = Math.min(MAX_PET_LEVEL, newLevel + 1);
          } else {
            const perBottleExp = Math.round(baseBottleExp * petExpMultiplier);
            expGained += perBottleExp;
            const res = applyPetExpGain(newLevel, newExp, perBottleExp, MAX_PET_LEVEL);
            newLevel = res.level;
            newExp = res.exp;
          }
          if (newLevel >= MAX_PET_LEVEL && i < maxIterations - 1) {
            stoppedAtMax = true;
            break;
          }
        }
      }

      const todayKey = toWibDateKey(now);
      const activityToday = getDailyActivityForDay(state, todayKey);
      const rawPlayerXp =
        usedCount <= 1
          ? mode === "ramuan"
            ? 80
            : 30
          : Math.min(2_500, usedCount * (mode === "ramuan" ? 40 : 15));
      const remainingXpQuota = Math.max(0, PET_CARE_DAILY_XP_CAP - activityToday.petCareXp);
      const playerXpGain = Math.min(rawPlayerXp, remainingXpQuota);

      let nextState = withPetState(withItemDelta(state, supplyKey, -usedCount), pet, {
        level: newLevel,
        exp: newExp,
        hunger: newHunger,
        stage,
      });
      nextState = withDailyActivityUpdated(nextState, todayKey, { petCareXp: playerXpGain });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(playerXpGain > 0 ? { experience: { increment: playerXpGain } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      const nextEvo = getNextPetEvolutionSpec(pet, stage);
      const readyEvoName = nextEvo && newLevel >= nextEvo.minPetLevel ? nextEvo.name : null;

      return {
        mode,
        pet,
        petLabel,
        stage,
        oldLevel: currentPet.level,
        newLevel,
        exp: newExp,
        expGained,
        neededExp: newLevel >= MAX_PET_LEVEL ? 0 : getPetExpToNextLevel(newLevel),
        hunger: newHunger,
        usedCount,
        requestedCount: useAll ? maxIterations : requestedQuantity,
        stoppedAtMax,
        remainingSupply: nextState.items[supplyKey] ?? 0,
        readyEvoName,
      };
    });
  }

  async chooseActivePet(
    groupJid: string,
    userJid: string,
    rawPetName: string,
  ): Promise<ChooseActivePetResult> {
    const petId = normalizePetType(rawPetName);
    if (!petId) {
      throw new AppUserError(
        `Nama pet "${rawPetName}" tidak dikenal. Pilihan: kucing, kyubi, centaur, griffin, naga, phonix.`,
      );
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "mengganti pet aktif");
      const targetPet = state.pets[petId];
      if (targetPet.level <= 0) {
        throw new AppUserError(
          `Kamu belum memiliki pet *${PET_LABELS[petId]}*. Dapatkan dari *.petshop*, *.telurpet*, atau *.fight${petId}*!`,
        );
      }

      const nextState = withActivePetId(state, petId);
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      const stage = clampPetStage(targetPet.stage);
      return {
        petId,
        petLabel: getPetDisplayName(petId, stage),
        level: targetPet.level,
        hunger: targetPet.hunger,
        hungerWeakened: targetPet.hunger < 20,
      };
    });
  }
}
