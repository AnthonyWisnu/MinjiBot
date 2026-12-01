import type {
  PendingPetArenaChallenge,
  PetArenaFighterSummary,
  PetArenaResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatRupiah } from "../../../utils/currency";
import { tagOf } from "./arenaContext";

export function formatPetPowerBreakdown(pet: PetArenaFighterSummary): string {
  const stageText = pet.stage !== undefined ? ` | Stage ${String(pet.stage)}` : "";
  const header = `*${pet.label}* (Lv.${String(pet.level)}${stageText})`;
  if (
    pet.basePower !== undefined &&
    pet.tierBonus !== undefined &&
    pet.roll !== undefined
  ) {
    return `${header}\n   └ Power Total *${String(pet.power)}* = Base Lv/Stage *${String(pet.basePower)}* + Tier *${String(pet.tierBonus)}* + Roll *${String(pet.roll)}*`;
  }
  if (pet.basePower !== undefined && pet.tierBonus !== undefined) {
    return `${header}\n   └ Static Power *${String(pet.power)}* (Base Lv/Stage *${String(pet.basePower)}* + Tier *${String(pet.tierBonus)}* + Roll Arena 10..45 saat bertarung)`;
  }
  return `${header} (Power ${String(pet.power)})`;
}

export function formatPetArenaResultMessage(res: PetArenaResult): string {
  const lvlUpNote = res.winnerPetLeveledUp
    ? ` (*NAIK KE LV.${String(res.winnerPetNewLevel)}!*)`
    : "";

  return [
    "*── [ ARENA SABUNG PET ] ──*",
    `${tagOf(res.challengerJid)} : ${formatPetPowerBreakdown(res.challengerPet)}`,
    `${tagOf(res.opponentJid)} : ${formatPetPowerBreakdown(res.opponentPet)}`,
    "",
    `JUARA : ${tagOf(res.winnerJid)} (+${formatRupiah(res.bet)} & +${String(res.winnerXpGained ?? 30)} XP)`,
    `Pet Menang: +${String(res.winnerPetExpGained)} Pet EXP${lvlUpNote}`,
    `Dompet Juara: ${formatRupiah(res.winnerMoney)}`,
  ].join("\n");
}

export function formatPetArenaChallengeMessage(pending: PendingPetArenaChallenge): string {
  return [
    "*── [ TANTANGAN SABUNG PET ] ──*",
    `${tagOf(pending.challengerJid)} menantang ${tagOf(pending.opponentJid)} bertarung di Arena Pet!`,
    `Taruhan : *${formatRupiah(pending.bet)}*`,
    "Waktu   : 3 menit",
    "Arena   : ❓ _Statistik & kekuatan pet dirahasiakan sampai tantangan diterima!_",
    "",
    `${tagOf(pending.opponentJid)} ketik *.sabungpet terima* atau *.sabungpet tolak*!`,
  ].join("\n");
}
