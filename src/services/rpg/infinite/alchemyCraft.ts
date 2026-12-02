import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { AppUserError } from "../../../errors/appUserError";
import { toWibDateKey } from "../../../utils/wibDate";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import {
  ALCHEMY_RECIPE_MAP,
  ALCHEMY_RECIPES,
  COOK_RECIPES,
  COOK_RECIPE_MAP,
  FOOD_BUFF_DURATION_MS,
  normalizeAlchemyItemId,
  SHOP_ITEM_MAP,
} from "../rpgCatalog";
import {
  getDailyActivityForDay,
  MAX_PLAYER_HP,
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withActiveFoodBuff,
  withDailyActivityUpdated,
  withHp,
  withItemsDelta,
} from "../rpgState";
import type { CookResult, AlchemyCraftResult, EatFoodResult } from "./adventureAndShop.types";
import { Gathering } from "./gathering";

const ALCHEMY_DAILY_XP_CAP = 500;

export abstract class AlchemyCraft extends Gathering {
  async cookFood(
    groupJid: string,
    userJid: string,
    rawRecipeId: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<CookResult> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 50) {
      throw new AppUserError("Jumlah masakan harus antara 1 sampai 50.");
    }

    const recipe = COOK_RECIPE_MAP.get(rawRecipeId.trim().toLowerCase());
    if (!recipe) {
      const list = COOK_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Resep "${rawRecipeId}" tidak dikenal. Resep tersedia: ${list}.`);
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const missing: string[] = [];
      const deltas: Record<string, number> = { [recipe.id]: quantity };
      for (const [ing, reqQty] of Object.entries(recipe.ingredients)) {
        const totalReq = reqQty * quantity;
        const owned = state.items[ing] ?? 0;
        if (owned < totalReq) {
          missing.push(`${ing} (${String(owned)}/${String(totalReq)})`);
        }
        deltas[ing] = -totalReq;
      }

      if (missing.length > 0) {
        throw new AppUserError(
          `Bahan kurang untuk memasak ${recipe.label}: ${missing.join(", ")}.`,
        );
      }

      const todayKey = toWibDateKey(now);
      const rawXpGained = applyGroupXpEvent(groupJid, recipe.xp * quantity, now.getTime());
      const xpReservation = reserveCappedDailyXp(
        withItemsDelta(state, deltas),
        todayKey,
        "cookXp",
        rawXpGained,
      );
      const xpGained = xpReservation.xpGranted;
      const nextState = xpReservation.nextState;

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(xpGained > 0 ? { experience: { increment: xpGained } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      return {
        recipeId: recipe.id,
        recipeLabel: recipe.label,
        quantity,
        xpGained,
        totalOwned: nextState.items[recipe.id] ?? quantity,
        sellValueEach: recipe.sellPrice,
      };
    });
  }

  async eatFood(
    groupJid: string,
    userJid: string,
    rawFoodId: string,
    now: Date = new Date(),
  ): Promise<EatFoodResult> {
    const recipe = COOK_RECIPE_MAP.get(rawFoodId.trim().toLowerCase());
    if (!recipe) {
      const list = COOK_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(
        `Makanan "${rawFoodId}" tidak ada di daftar resep .makan. Pilihan: ${list}.`,
      );
    }

    const nowMs = now.getTime();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = state.items[recipe.id] ?? 0;
      if (owned <= 0) {
        throw new AppUserError(
          `Stok *${recipe.label}* kosong! Masak dulu lewat *.masak ${recipe.id}*.`,
        );
      }

      const hpBefore = state.hp;
      const hpAfter = Math.min(MAX_PLAYER_HP, hpBefore + recipe.hpHeal);
      let nextState = withHp(withItemsDelta(state, { [recipe.id]: -1 }), hpAfter);
      nextState = withActiveFoodBuff(nextState, {
        id: recipe.id,
        label: recipe.label,
        expiresAt: nowMs + FOOD_BUFF_DURATION_MS,
        atkPct: recipe.atkPct,
        defPct: recipe.defPct,
        xpPct: recipe.xpPct,
      });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        foodId: recipe.id,
        foodLabel: recipe.label,
        hpBefore,
        hpAfter,
        hpHealed: hpAfter - hpBefore,
        atkPct: recipe.atkPct,
        defPct: recipe.defPct,
        xpPct: recipe.xpPct,
        buffDurationMin: Math.round(FOOD_BUFF_DURATION_MS / 60_000),
        remainingOwned: nextState.items[recipe.id] ?? 0,
      };
    });
  }

  listAlchemyRecipes() {
    return ALCHEMY_RECIPES;
  }

  async craftAlchemyBatch(
    groupJid: string,
    userJid: string,
    rawRecipeId: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<AlchemyCraftResult> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 25) {
      throw new AppUserError("Jumlah racikan alkemis harus antara 1 sampai 25.");
    }

    const parsedId = normalizeAlchemyItemId(rawRecipeId);
    const recipe = parsedId ? ALCHEMY_RECIPE_MAP.get(parsedId) : undefined;
    if (!recipe) {
      const list = ALCHEMY_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Resep alkemis "${rawRecipeId}" tidak dikenal. Pilihan: ${list}.`);
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const missing: string[] = [];
      const deltas: Record<string, number> = { [recipe.id]: quantity };
      const ingredientsUsed: Record<string, number> = {};
      for (const [ing, reqQty] of Object.entries(recipe.ingredients)) {
        const totalReq = reqQty * quantity;
        const owned = state.items[ing] ?? 0;
        if (owned < totalReq) {
          const label = SHOP_ITEM_MAP.get(ing)?.label ?? ing;
          missing.push(`${label} (${String(owned)}/${String(totalReq)})`);
        }
        deltas[ing] = -totalReq;
        ingredientsUsed[ing] = totalReq;
      }

      if (missing.length > 0) {
        throw new AppUserError(
          `Bahan kurang untuk meracik ${String(quantity)}x *${recipe.label}*: ${missing.join(", ")}.`,
        );
      }

      const todayKey = toWibDateKey(now);
      const activityToday = getDailyActivityForDay(state, todayKey);
      const rawXpGained = applyGroupXpEvent(groupJid, recipe.xp * quantity, now.getTime());
      const remainingXpQuota = Math.max(0, ALCHEMY_DAILY_XP_CAP - activityToday.alchemyXp);
      const xpGained = Math.min(rawXpGained, remainingXpQuota);
      const nextState = withDailyActivityUpdated(
        withItemsDelta(state, deltas),
        todayKey,
        { alchemyXp: xpGained },
      );

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(xpGained > 0 ? { experience: { increment: xpGained } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      return {
        recipeId: recipe.id,
        recipeLabel: recipe.label,
        quantity,
        xpGained,
        totalOwned: nextState.items[recipe.id] ?? quantity,
        effectDesc: recipe.effectDesc,
        ingredientsUsed,
      };
    });
  }
}
