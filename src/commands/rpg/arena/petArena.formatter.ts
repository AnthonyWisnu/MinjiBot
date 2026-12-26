import type {
  PendingPetArenaChallenge,
  PetArenaFighterSummary,
  PetArenaResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatRupiah } from "../../../utils/currency";
import { uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { tagOf } from "./arenaContext";

export function formatPetPowerBreakdown(pet: PetArenaFighterSummary): string {
  const stageText = pet.stage !== undefined ? ` | Stage ${String(pet.stage)}` : "";
  const header = `*${pet.label}* (Lv.${String(pet.level)}${stageText})`;
  if (
    pet.basePower !== undefined &&
    pet.tierBonus !== undefined &&
    pet.roll !== undefined
  ) {
    return `${header}\n  Power Total *${String(pet.power)}* (Base ${String(pet.basePower)} + Tier ${String(pet.tierBonus)} + Roll ${String(pet.roll)})`;
  }
  if (pet.basePower !== undefined && pet.tierBonus !== undefined) {
    return `${header}\n  Static Power *${String(pet.power)}* (Base ${String(pet.basePower)} + Tier ${String(pet.tierBonus)} + Roll Arena 10..45)`;
  }
  return `${header} (Power ${String(pet.power)})`;
}

export function formatPetArenaResultMessage(res: PetArenaResult): string {
  const lvlUpNote = res.winnerPetLeveledUp
    ? ` (*NAIK KE LV.${String(res.winnerPetNewLevel)}*)`
    : "";

  return [
    uiHeader("ARENA SABUNG PET"),
    `${tagOf(res.challengerJid)}: ${formatPetPowerBreakdown(res.challengerPet)}`,
    `${tagOf(res.opponentJid)}: ${formatPetPowerBreakdown(res.opponentPet)}`,
    "",
    uiField("JUARA", `${tagOf(res.winnerJid)} (+${formatRupiah(res.bet)} & +${String(res.winnerXpGained ?? 30)} XP)`),
    uiField("Pet Menang", `+${String(res.winnerPetExpGained)} Pet EXP${lvlUpNote}`),
    uiField("Dompet Juara", formatRupiah(res.winnerMoney)),
  ].join("\n");
}

export function formatPetArenaChallengeMessage(pending: PendingPetArenaChallenge): string {
  return [
    uiHeader("TANTANGAN SABUNG PET"),
    `${tagOf(pending.challengerJid)} menantang ${tagOf(pending.opponentJid)} bertarung di Arena Pet.`,
    uiField("Taruhan", `*${formatRupiah(pending.bet)}*`),
    uiField("Waktu", "3 menit"),
    uiField("Arena", "Statistik pet dirahasiakan sampai tantangan diterima."),
    "",
    `${tagOf(pending.opponentJid)}, balas tantangan:`,
    uiQuickNav([".sabungpet terima", ".sabungpet tolak"]),
  ].join("\n");
}
