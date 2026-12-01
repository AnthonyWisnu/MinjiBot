import { CAREER_MAP, STARTUP_MIN_PLAYER_LEVEL } from "../../careerPrestigeCatalog";
import { P2P_MIN_ACCOUNT_AGE_MS, P2P_MIN_LEVEL } from "../p2pSecurity.guard";
import { PET_TYPES, TOOL_TYPES, type MemberRpgState } from "../../rpgState";
import type { CooldownEntry } from "./rpgEconomy.types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CooldownVisibilityContext {
  effectiveLevel: number;
  accountAgeMs: number;
  state: MemberRpgState;
}

function evaluateVisibility(
  key: string,
  ctx: CooldownVisibilityContext,
): { unlocked: boolean; relevant: boolean; lockReason?: string } {
  const { effectiveLevel, accountAgeMs, state } = ctx;
  const minCombatGear = Math.min(state.tools.sword.level, state.tools.armor.level);
  const petsLv40Count = PET_TYPES.filter((p) => state.pets[p].level >= 40).length;
  const hasDivine40 = TOOL_TYPES.some(
    (t) => state.tools[t].level >= 40 && state.tools[t].enchant?.tier === "divine",
  );
  const hasAnyPet = PET_TYPES.some((p) => state.pets[p].level > 0);
  const hasStocks = Object.values(state.stocks).some((s) => s.lots > 0);
  const hasProperties = Object.values(state.properties).some((q) => q > 0);
  const p2pOk = effectiveLevel >= P2P_MIN_LEVEL && accountAgeMs >= P2P_MIN_ACCOUNT_AGE_MS;

  switch (key) {
    case "ojek":
      return { unlocked: effectiveLevel >= 5, relevant: effectiveLevel >= 5, lockReason: "Min Lv.5" };
    case "kerja":
    case "adventure":
      return { unlocked: effectiveLevel >= 10, relevant: effectiveLevel >= 10, lockReason: "Min Lv.10" };
    case "mancing":
      return { unlocked: effectiveLevel >= 16, relevant: effectiveLevel >= 16, lockReason: "Min Lv.16" };
    case "berburu":
      return { unlocked: effectiveLevel >= 22, relevant: effectiveLevel >= 22, lockReason: "Min Lv.22" };
    case "korupsi":
      return { unlocked: effectiveLevel >= 25, relevant: effectiveLevel >= 25, lockReason: "Min Lv.25" };
    case "nambang":
      return { unlocked: effectiveLevel >= 30, relevant: effectiveLevel >= 30, lockReason: "Min Lv.30" };
    case "megakorupsi":
      return { unlocked: effectiveLevel >= 75, relevant: effectiveLevel >= 75, lockReason: "Min Lv.75" };
    case "spin_day":
      return { unlocked: effectiveLevel >= 5, relevant: effectiveLevel >= 5, lockReason: "Min Lv.5" };
    case "weekly":
      return { unlocked: accountAgeMs >= 7 * DAY_MS, relevant: accountAgeMs >= 7 * DAY_MS, lockReason: "Usia akun 7 hari" };
    case "monthly":
      return { unlocked: accountAgeMs >= 14 * DAY_MS, relevant: accountAgeMs >= 14 * DAY_MS, lockReason: "Usia akun 14 hari" };
    case "berbisnis":
    case "sedekah":
      return { unlocked: p2pOk, relevant: p2pOk, lockReason: "Min Lv.15 & Usia akun 24 jam" };
    case "career_shift": {
      const req = state.career ? (CAREER_MAP.get(state.career.jobId)?.minLevel ?? 1) : 1;
      const ok = state.career !== null && effectiveLevel >= req;
      return { unlocked: state.career !== null, relevant: ok, lockReason: state.career ? `Min Lv.${String(req)}` : "Belum melamar karir (.karir)" };
    }
    case "startup_dividend":
      return {
        unlocked: effectiveLevel >= STARTUP_MIN_PLAYER_LEVEL && state.startup !== null,
        relevant: state.startup !== null && effectiveLevel >= STARTUP_MIN_PLAYER_LEVEL,
        lockReason: `Min Lv.${String(STARTUP_MIN_PLAYER_LEVEL)} & punya Startup`,
      };
    case "stock_dividend":
      return { unlocked: hasStocks, relevant: hasStocks, lockReason: "Belum punya saham (.saham)" };
    case "panen":
      return { unlocked: hasProperties, relevant: hasProperties, lockReason: "Belum punya properti (.properti)" };
    case "pet_expedition":
      return { unlocked: hasAnyPet, relevant: hasAnyPet, lockReason: "Belum punya pet (.petshop)" };
    case "sabungpet":
      return { unlocked: hasAnyPet && p2pOk, relevant: hasAnyPet && p2pOk, lockReason: "Punya pet, Lv.15 & Usia 24j" };
    case "panenladang":
      return { unlocked: true, relevant: state.farm.plots.length > 0, lockReason: "Belum tanam bibit (.ladang)" };
    case "npc_date": {
      const hasPartner = state.npcRomance.partners.length > 0;
      return { unlocked: hasPartner, relevant: hasPartner, lockReason: "Belum punya pasangan NPC (.tembaknpc)" };
    }
    case "fight_titan":
      return { unlocked: minCombatGear >= 15, relevant: minCombatGear >= 15, lockReason: "Sword & Armor Lv.15+" };
    case "fight_monarch":
      return { unlocked: minCombatGear >= 25, relevant: minCombatGear >= 25, lockReason: "Sword & Armor Lv.25+" };
    case "fight_overlord":
      return { unlocked: minCombatGear >= 35, relevant: minCombatGear >= 35, lockReason: "Sword & Armor Lv.35+" };
    case "fight_chrono_warden":
      return {
        unlocked: effectiveLevel >= 120 && minCombatGear >= 40 && petsLv40Count >= 3,
        relevant: effectiveLevel >= 120 && minCombatGear >= 40 && petsLv40Count >= 3,
        lockReason: "Lv.120, Gear Lv.40, 3 Pet Lv.40",
      };
    case "fight_celestial_sovereign":
      return {
        unlocked: effectiveLevel >= 160 && minCombatGear >= 45 && petsLv40Count >= 3 && hasDivine40,
        relevant: effectiveLevel >= 160 && minCombatGear >= 45 && petsLv40Count >= 3 && hasDivine40,
        lockReason: "Lv.160, Gear Lv.45, 3 Pet Lv.40, Divine",
      };
    default:
      return { unlocked: true, relevant: true };
  }
}

export function applyCooldownVisibility(
  entries: readonly CooldownEntry[],
  ctx: CooldownVisibilityContext,
): CooldownEntry[] {
  return entries.map((entry) => {
    const status = evaluateVisibility(entry.key, ctx);
    return {
      ...entry,
      unlocked: status.unlocked,
      relevant: status.relevant,
      ...(status.lockReason ? { lockReason: status.lockReason } : {}),
    };
  });
}
