import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { GLOBAL_BOSS_RECOVERY_MS } from "../cooldownCatalog";
import {
  ENCHANT_CHRONO_EDGE_CD_PCT,
  PET_LABELS,
  type SOLO_ENDGAME_BOSS_SPECS,
} from "../rpgCatalog";
import {
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  PET_TYPES,
  TOOL_TYPES,
  type MemberRpgState,
  type SoloEndgameBossId,
} from "../rpgState";
import { MIN_HP_FOR_COMBAT } from "./infinite.constants";

export function getEffectiveActionCooldownMs(state: MemberRpgState, baseCooldownMs: number): number {
  const sword = state.tools.sword;
  if (sword.level > 0 && sword.durability > 0 && sword.enchant?.id === "chrono_edge") {
    const cutPct = ENCHANT_CHRONO_EDGE_CD_PCT[sword.enchant.tier];
    return Math.max(60_000, Math.round((baseCooldownMs * (100 - cutPct)) / 100));
  }
  return baseCooldownMs;
}

export function validateSoloBossEntry(
  state: MemberRpgState,
  playerLevel: number,
  endgameSpec: (typeof SOLO_ENDGAME_BOSS_SPECS)[SoloEndgameBossId] | null,
  bossTitle: string,
  cooldownKey: string,
  baseCooldownMs: number,
  nowMs: number,
): void {
  const jailRem = getRemainingJailMs(state, nowMs);
  if (jailRem > 0) {
    throw new AppUserError(
      `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa menantang boss sebelum bebas atau ketik *.bebaspenjara*.`,
    );
  }
  const ugdRem = getRemainingUgdMs(state, nowMs);
  if (ugdRem > 0) {
    throw new AppUserError(`Kamu sedang dirawat di UGD! Tunggu *${formatRemainingDuration(ugdRem)}* lagi.`);
  }
  if (state.hp < MIN_HP_FOR_COMBAT) {
    throw new AppUserError(
      `HP kamu terlalu kritis (${String(state.hp)}/100)! Pakai *.heal* atau *.makan* dulu sebelum melawan ${bossTitle}.`,
    );
  }
  if (state.lastSoloBossAt > 0 && nowMs - state.lastSoloBossAt < GLOBAL_BOSS_RECOVERY_MS) {
    const recRem = GLOBAL_BOSS_RECOVERY_MS - (nowMs - state.lastSoloBossAt);
    throw new AppUserError(
      `Tubuhmu masih memulihkan stamina Boss (*Global Recovery ${formatRemainingDuration(GLOBAL_BOSS_RECOVERY_MS)}*)! Istirahat *${formatRemainingDuration(recRem)}* lagi.`,
    );
  }
  if (endgameSpec) {
    if (
      state.tools.sword.level < endgameSpec.minGearLevel ||
      state.tools.armor.level < endgameSpec.minGearLevel
    ) {
      throw new AppUserError(
        `Untuk menantang *${endgameSpec.bossName}*, Sword & Armor harus minimal *Lv.${String(endgameSpec.minGearLevel)}*!\n(Saat ini: Sword Lv.${String(state.tools.sword.level)}, Armor Lv.${String(state.tools.armor.level)})`,
      );
    }
    if (endgameSpec.minPlayerLevel && playerLevel < endgameSpec.minPlayerLevel) {
      throw new AppUserError(
        `Untuk menantang *${endgameSpec.bossName}*, Level akun harus minimal *Lv.${String(endgameSpec.minPlayerLevel)}* (saat ini: Lv.${String(playerLevel)}).`,
      );
    }
    if (endgameSpec.minPetsLevel40Count) {
      const reqCount = endgameSpec.minPetsLevel40Count;
      const qualifiedCount = PET_TYPES.filter((p) => state.pets[p].level >= 40).length;
      if (qualifiedCount < reqCount) {
        throw new AppUserError(
          `Untuk menantang *${endgameSpec.bossName}*, minimal *${String(reqCount)} Pet* harus mencapai *Lv.40* (saat ini baru ${String(qualifiedCount)}/${String(reqCount)} pet Lv.40+).`,
        );
      }
    }
    if (endgameSpec.minAllPetsLevel) {
      const reqPetLv = endgameSpec.minAllPetsLevel;
      const missingPets = PET_TYPES.filter((p) => state.pets[p].level < reqPetLv);
      if (missingPets.length > 0) {
        const list = missingPets.map((p) => `${PET_LABELS[p]} (Lv.${String(state.pets[p].level)})`).join(", ");
        throw new AppUserError(
          `Untuk menantang *${endgameSpec.bossName}*, semua 6 Pet harus minimal *Lv.${String(reqPetLv)}*! Belum memenuhi: ${list}.`,
        );
      }
    }
    if (endgameSpec.requireDivineEnchant) {
      const hasDivine = TOOL_TYPES.some(
        (t) => state.tools[t].level >= 40 && state.tools[t].enchant?.tier === "divine",
      );
      if (!hasDivine) {
        throw new AppUserError(
          `Untuk menantang *${endgameSpec.bossName}*, minimal 1 alat harus memiliki Enchant tier *Divine* (alat Lv.40+)!`,
        );
      }
    }
  }
  const cdMs = getEffectiveActionCooldownMs(state, baseCooldownMs);
  const cdRem = getRemainingCooldownMs(state, cooldownKey, cdMs, nowMs);
  if (cdRem > 0) {
    throw new AppUserError(
      `Tenagamu masih pulih dari pertarungan *${bossTitle}*! Bisa menantang lagi dalam *${formatRemainingDuration(cdRem)}*.`,
    );
  }
}
