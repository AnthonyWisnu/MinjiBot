import { type ToolEnchantId, type ToolType, type ToolEnchantTier } from "../rpgState";
import { TOOL_ENCHANT_TIER_LABELS, type ToolEnchantSpec } from "./legacyEnchant.constants";

export * from "./legacyEnchant.constants";

export const TOOL_ENCHANT_CATALOG: readonly ToolEnchantSpec[] = [
  {
    id: "vampiric",
    tool: "sword",
    name: "Vampiric",
    effectByTier: {
      rare: "Pulih +5 HP di Boss / World Boss / Dungeon / Adventure",
      epic: "Pulih +9 HP di Boss / World Boss / Dungeon / Adventure",
      mythic: "Pulih +13 HP di Boss / World Boss / Dungeon / Adventure",
      divine: "Pulih +18 HP di Boss / World Boss / Dungeon / Adventure",
    },
  },
  {
    id: "boss_slayer",
    tool: "sword",
    name: "Boss Slayer",
    effectByTier: {
      rare: "+12% ATK Boss/Dungeon & +15% Cap Hit World Boss",
      epic: "+22% ATK Boss/Dungeon & +28% Cap Hit World Boss",
      mythic: "+35% ATK Boss/Dungeon & +45% Cap Hit World Boss",
      divine: "+48% ATK Boss/Dungeon & +60% Cap Hit World Boss",
    },
  },
  {
    id: "executioner",
    tool: "sword",
    name: "Executioner",
    effectByTier: {
      rare: "+8% Crit (+25% cuan & 2x peluang drop saat crit)",
      epic: "+14% Crit (+25% cuan & 2x peluang drop saat crit)",
      mythic: "+20% Crit (+25% cuan & 2x peluang drop saat crit)",
      divine: "+28% Crit (+25% cuan & 2x peluang drop saat crit)",
    },
  },
  {
    id: "chrono_edge",
    tool: "sword",
    name: "Chrono Edge",
    effectByTier: {
      rare: "+6% Power tempur & -10% cooldown Solo Boss/Adventure",
      epic: "+10% Power tempur & -16% cooldown Solo Boss/Adventure",
      mythic: "+15% Power tempur & -22% cooldown Solo Boss/Adventure",
      divine: "+22% Power tempur & -30% cooldown Solo Boss/Adventure",
    },
  },
  {
    id: "soul_breaker",
    tool: "sword",
    name: "Soul Breaker",
    effectByTier: {
      rare: "+10% Power Boss/Dungeon & +10% penetrasi DEF PvP",
      epic: "+18% Power Boss/Dungeon & +16% penetrasi DEF PvP",
      mythic: "+26% Power Boss/Dungeon & +22% penetrasi DEF PvP",
      divine: "+36% Power Boss/Dungeon & +30% penetrasi DEF PvP",
    },
  },
  {
    id: "thorns",
    tool: "armor",
    name: "Thorns",
    effectByTier: {
      rare: "Pantul 20% PvP/Maling & +8% ATK counter Boss",
      epic: "Pantul 30% PvP/Maling & +14% ATK counter Boss",
      mythic: "Pantul 40% PvP/Maling & +22% ATK counter Boss",
      divine: "Pantul 50% PvP/Maling & +30% ATK counter Boss",
    },
  },
  {
    id: "fortress",
    tool: "armor",
    name: "Fortress",
    effectByTier: {
      rare: "-4% Dmg Boss (cap 58%) & +8% DEF PvP/Bounty",
      epic: "-6% Dmg Boss (cap 58%) & +14% DEF PvP/Bounty",
      mythic: "-8% Dmg Boss (cap 58%) & +22% DEF PvP/Bounty",
      divine: "-10% Dmg Boss (cap 58%) & +28% DEF PvP/Bounty",
    },
  },
  {
    id: "sturdy",
    tool: "armor",
    name: "Sturdy Plate",
    effectByTier: {
      rare: "Hemat -35% keausan tempur & diskon -25% .repair",
      epic: "Hemat -45% keausan tempur & diskon -25% .repair",
      mythic: "Hemat -55% keausan tempur & diskon -25% .repair",
      divine: "Hemat -65% keausan tempur & diskon -25% .repair",
    },
  },
  {
    id: "phoenix_ward",
    tool: "armor",
    name: "Phoenix Ward",
    effectByTier: {
      rare: "-4% Dmg Boss & 12% peluang bangun +20 HP anti-UGD",
      epic: "-6% Dmg Boss & 20% peluang bangun +25 HP anti-UGD",
      mythic: "-8% Dmg Boss & 28% peluang bangun +30 HP anti-UGD",
      divine: "-10% Dmg Boss & 35% peluang bangun +35 HP anti-UGD",
    },
  },
  {
    id: "aegis_sultan",
    tool: "armor",
    name: "Aegis Sultan",
    effectByTier: {
      rare: "+8% DEF PvP & potong -20% kerugian saat diserang/maling",
      epic: "+12% DEF PvP & potong -30% kerugian saat diserang/maling",
      mythic: "+18% DEF PvP & potong -40% kerugian saat diserang/maling",
      divine: "+25% DEF PvP & potong -50% kerugian saat diserang/maling",
    },
  },
  {
    id: "vein_seeker",
    tool: "pickaxe",
    name: "Vein Seeker",
    effectByTier: {
      rare: "+12% drop Emas/Berlian .nebang/.nambang",
      epic: "+22% drop Emas/Berlian & peluang Batu Tempa",
      mythic: "+35% drop Emas/Berlian & peluang Batu Tempa tinggi",
      divine: "+48% drop Emas/Berlian & peluang Batu Tempa sangat tinggi",
    },
  },
  {
    id: "sturdy",
    tool: "pickaxe",
    name: "Unbreaking",
    effectByTier: {
      rare: "Hemat -35% aus, 12% 2x mineral & diskon -25% .repair",
      epic: "Hemat -45% aus, 22% 2x mineral & diskon -25% .repair",
      mythic: "Hemat -55% aus, 35% 2x mineral & diskon -25% .repair",
      divine: "Hemat -65% aus, 45% 2x mineral & diskon -25% .repair",
    },
  },
  {
    id: "midas_touch",
    tool: "pickaxe",
    name: "Midas Touch",
    effectByTier: {
      rare: "+10% cuan & 10% peluang +1 Emas di .nebang/.nambang",
      epic: "+18% cuan & 16% peluang +1 Emas di .nebang/.nambang",
      mythic: "+28% cuan & 24% peluang +1 Emas/Berlian ekstra",
      divine: "+40% cuan & 35% peluang +1 Emas/Berlian ekstra",
    },
  },
  {
    id: "treasure_catch",
    tool: "fishingrod",
    name: "Treasure Catch",
    effectByTier: {
      rare: "+8% Crate/Pakan di .berkebon & .mancing",
      epic: "+14% Crate/Pakan + peluang Ramuan/Kapsul Pet",
      mythic: "+22% Crate/Pakan + peluang tinggi Ramuan/Kapsul Pet",
      divine: "+30% Crate/Pakan + peluang maksimal Ramuan/Kapsul Pet",
    },
  },
  {
    id: "abundant_harvest",
    tool: "fishingrod",
    name: "Abundant Harvest",
    effectByTier: {
      rare: "+10% cuan & +1 bahan alam di .berkebon/.mancing",
      epic: "+18% cuan & +2 bahan alam di .berkebon/.mancing",
      mythic: "+28% cuan & +3 bahan alam di .berkebon/.mancing",
      divine: "+38% cuan & +4 bahan alam di .berkebon/.mancing",
    },
  },
  {
    id: "alchemist_tide",
    tool: "fishingrod",
    name: "Alchemist Tide",
    effectByTier: {
      rare: "+10% cuan & 12% drop Pakan/Ramuan di .berkebon/.mancing",
      epic: "+16% cuan & 20% drop Ramuan/Kapsul di .berkebon/.mancing",
      mythic: "+24% cuan & 30% drop Ramuan/Kapsul di .berkebon/.mancing",
      divine: "+32% cuan & 42% drop Ramuan/Kapsul/Elixir ekstra",
    },
  },
] as const;

export function getToolEnchantsForTool(tool: ToolType): ToolEnchantSpec[] {
  return TOOL_ENCHANT_CATALOG.filter((e) => e.tool === tool);
}

export function findToolEnchantSpec(
  tool: ToolType,
  enchantId: ToolEnchantId,
): ToolEnchantSpec | null {
  return TOOL_ENCHANT_CATALOG.find((e) => e.tool === tool && e.id === enchantId) ?? null;
}

export function formatToolEnchantTag(
  tool: ToolType,
  enchant: { id: ToolEnchantId; tier: ToolEnchantTier } | null | undefined,
): string {
  if (!enchant) return "";
  const spec = findToolEnchantSpec(tool, enchant.id);
  const name = spec?.name ?? enchant.id;
  return `[${TOOL_ENCHANT_TIER_LABELS[enchant.tier]} ${name}]`;
}
