import { normalizeProfileThemeId, type ProfileThemeId } from "../../member/profileThemes";
import type {
  PetType,
  PetExpeditionState,
  SkillKey,
  BuffKey,
  FarmState,
  DailyShopCrateBuyState,
  DailyShopRareBuyState,
  DailyTransferOutState,
  DailyActivityState,
  FoodBuffState,
} from "./rpgState.types";
import { SKILL_KEYS, BUFF_KEYS, MAX_SKILL_STAT, MAX_FARM_PLOTS, PET_TYPES } from "./rpgState.gear";

export function readRpgProgression(obj: Record<string, unknown>) {
  const skills: Record<SkillKey, number> = { str: 0, agi: 0, luk: 0, int: 0, cha: 0 };
  if (obj.skills && typeof obj.skills === "object" && !Array.isArray(obj.skills)) {
    const rec = obj.skills as Record<string, unknown>;
    for (const key of SKILL_KEYS) {
      const val = rec[key];
      if (typeof val === "number" && Number.isInteger(val) && val > 0) {
        skills[key] = Math.min(MAX_SKILL_STAT, val);
      }
    }
  }

  const farm: FarmState = { plots: [], harvest: {} };
  if (obj.farm && typeof obj.farm === "object" && !Array.isArray(obj.farm)) {
    const rec = obj.farm as Record<string, unknown>;
    if (Array.isArray(rec.plots)) {
      for (const rawPlot of rec.plots) {
        if (farm.plots.length >= MAX_FARM_PLOTS) break;
        if (rawPlot && typeof rawPlot === "object" && !Array.isArray(rawPlot)) {
          const p = rawPlot as Record<string, unknown>;
          if (
            typeof p.cropId === "string" &&
            p.cropId.trim().length > 0 &&
            typeof p.plantedAt === "number" &&
            Number.isFinite(p.plantedAt) &&
            typeof p.readyAt === "number" &&
            Number.isFinite(p.readyAt)
          ) {
            farm.plots.push({
              cropId: p.cropId.trim().toLowerCase(),
              plantedAt: Math.floor(p.plantedAt),
              readyAt: Math.floor(p.readyAt),
              watered: p.watered === true,
            });
          }
        }
      }
    }
    if (rec.harvest && typeof rec.harvest === "object" && !Array.isArray(rec.harvest)) {
      for (const [k, v] of Object.entries(rec.harvest as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isInteger(v) && v > 0) {
          farm.harvest[k.toLowerCase()] = v;
        }
      }
    }
  }

  const buffs: Record<BuffKey, number> = {
    jamukuat: 0,
    jimatcuan: 0,
    ramuanxp: 0,
    perisaibaja: 0,
  };
  if (obj.buffs && typeof obj.buffs === "object" && !Array.isArray(obj.buffs)) {
    const rec = obj.buffs as Record<string, unknown>;
    for (const key of BUFF_KEYS) {
      const val = rec[key];
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        buffs[key] = Math.floor(val);
      }
    }
  }

  const bossDamageTotal =
    typeof obj.bossDamageTotal === "number" &&
    Number.isFinite(obj.bossDamageTotal) &&
    obj.bossDamageTotal > 0
      ? Math.floor(obj.bossDamageTotal)
      : 0;

  const bossKills =
    typeof obj.bossKills === "number" && Number.isInteger(obj.bossKills) && obj.bossKills > 0
      ? obj.bossKills
      : 0;

  const bossMvpCount =
    typeof obj.bossMvpCount === "number" &&
    Number.isInteger(obj.bossMvpCount) &&
    obj.bossMvpCount > 0
      ? obj.bossMvpCount
      : 0;

  let petExpedition: PetExpeditionState | null = null;
  if (
    obj.petExpedition &&
    typeof obj.petExpedition === "object" &&
    !Array.isArray(obj.petExpedition)
  ) {
    const expObj = obj.petExpedition as Record<string, unknown>;
    const rawPet = typeof expObj.pet === "string" ? expObj.pet.toLowerCase() : "";
    if (
      (PET_TYPES as readonly string[]).includes(rawPet) &&
      typeof expObj.zoneId === "string" &&
      expObj.zoneId.trim().length > 0 &&
      typeof expObj.startedAt === "number" &&
      Number.isFinite(expObj.startedAt) &&
      typeof expObj.endsAt === "number" &&
      Number.isFinite(expObj.endsAt)
    ) {
      petExpedition = {
        pet: rawPet as PetType,
        zoneId: expObj.zoneId.trim().slice(0, 32),
        startedAt: Math.floor(expObj.startedAt),
        endsAt: Math.floor(expObj.endsAt),
      };
    }
  }

  const ownedThemesSet = new Set<ProfileThemeId>(["midnight"]);
  if (Array.isArray(obj.ownedThemes)) {
    for (const rawTheme of obj.ownedThemes) {
      if (typeof rawTheme === "string") {
        const norm = normalizeProfileThemeId(rawTheme);
        if (norm) ownedThemesSet.add(norm);
      }
    }
  }
  const parsedTheme =
    typeof obj.profileTheme === "string" ? normalizeProfileThemeId(obj.profileTheme) : null;
  const profileTheme: ProfileThemeId =
    parsedTheme && ownedThemesSet.has(parsedTheme) ? parsedTheme : "midnight";
  const ownedThemes = Array.from(ownedThemesSet);

  const dailyShopCrateBuy: DailyShopCrateBuyState = { dateKey: "", count: 0 };
  if (
    obj.dailyShopCrateBuy &&
    typeof obj.dailyShopCrateBuy === "object" &&
    !Array.isArray(obj.dailyShopCrateBuy)
  ) {
    const rawBuy = obj.dailyShopCrateBuy as Record<string, unknown>;
    if (typeof rawBuy.dateKey === "string") {
      dailyShopCrateBuy.dateKey = rawBuy.dateKey.slice(0, 16);
    }
    if (typeof rawBuy.count === "number" && Number.isInteger(rawBuy.count) && rawBuy.count > 0) {
      dailyShopCrateBuy.count = Math.min(1000, rawBuy.count);
    }
  }

  const dailyTransferOut: DailyTransferOutState = { dateKey: "", amount: "0" };
  if (
    obj.dailyTransferOut &&
    typeof obj.dailyTransferOut === "object" &&
    !Array.isArray(obj.dailyTransferOut)
  ) {
    const rawTf = obj.dailyTransferOut as Record<string, unknown>;
    if (typeof rawTf.dateKey === "string") {
      dailyTransferOut.dateKey = rawTf.dateKey.slice(0, 16);
    }
    if (typeof rawTf.amount === "string" && /^\d+$/.test(rawTf.amount)) {
      dailyTransferOut.amount = rawTf.amount;
    }
  }

  const dailyActivity: DailyActivityState = {
    dateKey: "",
    jobCount: 0,
    adventureCount: 0,
    shiftCount: 0,
    alchemyXp: 0,
    petCareXp: 0,
    worldBossHits: 0,
    paidSinkXp: 0,
    farmXp: 0,
    cookXp: 0,
    giveawayReceived: "0",
  };
  if (
    obj.dailyActivity &&
    typeof obj.dailyActivity === "object" &&
    !Array.isArray(obj.dailyActivity)
  ) {
    const rawAct = obj.dailyActivity as Record<string, unknown>;
    if (typeof rawAct.dateKey === "string") dailyActivity.dateKey = rawAct.dateKey.slice(0, 16);
    const readPositiveInt = (val: unknown, max: number) =>
      typeof val === "number" && Number.isInteger(val) && val > 0 ? Math.min(max, val) : 0;
    dailyActivity.jobCount = readPositiveInt(rawAct.jobCount, 100);
    dailyActivity.adventureCount = readPositiveInt(rawAct.adventureCount, 100);
    dailyActivity.shiftCount = readPositiveInt(rawAct.shiftCount, 20);
    dailyActivity.alchemyXp = readPositiveInt(rawAct.alchemyXp, 5_000);
    dailyActivity.petCareXp = readPositiveInt(rawAct.petCareXp, 5_000);
    dailyActivity.worldBossHits = readPositiveInt(rawAct.worldBossHits, 100);
    dailyActivity.paidSinkXp = readPositiveInt(rawAct.paidSinkXp, 20_000);
    dailyActivity.farmXp = readPositiveInt(rawAct.farmXp, 20_000);
    dailyActivity.cookXp = readPositiveInt(rawAct.cookXp, 5_000);
    if (typeof rawAct.giveawayReceived === "string" && /^\d+$/.test(rawAct.giveawayReceived)) {
      dailyActivity.giveawayReceived = rawAct.giveawayReceived;
    }
  }

  const autoWealthTaxDay =
    typeof obj.autoWealthTaxDay === "string" ? obj.autoWealthTaxDay.slice(0, 16) : "";
  const pendingWealthTax =
    typeof obj.pendingWealthTax === "string" && /^\d+$/.test(obj.pendingWealthTax)
      ? obj.pendingWealthTax
      : "0";

  const dailyShopRareBuy: DailyShopRareBuyState = { dateKey: "", berlian: 0, batutempa: 0 };
  if (obj.dailyShopRareBuy && typeof obj.dailyShopRareBuy === "object" && !Array.isArray(obj.dailyShopRareBuy)) {
    const rawRare = obj.dailyShopRareBuy as Record<string, unknown>;
    if (typeof rawRare.dateKey === "string") dailyShopRareBuy.dateKey = rawRare.dateKey.slice(0, 16);
    if (typeof rawRare.berlian === "number" && Number.isInteger(rawRare.berlian) && rawRare.berlian > 0) {
      dailyShopRareBuy.berlian = Math.min(100, rawRare.berlian);
    }
    if (typeof rawRare.batutempa === "number" && Number.isInteger(rawRare.batutempa) && rawRare.batutempa > 0) {
      dailyShopRareBuy.batutempa = Math.min(100, rawRare.batutempa);
    }
  }

  let activeFoodBuff: FoodBuffState | null = null;
  if (obj.activeFoodBuff && typeof obj.activeFoodBuff === "object" && !Array.isArray(obj.activeFoodBuff)) {
    const rawFood = obj.activeFoodBuff as Record<string, unknown>;
    if (
      typeof rawFood.id === "string" &&
      typeof rawFood.expiresAt === "number" &&
      Number.isFinite(rawFood.expiresAt) &&
      rawFood.expiresAt > 0
    ) {
      activeFoodBuff = {
        id: rawFood.id.slice(0, 32),
        label: typeof rawFood.label === "string" ? rawFood.label.slice(0, 64) : rawFood.id.slice(0, 32),
        expiresAt: Math.floor(rawFood.expiresAt),
        atkPct: typeof rawFood.atkPct === "number" && Number.isFinite(rawFood.atkPct) ? Math.max(0, Math.min(30, Math.floor(rawFood.atkPct))) : 0,
        defPct: typeof rawFood.defPct === "number" && Number.isFinite(rawFood.defPct) ? Math.max(0, Math.min(30, Math.floor(rawFood.defPct))) : 0,
        xpPct: typeof rawFood.xpPct === "number" && Number.isFinite(rawFood.xpPct) ? Math.max(0, Math.min(30, Math.floor(rawFood.xpPct))) : 0,
      };
    }
  }

  return {
    skills,
    farm,
    buffs,
    bossDamageTotal,
    bossKills,
    bossMvpCount,
    petExpedition,
    profileTheme,
    ownedThemes,
    dailyShopCrateBuy,
    dailyShopRareBuy,
    dailyTransferOut,
    dailyActivity,
    activeFoodBuff,
    autoWealthTaxDay,
    pendingWealthTax,
  };
}
