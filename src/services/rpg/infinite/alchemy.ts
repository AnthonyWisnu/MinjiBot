import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { HOURGLASS_USE_COOLDOWN_MS } from "../cooldownCatalog";
import {
  ALCHEMY_HOURGLASS_RESETTABLE,
  ALCHEMY_RECIPE_MAP,
  ALCHEMY_RECIPES,
  applyPetExpGain,
  getPetDisplayName,
  KAPSUL_PET_EXP,
  normalizeAlchemyItemId,
  normalizePetType,
  PET_LABELS,
  SHOP_CATALOG,
} from "../rpgCatalog";
import {
  clampPetStage,
  getRemainingCooldownMs,
  getRemainingUgdMs,
  MAX_PET_LEVEL,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withClearedCooldown,
  withClearedUgd,
  withHp,
  withItemDelta,
  withPetState,
  withUpdatedCooldown,
} from "../rpgState";
import type { AlchemyUseResult } from "./adventureAndShop.types";
import { AlchemyCraft } from "./alchemyCraft";

export abstract class Alchemy extends AlchemyCraft {
  async useAlchemyItem(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    targetArg?: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<AlchemyUseResult> {
    const itemId = normalizeAlchemyItemId(rawItemId);
    if (!itemId) {
      const list = ALCHEMY_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Item alkemis tidak dikenal. Pilihan: ${list}.`);
    }

    if (itemId === "batutempa") {
      throw new AppUserError(
        "Batu Tempa Alkemis dipakai langsung saat tempa enchant! Ketik: *.enchant <alat> batu* (contoh: *.enchant sword batu*).",
      );
    }

    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 20) {
      throw new AppUserError("Jumlah pemakaian item harus antara 1 sampai 20.");
    }

    const nowMs = now.getTime();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = state.items[itemId] ?? 0;
      const spec = ALCHEMY_RECIPE_MAP.get(itemId);
      const label = spec?.label ?? itemId;

      if (owned <= 0) {
        throw new AppUserError(
          `Stok *${label}* kosong! Racik dulu di Lab Alkemis: *.racik ${itemId}*`,
        );
      }

      if (itemId === "elixir") {
        const ugdRem = getRemainingUgdMs(state, nowMs);
        if (state.hp >= MAX_PLAYER_HP && ugdRem === 0) {
          throw new AppUserError(
            "HP kamu sudah penuh (100/100) dan kamu sedang tidak dirawat di UGD!",
          );
        }
        const nextState = withClearedUgd(withHp(withItemDelta(state, "elixir", -1), MAX_PLAYER_HP));
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
        return {
          itemId,
          itemLabel: label,
          quantityUsed: 1,
          remainingOwned: nextState.items.elixir ?? 0,
          hpAfter: MAX_PLAYER_HP,
          clearedUgd: ugdRem > 0,
          summaryText:
            ugdRem > 0
              ? `HP pulih penuh (${String(MAX_PLAYER_HP)}/100) & status UGD langsung sembuh total!`
              : `HP pulih penuh seketika menjadi ${String(MAX_PLAYER_HP)}/100!`,
        };
      }

      if (itemId === "kapsulpet") {
        const pet = normalizePetType(targetArg);
        if (!pet) {
          throw new AppUserError(
            "Sebutkan pet tujuan! Contoh: *.pakai kapsulpet naga* atau *.pakai kapsulpet phonix 3*",
          );
        }
        if (owned < quantity) {
          throw new AppUserError(
            `Stok *${label}* kurang (${String(owned)}/${String(quantity)}). Racik lagi lewat *.racik kapsulpet*!`,
          );
        }
        const curPet = state.pets[pet];
        const stage = clampPetStage(curPet.stage);
        const petLabel = getPetDisplayName(pet, stage);
        if (curPet.level <= 0) {
          throw new AppUserError(`Kamu belum memiliki pet *${PET_LABELS[pet]}* di kandang!`);
        }
        if (curPet.level >= MAX_PET_LEVEL) {
          throw new AppUserError(
            `Pet *${petLabel}* sudah mencapai level maksimal (Lv.${String(MAX_PET_LEVEL)})!`,
          );
        }

        const weatherActive = isFlashWeatherActive(groupJid, "berkah_pet", nowMs);
        const expPerCapsule = Math.round(KAPSUL_PET_EXP * (weatherActive ? 1.3 : 1));
        let newLevel = curPet.level;
        let newExp = curPet.exp;
        let usedCount = 0;
        let petExpGained = 0;
        for (let i = 0; i < quantity; i += 1) {
          if (newLevel >= MAX_PET_LEVEL) break;
          usedCount += 1;
          petExpGained += expPerCapsule;
          const res = applyPetExpGain(newLevel, newExp, expPerCapsule, MAX_PET_LEVEL);
          newLevel = res.level;
          newExp = res.exp;
        }
        const hungerAfter = Math.min(100, curPet.hunger + usedCount * 25);
        const nextState = withPetState(withItemDelta(state, "kapsulpet", -usedCount), pet, {
          level: newLevel,
          exp: newExp,
          hunger: hungerAfter,
          stage,
        });
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
        return {
          itemId,
          itemLabel: label,
          quantityUsed: usedCount,
          remainingOwned: nextState.items.kapsulpet ?? 0,
          petLabel,
          petOldLevel: curPet.level,
          petNewLevel: newLevel,
          petExpGained,
          summaryText: `${petLabel} menerima +${petExpGained.toLocaleString("id-ID")} EXP (Lv.${String(curPet.level)} -> Lv.${String(newLevel)})${weatherActive ? " [ Berkah Pet +30%!]" : ""}`,
        };
      }

      // jampasir: reset cooldown 1 aksi RPG aktif (CD pakai 18 jam)
      const hgRem = getRemainingCooldownMs(state, "jampasir_use", HOURGLASS_USE_COOLDOWN_MS, nowMs);
      if (hgRem > 0) {
        throw new AppUserError(
          `Jam Pasir Alkemis masih mengisi ulang daya waktunya! Bisa dipakai lagi dalam *${formatRemainingDuration(hgRem)}*.`,
        );
      }

      const normTarget = (targetArg ?? "").trim().toLowerCase().replace(/^\./, "");
      const mapped = ALCHEMY_HOURGLASS_RESETTABLE[normTarget];
      if (!mapped) {
        throw new AppUserError(
          "Pilih aksi RPG yang ingin di-reset cooldown-nya!\nContoh: *.pakai jampasir kerja*, *.pakai jampasir nambang*, *.pakai jampasir fightnaga*, *.pakai jampasir fightoverlord*, *.pakai jampasir dungeon*",
        );
      }
      if (!(mapped.cooldownKey in state.cooldowns)) {
        throw new AppUserError(
          `Aksi *${mapped.label}* kamu sedang tidak memiliki cooldown aktif, tidak perlu memakai Jam Pasir!`,
        );
      }

      const nextState = withUpdatedCooldown(
        withClearedCooldown(withItemDelta(state, "jampasir", -1), mapped.cooldownKey),
        "jampasir_use",
        nowMs,
      );
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });
      return {
        itemId,
        itemLabel: label,
        quantityUsed: 1,
        remainingOwned: nextState.items.jampasir ?? 0,
        resetActionLabel: mapped.label,
        summaryText: `Cooldown *${mapped.label}* berhasil di-reset seketika! (Jam Pasir siap lagi dalam 18 jam).`,
      };
    });
  }

  listShopItems() {
    return SHOP_CATALOG;
  }
}
