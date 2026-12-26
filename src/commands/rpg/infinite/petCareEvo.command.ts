import { normalizePetEggTier, normalizePetType } from "../../../services/rpg/rpgCatalog";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { PetType } from "../../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatEggCatalogMessage,
  formatEggHatchResult,
  formatEvolutionOverview,
  formatEvolutionResult,
  formatPetCareResult,
} from "./petCareEvo.formatter";
import { ensureActiveRpgGroup, resolveRpgSender } from "./rpgInfiniteContext";

function parsePetCareCountArg(raw: string | undefined): number | "all" | null {
  if (!raw || raw.trim().length === 0) return 1;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "all" || normalized === "semua" || normalized === "max" || normalized === "maks") {
    return "all";
  }
  if (!/^\d+$/.test(normalized)) return null;
  const qty = Number.parseInt(normalized, 10);
  return Number.isInteger(qty) && qty > 0 ? qty : null;
}

function parsePetCareArgs(args: readonly string[]): { pet: PetType; quantity: number | "all" } | null {
  const firstPet = normalizePetType(args[0]);
  const secondPet = normalizePetType(args[1]);
  if (firstPet) {
    const quantity = parsePetCareCountArg(args[1]);
    return quantity !== null ? { pet: firstPet, quantity } : null;
  }
  if (secondPet) {
    const quantity = parsePetCareCountArg(args[0]);
    return quantity !== null ? { pet: secondPet, quantity } : null;
  }
  return null;
}

async function handleTelurPet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawTier = (context.args[0] ?? "").trim().toLowerCase();
  if (!rawTier || rawTier === "list" || rawTier === "info") {
    await context.reply(formatEggCatalogMessage());
    return;
  }

  const tier = normalizePetEggTier(rawTier);
  if (!tier) {
    await context.reply("Tier telur tidak dikenal. Pilih: biasa, langka, atau mitos.");
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.hatchPetEgg(context.chatJid, sender, tier);
    await context.reply(formatEggHatchResult(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menetaskan telur pet."));
  }
}

async function handlePetCare(context: CommandContext, mode: "feed" | "ramuan"): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const parsed = parsePetCareArgs(context.args);
  if (!parsed) {
    await context.reply(
      uiUsage(
        mode === "feed" ? "BERI MAKAN PET" : "RAMUAN PET",
        `.${mode} <pet> [jumlah|all]`,
        [`.${mode} naga 10`, `.${mode} naga all`],
      ),
    );
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.careForPet(context.chatJid, sender, parsed.pet, mode, parsed.quantity);
    await context.reply(formatPetCareResult(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal merawat pet."));
  }
}

async function handleEvolusi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveRpgSender(context);
    if (!rawArg || rawArg === "list" || rawArg === "info" || rawArg === "daftar") {
      const ov = await rpgInfiniteService.getPetEvolutionOverview(context.chatJid, sender);
      await context.reply(formatEvolutionOverview(sender, ov), { mentions: [sender] });
      return;
    }

    const pet = normalizePetType(rawArg);
    if (!pet) {
      await context.reply("Pet tidak dikenal. Gunakan .evolusi untuk lihat jalur, atau .evolusi <kucing|kyubi|centaur|griffin|naga|phonix>.");
      return;
    }

    const res = await rpgInfiniteService.evolvePet(context.chatJid, sender, pet);
    await context.reply(formatEvolutionResult(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses evolusi pet."));
  }
}

export const petCareEvoCommands: CommandDefinition[] = [
  { name: "telurpet", aliases: ["tetaspet", "eggpet"], execute: handleTelurPet },
  { name: "feed", execute: (ctx) => handlePetCare(ctx, "feed") },
  { name: "ramuan", execute: (ctx) => handlePetCare(ctx, "ramuan") },
  { name: "evolusi", aliases: ["evolve", "evo"], execute: handleEvolusi },
];
