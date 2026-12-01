import {
  findToolEnchantSpec,
  formatToolEnchantTag,
  getNextPetEvolutionSpec,
  getPetDisplayName,
  getPetExpToNextLevel,
  PET_EXPEDITION_ZONE_MAP,
  PET_LABELS,
  PET_SPECIES_PERKS,
  resolveCorruptionPetSynergy,
  SHOP_ITEM_MAP,
  TOOL_SPECS,
} from "../rpgCatalog";
import {
  calculateFeaturedPetPower,
  clampPetStage,
  CRATE_TYPES,
  getFeaturedPet,
  getRemainingUgdMs,
  MAX_PET_LEVEL,
  MAX_PLAYER_HP,
  parseRpgState,
  PET_TYPES,
  TOOL_TYPES,
} from "../rpgState";
import { resolveEffectiveLevel } from "../../member/level.service";
import type { InventorySnapshot, PetPenSnapshot } from "./petAndInventory.types";
import { InfiniteContext } from "./infiniteContext";

export abstract class InventoryService extends InfiniteContext {
  async getInventory(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<InventorySnapshot> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const tools = TOOL_TYPES.map((id) => {
      const tool = state.tools[id];
      const spec = tool.enchant ? findToolEnchantSpec(id, tool.enchant.id) : null;
      return {
        id,
        label: TOOL_SPECS[id].label,
        level: tool.level,
        durability: tool.durability,
        enchantTag: formatToolEnchantTag(id, tool.enchant),
        enchantEffect: spec && tool.enchant ? spec.effectByTier[tool.enchant.tier] : null,
      };
    });

    const crates = CRATE_TYPES.map((id) => ({
      id,
      count: state.crates[id],
    }));

    const items: InventorySnapshot["items"] = [];
    for (const [id, count] of Object.entries(state.items)) {
      if (count > 0) {
        const spec = SHOP_ITEM_MAP.get(id);
        items.push({
          id,
          label: spec?.label ?? id,
          count,
          sellPrice: spec?.sellPrice ?? 100_000n,
        });
      }
    }
    items.sort((a, b) => a.label.localeCompare(b.label));

    return {
      hp: state.hp,
      maxHp: MAX_PLAYER_HP,
      level: resolveEffectiveLevel(profile),
      moneyBalance: profile.moneyBalance,
      bankBalance: profile.bankBalance,
      ugdRemainingMs: getRemainingUgdMs(state, now.getTime()),
      tools,
      crates,
      items,
    };
  }

  async getPetPen(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetPenSnapshot> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();

    const pets = PET_TYPES.map((id) => {
      const p = state.pets[id];
      const stage = clampPetStage(p.stage);
      const nextEvo = getNextPetEvolutionSpec(id, stage);
      const perkSpec = PET_SPECIES_PERKS[id];
      return {
        id,
        label: getPetDisplayName(id, stage),
        baseLabel: PET_LABELS[id],
        level: p.level,
        stage,
        exp: p.exp,
        neededExp: p.level >= MAX_PET_LEVEL ? 0 : getPetExpToNextLevel(p.level),
        hunger: p.hunger,
        power: calculateFeaturedPetPower(p.level, stage),
        perkTitle: perkSpec.title,
        perkSummary: perkSpec.perkSummaryByStage[stage],
        nextEvoName: nextEvo?.name ?? null,
        nextEvoMinLevel: nextEvo?.minPetLevel ?? null,
        readyToEvolve: nextEvo !== null && p.level >= nextEvo.minPetLevel,
      };
    });

    let expedition: PetPenSnapshot["expedition"] = null;
    if (state.petExpedition) {
      const exp = state.petExpedition;
      const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);
      const remainingMs = Math.max(0, exp.endsAt - nowMs);
      expedition = {
        pet: exp.pet,
        petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
        zoneName: zone?.name ?? "Zona Petualangan",
        remainingMs,
        ready: remainingMs <= 0,
      };
    }

    const activePet = getFeaturedPet(state);
    return {
      activePetId: activePet?.id ?? null,
      pets,
      foodCount: state.items.makananpet ?? 0,
      elixirCount: state.items.ramuanpet ?? 0,
      corruptionSynergy: resolveCorruptionPetSynergy(state),
      expedition,
    };
  }
}
