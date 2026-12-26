
export type AlchemyItemId = "elixir" | "kapsulpet" | "batutempa" | "jampasir";

export interface AlchemyRecipeSpec {
  id: AlchemyItemId;
  label: string;
  ingredients: Record<string, number>;
  xp: number;
  effectDesc: string;
}

export const KAPSUL_PET_EXP = 3_000;

export const ALCHEMY_RECIPES: readonly AlchemyRecipeSpec[] = [
  {
    id: "elixir",
    label: "Elixir Kehidupan",
    ingredients: { apel: 4, daging: 3, ikan: 2, emas: 1 },
    xp: 120,
    effectDesc: "Pulih HP ke 100/100 penuh & bebas UGD seketika (.pakai elixir)",
  },
  {
    id: "kapsulpet",
    label: "Kapsul Fokus Pet",
    ingredients: { daging: 4, ikan: 4, pisang: 4, batu: 4 },
    xp: 130,
    effectDesc: "+3.000 EXP langsung ke Pet aktif +25% kenyang (.pakai kapsulpet <pet>)",
  },
  {
    id: "batutempa",
    label: "Batu Tempa Alkemis",
    ingredients: { besi: 8, emas: 3, berlian: 1 },
    xp: 180,
    effectDesc: "Material bantu *.enchant <alat> batu* (Rare 15%, Epic 40%, Mythic 31%, Divine 14%, tier tidak turun)",
  },
  {
    id: "jampasir",
    label: "Jam Pasir Alkemis",
    ingredients: { emas: 8, berlian: 4, kayu: 10, batu: 10 },
    xp: 240,
    effectDesc: "Reset 1 cooldown aksi RPG aktif (CD pakai 18 jam: .pakai jampasir <aksi>)",
  },
] as const;

export const ALCHEMY_RECIPE_MAP = new Map<string, AlchemyRecipeSpec>(
  ALCHEMY_RECIPES.map((r) => [r.id, r]),
);

export function normalizeAlchemyItemId(raw: string | undefined): AlchemyItemId | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "elixir" || val === "elixirkehidupan") return "elixir";
  if (val === "kapsulpet" || val === "kapsul") return "kapsulpet";
  if (val === "batutempa" || val === "batu") return "batutempa";
  if (val === "jampasir" || val === "hourglass") return "jampasir";
  return null;
}

export const ALCHEMY_HOURGLASS_RESETTABLE: Record<
  string,
  { cooldownKey: string; label: string }
> = {
  mulung: { cooldownKey: "mulung", label: ".mulung" },
  kerja: { cooldownKey: "kerja", label: ".kerja" },
  ojek: { cooldownKey: "ojek", label: ".ojek" },
  nambang: { cooldownKey: "nambang", label: ".nambang" },
  berburu: { cooldownKey: "berburu", label: ".berburu" },
  mancing: { cooldownKey: "mancing", label: ".mancing" },
  adventure: { cooldownKey: "adventure", label: ".adventure" },
  adv: { cooldownKey: "adventure", label: ".adventure" },
  nebang: { cooldownKey: "nebang", label: ".nebang" },
  berkebon: { cooldownKey: "berkebon", label: ".berkebon" },
  berkebun: { cooldownKey: "berkebon", label: ".berkebon" },
  dungeon: { cooldownKey: "dungeon", label: ".dungeon" },
  fightkucing: { cooldownKey: "fight_kucing", label: ".fightkucing" },
  fightkyubi: { cooldownKey: "fight_kyubi", label: ".fightkyubi" },
  fightcentaur: { cooldownKey: "fight_centaur", label: ".fightcentaur" },
  fightgriffin: { cooldownKey: "fight_griffin", label: ".fightgriffin" },
  fightnaga: { cooldownKey: "fight_naga", label: ".fightnaga" },
  fightphonix: { cooldownKey: "fight_phonix", label: ".fightphonix" },
  fightphoenix: { cooldownKey: "fight_phonix", label: ".fightphonix" },
  fightwarden: { cooldownKey: "fight_chrono_warden", label: ".fightwarden" },
  fightsovereign: { cooldownKey: "fight_celestial_sovereign", label: ".fightsovereign" },
  fighttitan: { cooldownKey: "fight_titan", label: ".fighttitan" },
  fightmonarch: { cooldownKey: "fight_monarch", label: ".fightmonarch" },
  fightoverlord: { cooldownKey: "fight_overlord", label: ".fightoverlord" },
  fightchronos: { cooldownKey: "fight_overlord", label: ".fightoverlord" },
};
