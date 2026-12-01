import type { PetEvolutionStageSpec, PetSpeciesPerkSpec } from "./petBonuses.catalog";
import { PET_TIER_WEIGHT } from "./petBonuses.catalog";
import { type PetEvolutionStage, type PetType, getPetPowerMultiplier, clampPetStage, MAX_PET_STAGE, MAX_PET_LEVEL } from "../rpgState";
function buildStageCost(tier: number, stage: PetEvolutionStage): {
  costMoney: bigint;
  materials: Record<string, number>;
} {
  if (stage === 0) {
    return { costMoney: 0n, materials: {} };
  }
  if (stage === 1) {
    return {
      costMoney: BigInt(tier) * 350_000n,
      materials: { emas: 1 + Math.ceil(tier / 2), ramuanpet: 1 },
    };
  }
  if (stage === 2) {
    return {
      costMoney: BigInt(tier) * 750_000n,
      materials: { emas: 2 + tier, berlian: 1, ramuanpet: 2 },
    };
  }
  if (stage === 3) {
    return {
      costMoney: BigInt(tier) * 1_100_000n,
      materials: { emas: 3 + tier, berlian: 2, ramuanpet: 3 },
    };
  }
  if (stage === 4) {
    return {
      costMoney: BigInt(tier) * 1_500_000n,
      materials: { emas: 4 + tier, berlian: 3, ramuanpet: 5 },
    };
  }
  return {
    costMoney: BigInt(tier) * 3_500_000n,
    materials: { emas: 6 + tier * 2, berlian: 4 + Math.floor(tier / 2), ramuanpet: 8 },
  };
}

function buildEvolutionPath(
  petId: PetType,
  names: readonly [string, string, string, string, string, string],
): readonly [
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
] {
  const tier = PET_TIER_WEIGHT[petId];
  const minLevels: readonly [number, number, number, number, number, number] = [
    1, 10, 20, 30, 40, 50,
  ];
  const mults: readonly [number, number, number, number, number, number] = [
    getPetPowerMultiplier(0),
    getPetPowerMultiplier(1),
    getPetPowerMultiplier(2),
    getPetPowerMultiplier(3),
    getPetPowerMultiplier(4),
    getPetPowerMultiplier(5),
  ];
  const buildEntry = (stage: PetEvolutionStage): PetEvolutionStageSpec => {
    const cost = buildStageCost(tier, stage);
    return {
      stage,
      name: names[stage],
      minPetLevel: minLevels[stage],
      costMoney: cost.costMoney,
      materials: cost.materials,
      powerMultiplier: mults[stage],
    };
  };
  return [
    buildEntry(0),
    buildEntry(1),
    buildEntry(2),
    buildEntry(3),
    buildEntry(4),
    buildEntry(5),
  ];
}

export const PET_EVOLUTION_PATHS: Record<
  PetType,
  readonly [
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
  ]
> = {
  kucing: buildEvolutionPath("kucing", [
    "Kucing",
    "Battle Kucing",
    "Golden Saber Kucing",
    "Ancient Bastet Kucing",
    "Mystic Pharaoh Kucing",
    "Celestial Bastet Deity",
  ]),
  kyubi: buildEvolutionPath("kyubi", [
    "Kyubi",
    "Blue Flame Kyubi",
    "Gold Nine-Tail Kyubi",
    "Ancient Spirit Kyubi",
    "Phantom Nine-Tail Kyubi",
    "Celestial Kitsune Empress",
  ]),
  centaur: buildEvolutionPath("centaur", [
    "Centaur",
    "Iron Knight Centaur",
    "Paladin Gold Centaur",
    "Ancient Warlord Centaur",
    "Astral Conqueror Centaur",
    "Olympus Titan Centaur",
  ]),
  griffin: buildEvolutionPath("griffin", [
    "Griffin",
    "Silver Sky Griffin",
    "Royal Gold Griffin",
    "Ancient Apex Griffin",
    "Storm Sovereign Griffin",
    "Seraphic Sky Griffin",
  ]),
  naga: buildEvolutionPath("naga", [
    "Naga",
    "Crimson Wyvern Naga",
    "Imperial Gold Naga",
    "Ancient Sky Naga",
    "Starlight Sovereign Naga",
    "Primordial Void Dragon",
  ]),
  phonix: buildEvolutionPath("phonix", [
    "Phonix",
    "Blue Phonix",
    "Gold Phonix",
    "Ancient Phonix",
    "Solar Radiance Phoenix",
    "Eternal Genesis Phoenix",
  ]),
};

export const PET_SPECIES_PERKS: Record<PetType, PetSpeciesPerkSpec> = {
  kucing: {
    title: "Insting Pemburu Harta",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Drop Pet, Peti Ekspedisi, & Loot Harian",
      "+3% drop Pet | +5% Peti Ekspedisi/.adventure & ekstra nambang",
      "+6% drop Pet | +10% Peti Ekspedisi/.adventure & ekstra nambang",
      "+10% drop Pet | +16% Peti + Alkemis Ekspedisi/.adventure",
      "+14% drop Pet | +22% Peti + Alkemis Ekspedisi/.adventure",
      "+20% drop Pet | +30% Peti + Alkemis Ekspedisi/.adventure",
    ],
  },
  kyubi: {
    title: "Pesona Keberuntungan",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Cuan Ekspedisi, Boss, & Kerja/Gather",
      "+6% Boss/Dungeon | +8% Ekspedisi | +4% Cuan Kerja/Gather",
      "+12% Boss/Dungeon | +15% Ekspedisi | +8% Cuan Kerja/Gather",
      "+20% Boss/Dungeon | +25% Ekspedisi | +12% Cuan Kerja/Gather",
      "+28% Boss/Dungeon | +35% Ekspedisi | +16% Cuan Kerja/Gather",
      "+38% Boss/Dungeon | +48% Ekspedisi | +20% Cuan Kerja/Gather",
    ],
  },
  centaur: {
    title: "Serbuan Vanguard",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +ATK, World Boss, & Hemat Durability",
      "+25 Power | +80 Dmg World Boss | -1 Aus Tempur",
      "+55 Power | +160 Dmg World Boss | -1 Aus Tempur",
      "+110 Power | +260 Dmg World Boss | -1 Aus Tempur",
      "+200 Power | +400 Dmg World Boss | -1 Aus Tempur",
      "+340 Power | +600 Dmg World Boss | -1 Aus Tempur",
    ],
  },
  griffin: {
    title: "Perisai Angin Langit",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk -Damage & Blok UGD + Ekstra Supply",
      "-5% Dmg Boss/Adv | 12% Blok UGD | +1 Supply Ekspedisi",
      "-10% Dmg Boss/Adv | 20% Blok UGD | +1 Supply Ekspedisi",
      "-16% Dmg Boss/Adv | 24% Blok UGD | +2 Supply + Alkemis",
      "-22% Dmg Boss/Adv | 30% Blok UGD | +3 Supply + Alkemis",
      "-25% Dmg Boss/Adv | 35% Blok UGD | +5 Supply + Alkemis",
    ],
  },
  naga: {
    title: "Napas Api Purba",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Power Naga & Emas/Berlian Harian",
      "+6% Power Semua Combat | Ekstra Mineral .nambang/.nebang",
      "+12% Power Semua Combat | Ekstra Mineral .nambang/.nebang",
      "+20% Power Semua Combat | +Emas/Berlian & Alkemis",
      "+28% Power Semua Combat | +Emas/Berlian & Alkemis",
      "+38% Power Semua Combat | +Emas/Berlian & Alkemis Maks",
    ],
  },
  phonix: {
    title: "Api Abadi Rebirth",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +XP RPG, -Damage, & Rebirth Flare",
      "+10% XP RPG | -6% Dmg Boss/Adv | +15% XP Ekspedisi",
      "+20% XP RPG | -12% Dmg Boss/Adv | +30% XP Ekspedisi",
      "+30% XP RPG | -20% Dmg Boss/Adv | +50% XP Ekspedisi",
      "+40% XP RPG | -25% Dmg | 25% Rebirth Flare (+25 HP anti-UGD)",
      "+50% XP RPG | -25% Dmg | 35% Rebirth Flare (+25 HP anti-UGD)",
    ],
  },
};

export function getPetEvolutionSpec(petId: PetType, stage?: number): PetEvolutionStageSpec {
  const safeStage = clampPetStage(stage);
  return PET_EVOLUTION_PATHS[petId][safeStage];
}

export function getNextPetEvolutionSpec(
  petId: PetType,
  currentStage?: number,
): PetEvolutionStageSpec | null {
  const safeStage = clampPetStage(currentStage);
  if (safeStage >= MAX_PET_STAGE) return null;
  return PET_EVOLUTION_PATHS[petId][(safeStage + 1) as PetEvolutionStage];
}

export function getPetDisplayName(petId: PetType, stage?: number): string {
  return getPetEvolutionSpec(petId, stage).name;
}

export function getPetExpToNextLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  if (safeLv < 10) return safeLv * 100;
  if (safeLv < 20) return 3_000 + (safeLv - 10) * 300; // 3-5 ramuan (@1.250 EXP)
  if (safeLv < 30) return 6_500 + (safeLv - 20) * 550; // 5-8 ramuan (@1.500 EXP)
  if (safeLv < 40) return 12_500 + (safeLv - 30) * 850; // 7-11 ramuan (@1.900 EXP)
  return 21_500 + (safeLv - 40) * 1_200; // 9-14 ramuan (@2.400 EXP)
}

/**
 * EXP per 1 Ramuan Kuat Pet pada level pet saat ini.
 * Null berarti < Lv.10 (+1 Level instan), Lv.10+ memberi EXP terukur
 * sehingga Lv.1->50 membutuhkan 320 ramuan secara seimbang.
 */
export function getRamuanExpPerBottle(level: number): number | null {
  const safeLv = Math.max(1, Math.floor(level));
  if (safeLv < 10) return null;
  if (safeLv < 20) return 1_250;
  if (safeLv < 30) return 1_500;
  if (safeLv < 40) return 1_900;
  return 2_400;
}

export function applyPetExpGain(
  currentLevel: number,
  currentExp: number,
  expGained: number,
  maxLevel: number = MAX_PET_LEVEL,
): { level: number; exp: number } {
  let level = Math.max(1, Math.min(maxLevel, Math.floor(currentLevel)));
  let exp = Math.max(0, Math.floor(currentExp + expGained));
  while (level < maxLevel) {
    const needed = getPetExpToNextLevel(level);
    if (exp < needed) break;
    exp -= needed;
    level += 1;
  }
  if (level >= maxLevel) {
    exp = 0;
  }
  return { level, exp };
}
