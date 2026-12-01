import { type PetType, type CrateType, type ToolType } from "../rpgState";
export interface PetShopSpec {
  id: PetType;
  label: string;
  price: bigint;
  minLevel: number;
  desc: string;
}

export const PET_SHOP_CATALOG: readonly PetShopSpec[] = [
  {
    id: "kucing",
    label: "Kucing Oren",
    price: 1_200_000n,
    minLevel: 1,
    desc: "Pet pemula lincah & hemat pakan",
  },
  {
    id: "kyubi",
    label: "Kyubi Rubah",
    price: 3_800_000n,
    minLevel: 20,
    desc: "Rubah berekor sembilan penuh hoki",
  },
  {
    id: "centaur",
    label: "Centaur Ksatria",
    price: 9_500_000n,
    minLevel: 55,
    desc: "Pet menengah tangguh penambah Combat Power",
  },
] as const;

export const PET_SHOP_MAP = new Map<PetType, PetShopSpec>(
  PET_SHOP_CATALOG.map((spec) => [spec.id, spec]),
);

export type PetEggTier = "biasa" | "langka" | "mitos";

export interface PetEggSpec {
  id: PetEggTier;
  label: string;
  price: bigint;
  minLevel: number;
  xp: number;
  pool: readonly { pet: PetType; weight: number }[];
}

export const PET_EGG_CATALOG: readonly PetEggSpec[] = [
  {
    id: "biasa",
    label: "Telur Pet Biasa",
    price: 1_000_000n,
    minLevel: 1,
    xp: 40,
    pool: [
      { pet: "kucing", weight: 55 },
      { pet: "kyubi", weight: 35 },
      { pet: "centaur", weight: 10 },
    ],
  },
  {
    id: "langka",
    label: "Telur Pet Langka",
    price: 3_500_000n,
    minLevel: 12,
    xp: 90,
    pool: [
      { pet: "kyubi", weight: 35 },
      { pet: "centaur", weight: 35 },
      { pet: "griffin", weight: 22 },
      { pet: "naga", weight: 8 },
    ],
  },
  {
    id: "mitos",
    label: "Telur Pet Mitos",
    price: 10_000_000n,
    minLevel: 40,
    xp: 180,
    pool: [
      { pet: "griffin", weight: 40 },
      { pet: "naga", weight: 38 },
      { pet: "phonix", weight: 22 },
    ],
  },
] as const;

export const PET_EGG_MAP = new Map<PetEggTier, PetEggSpec>(
  PET_EGG_CATALOG.map((spec) => [spec.id, spec]),
);

export interface PetExpeditionZoneSpec {
  id: string;
  name: string;
  desc: string;
}

export const PET_EXPEDITION_ZONES: readonly PetExpeditionZoneSpec[] = [
  { id: "lembah_bambu", name: "Lembah Bambu Berkabut", desc: "Kaya kayu, batu & pakan alami" },
  { id: "gua_kristal", name: "Gua Kristal Utara", desc: "Sarang bijih besi & bongkahan emas" },
  { id: "pulau_karang", name: "Pulau Karang Tersembunyi", desc: "Berpeluang membawa peti gacha & ramuan" },
  { id: "kuil_langit", name: "Reruntuhan Kuil Langit", desc: "Zona harta kuno untuk pet pemberani" },
  { id: "kawah_naga", name: "Pinggiran Kawah Naga", desc: "Panas ekstrem berhadiah mineral langka" },
] as const;

export const PET_EXPEDITION_ZONE_MAP = new Map<string, PetExpeditionZoneSpec>(
  PET_EXPEDITION_ZONES.map((z) => [z.id, z]),
);

export const PET_EXPEDITION_HUNGER_COST = 20;

export function normalizePetEggTier(raw: string | undefined): PetEggTier | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "biasa" || val === "common" || val === "normal" || val === "starter") return "biasa";
  if (val === "langka" || val === "rare" || val === "uncommon") return "langka";
  if (val === "mitos" || val === "mythic" || val === "legend" || val === "legendary") return "mitos";
  return null;
}

export function normalizeCrateType(raw: string | undefined): CrateType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "common" || val === "uncommon" || val === "mythic" || val === "legendary") {
    return val;
  }
  return null;
}

export function normalizeToolType(raw: string | undefined): ToolType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "sword" || val === "pedang") return "sword";
  if (val === "armor" || val === "zirah") return "armor";
  if (val === "pickaxe" || val === "beliung") return "pickaxe";
  if (val === "fishingrod" || val === "pancing" || val === "pancingan" || val === "rod") {
    return "fishingrod";
  }
  return null;
}

export function normalizePetType(raw: string | undefined): PetType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "kucing" || val === "cat") return "kucing";
  if (val === "kyubi" || val === "fox" || val === "rubah") return "kyubi";
  if (val === "centaur") return "centaur";
  if (val === "griffin") return "griffin";
  if (val === "naga" || val === "dragon") return "naga";
  if (val === "phonix" || val === "phoenix" || val === "ponix") return "phonix";
  return null;
}
