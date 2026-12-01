import { type CrateType } from "../rpgState";
export interface ShopItemSpec {
  id: string;
  label: string;
  category: "supply" | "crate" | "material" | "food" | "alchemy";
  buyPrice: bigint | null; // null = hanya bisa didapat dari produksi/masak/racik, tidak dijual di toko
  sellPrice: bigint;
  isCrate?: CrateType;
}

export const SHOP_CATALOG: readonly ShopItemSpec[] = [
  // Supplies
  { id: "potion", label: "Potion HP (+40 HP)", category: "supply", buyPrice: 15_000n, sellPrice: 5_000n },
  { id: "makananpet", label: "Pakan Pet", category: "supply", buyPrice: 15_000n, sellPrice: 5_000n },
  { id: "ramuanpet", label: "Ramuan Kuat Pet", category: "supply", buyPrice: 45_000n, sellPrice: 15_000n },
  // Crates (uang murni ~60% harga beli & cashback jual <90% agar bebas spam cetak uang)
  { id: "common", label: "Common Crate", category: "crate", buyPrice: 250_000n, sellPrice: 90_000n, isCrate: "common" },
  { id: "uncommon", label: "Uncommon Crate", category: "crate", buyPrice: 750_000n, sellPrice: 250_000n, isCrate: "uncommon" },
  { id: "mythic", label: "Mythic Crate", category: "crate", buyPrice: 2_200_000n, sellPrice: 750_000n, isCrate: "mythic" },
  { id: "legendary", label: "Legendary Crate", category: "crate", buyPrice: 6_500_000n, sellPrice: 2_200_000n, isCrate: "legendary" },
  // Raw materials
  { id: "kayu", label: "Kayu", category: "material", buyPrice: 22_000n, sellPrice: 8_000n },
  { id: "batu", label: "Batu", category: "material", buyPrice: 25_000n, sellPrice: 9_000n },
  { id: "besi", label: "Bijih Besi", category: "material", buyPrice: 50_000n, sellPrice: 18_000n },
  { id: "emas", label: "Bongkahan Emas", category: "material", buyPrice: 120_000n, sellPrice: 45_000n },
  { id: "berlian", label: "Berlian", category: "material", buyPrice: 350_000n, sellPrice: 125_000n },
  // Farm & hunt raw food
  { id: "apel", label: "Apel", category: "food", buyPrice: null, sellPrice: 4_000n },
  { id: "pisang", label: "Pisang", category: "food", buyPrice: null, sellPrice: 4_000n },
  { id: "anggur", label: "Anggur", category: "food", buyPrice: null, sellPrice: 5_500n },
  { id: "mangga", label: "Mangga", category: "food", buyPrice: null, sellPrice: 6_000n },
  { id: "daging", label: "Daging Segar", category: "food", buyPrice: null, sellPrice: 9_000n },
  { id: "ikan", label: "Ikan Segar", category: "food", buyPrice: null, sellPrice: 8_500n },
  // Cooked luxury food (.masak)
  { id: "salad", label: "Salad Buah Sultan", category: "food", buyPrice: null, sellPrice: 45_000n },
  { id: "jus", label: "Jus Tropis Premium", category: "food", buyPrice: null, sellPrice: 50_000n },
  { id: "steak", label: "Steak Wagyu A5", category: "food", buyPrice: null, sellPrice: 75_000n },
  { id: "sup", label: "Sup Seafood Mewah", category: "food", buyPrice: null, sellPrice: 85_000n },
  { id: "nasigoreng", label: "Nasi Goreng Sultan", category: "food", buyPrice: null, sellPrice: 100_000n },
  // Lab Alkemis (.racik) , batutempa dibatasi katup anti-apes maks 2/hari di toko
  { id: "elixir", label: "Elixir Kehidupan", category: "alchemy", buyPrice: null, sellPrice: 90_000n },
  { id: "kapsulpet", label: "Kapsul Fokus Pet", category: "alchemy", buyPrice: null, sellPrice: 110_000n },
  { id: "batutempa", label: "Batu Tempa Alkemis", category: "alchemy", buyPrice: 1_500_000n, sellPrice: 550_000n },
  { id: "jampasir", label: "Jam Pasir Alkemis", category: "alchemy", buyPrice: null, sellPrice: 1_200_000n },
] as const;

export const SHOP_ITEM_MAP = new Map<string, ShopItemSpec>(
  SHOP_CATALOG.map((item) => [item.id, item]),
);

export interface CookRecipeSpec {
  id: string;
  label: string;
  ingredients: Record<string, number>;
  xp: number;
  sellPrice: bigint;
  hpHeal: number;
  atkPct: number;
  defPct: number;
  xpPct: number;
  buffDesc: string;
}

export const FOOD_BUFF_DURATION_MS = 30 * 60 * 1000;

export const COOK_RECIPES: readonly CookRecipeSpec[] = [
  {
    id: "salad",
    label: "Salad Buah Sultan",
    ingredients: { apel: 2, mangga: 2 },
    xp: 45,
    sellPrice: 45_000n,
    hpHeal: 30,
    atkPct: 0,
    defPct: 5,
    xpPct: 5,
    buffDesc: "+30 HP, +5% DEF, +5% XP (30m)",
  },
  {
    id: "jus",
    label: "Jus Tropis Premium",
    ingredients: { pisang: 2, anggur: 2 },
    xp: 45,
    sellPrice: 50_000n,
    hpHeal: 35,
    atkPct: 5,
    defPct: 0,
    xpPct: 6,
    buffDesc: "+35 HP, +5% ATK, +6% XP (30m)",
  },
  {
    id: "steak",
    label: "Steak Wagyu A5",
    ingredients: { daging: 2, kayu: 2 },
    xp: 65,
    sellPrice: 75_000n,
    hpHeal: 55,
    atkPct: 8,
    defPct: 0,
    xpPct: 0,
    buffDesc: "+55 HP, +8% ATK (30m)",
  },
  {
    id: "sup",
    label: "Sup Seafood Mewah",
    ingredients: { ikan: 2, apel: 2, kayu: 1 },
    xp: 75,
    sellPrice: 85_000n,
    hpHeal: 60,
    atkPct: 0,
    defPct: 8,
    xpPct: 5,
    buffDesc: "+60 HP, +8% DEF, +5% XP (30m)",
  },
  {
    id: "nasigoreng",
    label: "Nasi Goreng Sultan",
    ingredients: { daging: 1, ikan: 1, kayu: 2 },
    xp: 85,
    sellPrice: 100_000n,
    hpHeal: 75,
    atkPct: 6,
    defPct: 6,
    xpPct: 6,
    buffDesc: "+75 HP, +6% ATK, +6% DEF, +6% XP (30m)",
  },
] as const;

export const COOK_RECIPE_MAP = new Map<string, CookRecipeSpec>(
  COOK_RECIPES.map((r) => [r.id, r]),
);
