import type { CryptoHoldingMeta } from "./rpgState.types";
import { parseCryptoBatches } from "../crypto/cryptoFifo.helper";
import { parseDecimalToMicroUnits, microUnitsToDisplayNumber } from "../crypto/cryptoUnits.helper";
import {
  MAX_PLAYER_HP,
  MAX_TOOL_LEVEL,
  ENCHANT_MIN_TOOL_LEVEL,
  MAX_PET_LEVEL,
  parseToolEnchant,
  clampPetStage,
  CRATE_TYPES,
  TOOL_TYPES,
  PET_TYPES,
} from "./rpgState.gear";
import { createEmptyCrates, createEmptyTools, createEmptyPets } from "./rpgState.defaults";

export function readRpgInventory(obj: Record<string, unknown>) {
  const cooldowns: Record<string, number> = {};
  if (obj.cooldowns && typeof obj.cooldowns === "object" && !Array.isArray(obj.cooldowns)) {
    for (const [key, val] of Object.entries(obj.cooldowns as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        cooldowns[key] = val;
      }
    }
  }

  const crypto: Record<string, number> = {};
  if (obj.crypto && typeof obj.crypto === "object" && !Array.isArray(obj.crypto)) {
    for (const [key, val] of Object.entries(obj.crypto as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        const micro = parseDecimalToMicroUnits(val);
        if (micro !== null && micro > 0n) {
          crypto[key.toUpperCase()] = microUnitsToDisplayNumber(micro);
        }
      }
    }
  }

  const cryptoMeta: Record<string, CryptoHoldingMeta> = {};
  if (obj.cryptoMeta && typeof obj.cryptoMeta === "object" && !Array.isArray(obj.cryptoMeta)) {
    for (const [key, val] of Object.entries(obj.cryptoMeta as Record<string, unknown>)) {
      const sym = key.toUpperCase();
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const rec = val as Record<string, unknown>;
        const rawMicro =
          typeof rec.microUnits === "string" &&
          /^\d+$/.test(rec.microUnits) &&
          rec.microUnits !== "0"
            ? rec.microUnits
            : undefined;
        const hasBalance = (crypto[sym] ?? 0) > 0 || rawMicro !== undefined;
        if (
          hasBalance &&
          typeof rec.boughtAt === "number" &&
          Number.isFinite(rec.boughtAt) &&
          rec.boughtAt > 0
        ) {
          if (rawMicro && (crypto[sym] ?? 0) <= 0) {
            crypto[sym] = microUnitsToDisplayNumber(BigInt(rawMicro));
          }
          const batches = parseCryptoBatches(rec.batches);
          cryptoMeta[sym] = {
            boughtAt: Math.floor(rec.boughtAt),
            ...(rawMicro ? { microUnits: rawMicro } : {}),
            ...(typeof rec.avgPrice === "string" && /^\d+$/.test(rec.avgPrice)
              ? { avgPrice: rec.avgPrice }
              : {}),
            ...(batches ? { batches } : {}),
          };
        }
      }
    }
  }

  const items: Record<string, number> = {};
  if (obj.items && typeof obj.items === "object" && !Array.isArray(obj.items)) {
    for (const [key, val] of Object.entries(obj.items as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isInteger(val) && val > 0) {
        items[key.toLowerCase()] = val;
      }
    }
  }

  const crates = createEmptyCrates();
  if (obj.crates && typeof obj.crates === "object" && !Array.isArray(obj.crates)) {
    const rawCrates = obj.crates as Record<string, unknown>;
    for (const crateKey of CRATE_TYPES) {
      const val = rawCrates[crateKey];
      if (typeof val === "number" && Number.isInteger(val) && val > 0) {
        crates[crateKey] = val;
      }
    }
  }

  const tools = createEmptyTools();
  if (obj.tools && typeof obj.tools === "object" && !Array.isArray(obj.tools)) {
    const rawTools = obj.tools as Record<string, unknown>;
    for (const toolKey of TOOL_TYPES) {
      const entry = rawTools[toolKey];
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const level =
          typeof rec.level === "number" && Number.isInteger(rec.level) && rec.level >= 0
            ? Math.min(MAX_TOOL_LEVEL, rec.level)
            : 0;
        const durability =
          typeof rec.durability === "number" &&
          Number.isFinite(rec.durability) &&
          rec.durability >= 0
            ? Math.min(100, Math.floor(rec.durability))
            : 0;
        const enchant =
          level >= ENCHANT_MIN_TOOL_LEVEL ? parseToolEnchant(rec.enchant, level) : null;
        tools[toolKey] = enchant ? { level, durability, enchant } : { level, durability };
      }
    }
  }

  const pets = createEmptyPets();
  if (obj.pets && typeof obj.pets === "object" && !Array.isArray(obj.pets)) {
    const rawPets = obj.pets as Record<string, unknown>;
    for (const petKey of PET_TYPES) {
      const entry = rawPets[petKey];
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const level =
          typeof rec.level === "number" && Number.isInteger(rec.level) && rec.level >= 0
            ? Math.min(MAX_PET_LEVEL, rec.level)
            : 0;
        const exp =
          typeof rec.exp === "number" && Number.isFinite(rec.exp) && rec.exp >= 0
            ? Math.floor(rec.exp)
            : 0;
        const hunger =
          typeof rec.hunger === "number" && Number.isFinite(rec.hunger)
            ? Math.max(0, Math.min(100, Math.floor(rec.hunger)))
            : 100;
        const stage = clampPetStage(rec.stage);
        pets[petKey] = { level, exp, hunger, stage };
      }
    }
  }

  const jailedUntil =
    typeof obj.jailedUntil === "number" && Number.isFinite(obj.jailedUntil) && obj.jailedUntil > 0
      ? obj.jailedUntil
      : 0;

  const ugdUntil =
    typeof obj.ugdUntil === "number" && Number.isFinite(obj.ugdUntil) && obj.ugdUntil > 0
      ? obj.ugdUntil
      : 0;

  const hp =
    typeof obj.hp === "number" && Number.isFinite(obj.hp)
      ? Math.max(0, Math.min(MAX_PLAYER_HP, Math.floor(obj.hp)))
      : MAX_PLAYER_HP;

  const customTitle =
    typeof obj.customTitle === "string" && obj.customTitle.trim().length > 0
      ? obj.customTitle.trim().slice(0, 32)
      : null;

  const spouseJid =
    typeof obj.spouseJid === "string" && obj.spouseJid.trim().length > 0
      ? obj.spouseJid.trim()
      : null;

  const marriedAt =
    typeof obj.marriedAt === "number" && Number.isFinite(obj.marriedAt) && obj.marriedAt > 0
      ? Math.floor(obj.marriedAt)
      : 0;

  const dowryAmount =
    typeof obj.dowryAmount === "string" && /^\d+$/.test(obj.dowryAmount) ? obj.dowryAmount : "0";

  const rawActivePet =
    typeof obj.activePetId === "string" ? obj.activePetId.trim().toLowerCase() : "";
  const activePetId =
    (PET_TYPES as readonly string[]).includes(rawActivePet) &&
    pets[rawActivePet as keyof typeof pets].level > 0
      ? (rawActivePet as keyof typeof pets)
      : null;

  const enchantDivinePity =
    typeof obj.enchantDivinePity === "number" &&
    Number.isFinite(obj.enchantDivinePity) &&
    obj.enchantDivinePity > 0
      ? Math.min(20, Math.round(obj.enchantDivinePity * 2) / 2)
      : 0;

  return {
    cooldowns,
    jailedUntil,
    ugdUntil,
    crypto,
    cryptoMeta,
    hp,
    items,
    crates,
    tools,
    pets,
    activePetId,
    enchantDivinePity,
    customTitle,
    spouseJid,
    marriedAt,
    dowryAmount,
  };
}
