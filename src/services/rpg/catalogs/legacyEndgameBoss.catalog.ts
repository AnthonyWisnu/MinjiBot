import { normalizePetType } from "./petUtilities.catalog";
import { type SoloEndgameBossId, type CrateType, type BossFightId, SOLO_ENDGAME_BOSS_IDS } from "../rpgState";

export interface SoloEndgameBossSpec {
  id: SoloEndgameBossId;
  tier: 7 | 8 | 9 | 10 | 11;
  label: string;
  bossName: string;
  command: string;
  cooldownKey: string;
  minGearLevel: number;
  minPlayerLevel?: number;
  minAllPetsLevel?: number;
  minPetsLevel40Count?: number;
  requireDivineEnchant?: boolean;
  logisticMean?: number;
  logisticScale?: number;
  powerMin: number;
  powerMax: number;
  hpDamageOnWin: number;
  hpDamageOnLose: number;
  minMoney: number;
  maxMoney: number;
  xp: number;
  crateDrop: CrateType;
  crateDropChance: number;
  fallbackCrate?: CrateType;
  guaranteedCrate: boolean;
  emasMin: number;
  emasMax: number;
  berlianMin: number;
  berlianMax: number;
  guaranteedBatutempa?: number;
  bonusDrops: readonly { id: string; chance: number }[];
}

export const SOLO_ENDGAME_BOSS_SPECS: Record<SoloEndgameBossId, SoloEndgameBossSpec> = {
  titan: {
    id: "titan",
    tier: 7,
    label: "Abyssal Titan",
    bossName: "Abyssal Titan [Tier 7]",
    command: ".fighttitan",
    cooldownKey: "fight_titan",
    minGearLevel: 15,
    powerMin: 1_550,
    powerMax: 1_950,
    hpDamageOnWin: 48,
    hpDamageOnLose: 80,
    minMoney: 1_150_000,
    maxMoney: 1_650_000,
    xp: 2_000,
    crateDrop: "mythic",
    crateDropChance: 0.6,
    guaranteedCrate: false,
    emasMin: 2,
    emasMax: 4,
    berlianMin: 1,
    berlianMax: 2,
    bonusDrops: [
      { id: "ramuanpet", chance: 0.45 },
      { id: "batutempa", chance: 0.25 },
    ],
  },
  monarch: {
    id: "monarch",
    tier: 8,
    label: "Celestial Void Monarch",
    bossName: "Celestial Void Monarch [Tier 8]",
    command: ".fightmonarch",
    cooldownKey: "fight_monarch",
    minGearLevel: 22,
    powerMin: 2_200,
    powerMax: 2_750,
    hpDamageOnWin: 54,
    hpDamageOnLose: 88,
    minMoney: 1_500_000,
    maxMoney: 2_100_000,
    xp: 3_200,
    crateDrop: "legendary",
    crateDropChance: 0.4,
    fallbackCrate: "mythic",
    guaranteedCrate: false,
    emasMin: 3,
    emasMax: 5,
    berlianMin: 1,
    berlianMax: 3,
    bonusDrops: [
      { id: "batutempa", chance: 0.45 },
      { id: "kapsulpet", chance: 0.55 },
      { id: "elixir", chance: 0.4 },
    ],
  },
  overlord: {
    id: "overlord",
    tier: 9,
    label: "Chronos Overlord",
    bossName: "Chronos Overlord [Tier 9]",
    command: ".fightoverlord",
    cooldownKey: "fight_overlord",
    minGearLevel: 27,
    powerMin: 2_900,
    powerMax: 3_600,
    hpDamageOnWin: 60,
    hpDamageOnLose: 95,
    minMoney: 1_900_000,
    maxMoney: 2_700_000,
    xp: 4_800,
    crateDrop: "legendary",
    crateDropChance: 0.85,
    fallbackCrate: "mythic",
    guaranteedCrate: true,
    emasMin: 4,
    emasMax: 6,
    berlianMin: 2,
    berlianMax: 4,
    guaranteedBatutempa: 1,
    bonusDrops: [
      { id: "jampasir", chance: 0.25 },
      { id: "elixir", chance: 0.55 },
      { id: "ramuanpet", chance: 0.65 },
    ],
  },
  chrono_warden: {
    id: "chrono_warden",
    tier: 10,
    label: "Chrono Warden Abyss",
    bossName: "Chrono Warden Abyss [Tier 10]",
    command: ".fightwarden",
    cooldownKey: "fight_chrono_warden",
    minGearLevel: 40,
    minPlayerLevel: 120,
    minPetsLevel40Count: 3,
    powerMin: 4_100,
    powerMax: 5_100,
    logisticMean: 4_600,
    logisticScale: 500,
    hpDamageOnWin: 68,
    hpDamageOnLose: 98,
    minMoney: 2_600_000,
    maxMoney: 3_600_000,
    xp: 5_600,
    crateDrop: "legendary",
    crateDropChance: 0.9,
    fallbackCrate: "mythic",
    guaranteedCrate: true,
    emasMin: 5,
    emasMax: 8,
    berlianMin: 2,
    berlianMax: 4,
    guaranteedBatutempa: 1,
    bonusDrops: [
      { id: "jampasir", chance: 0.35 },
      { id: "elixir", chance: 0.65 },
      { id: "ramuanpet", chance: 0.75 },
    ],
  },
  celestial_sovereign: {
    id: "celestial_sovereign",
    tier: 11,
    label: "Celestial Void Sovereign",
    bossName: "Celestial Void Sovereign [Tier 11]",
    command: ".fightsovereign",
    cooldownKey: "fight_celestial_sovereign",
    minGearLevel: 45,
    minPlayerLevel: 160,
    minPetsLevel40Count: 3,
    requireDivineEnchant: true,
    powerMin: 5_300,
    powerMax: 6_300,
    logisticMean: 5_800,
    logisticScale: 500,
    hpDamageOnWin: 76,
    hpDamageOnLose: 105,
    minMoney: 4_200_000,
    maxMoney: 5_800_000,
    xp: 7_500,
    crateDrop: "legendary",
    crateDropChance: 1,
    guaranteedCrate: true,
    emasMin: 6,
    emasMax: 10,
    berlianMin: 3,
    berlianMax: 5,
    guaranteedBatutempa: 2,
    bonusDrops: [
      { id: "jampasir", chance: 0.5 },
      { id: "elixir", chance: 0.8 },
      { id: "kapsulpet", chance: 0.8 },
    ],
  },
};

export function normalizeBossFightId(raw?: string): BossFightId | null {
  const clean = (raw ?? "").trim().toLowerCase().replace(/^fight/, "");
  if (clean === "phoenix" || clean === "ponix") return "phonix";
  if (clean === "chronos" || clean === "overlord") return "overlord";
  if (clean === "warden" || clean === "chrono_warden" || clean === "chronowarden") {
    return "chrono_warden";
  }
  if (
    clean === "sovereign" ||
    clean === "celestial_sovereign" ||
    clean === "celestialsovereign"
  ) {
    return "celestial_sovereign";
  }
  if (clean === "titan" || clean === "abyssal") return "titan";
  if (clean === "monarch" || clean === "void") return "monarch";
  const pet = normalizePetType(clean);
  if (pet) return pet;
  return null;
}

export function isSoloEndgameBossId(bossId: BossFightId): bossId is SoloEndgameBossId {
  return (SOLO_ENDGAME_BOSS_IDS as readonly string[]).includes(bossId);
}
