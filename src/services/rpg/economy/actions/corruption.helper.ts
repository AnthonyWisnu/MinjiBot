import type { GroupMemberProfile } from "@prisma/client";
import { maxBigInt, minBigInt, percentOfBigInt } from "../../../../utils/currency";
import type { CorruptionPetSynergy } from "../../rpgCatalog";
import { computeMemberNetWorthBreakdown } from "../../netWorth";
import { isInsuranceActive, type MemberRpgState } from "../../rpgState";

export interface CorruptionFineOutcome {
  rawFine: bigint;
  walletDebit: bigint;
  bankDebit: bigint;
  paidFine: bigint;
  unpaidShortfall: bigint;
  hasLawyer: boolean;
}

export function computeCorruptionOttFine(
  profile: GroupMemberProfile,
  state: MemberRpgState,
  synergy: CorruptionPetSynergy,
  mega: boolean,
  now: Date,
): CorruptionFineOutcome {
  const nowMs = now.getTime();
  const netWorth = computeMemberNetWorthBreakdown(profile, now).netWorth;
  const totalLiquid = profile.moneyBalance + profile.bankBalance;
  const liquidBasedFine = percentOfBigInt(totalLiquid, 15);
  const netWorthBasedFine = percentOfBigInt(netWorth, 3);
  const minFineFloor = mega ? 350_000n : 100_000n;
  const maxFineCap = mega ? 12_000_000n : 4_000_000n;

  const baseUncapped = maxBigInt(minFineFloor, liquidBasedFine, netWorthBasedFine);
  const baseFine = minBigInt(maxFineCap, baseUncapped);

  const hasLawyer = isInsuranceActive(state, "pengacara", nowMs);
  const totalFineDiscountPct = Math.min(
    55,
    (hasLawyer ? 35 : 0) + synergy.griffinFineDiscountPct,
  );
  const rawFine =
    totalFineDiscountPct > 0
      ? (baseFine * BigInt(100 - totalFineDiscountPct)) / 100n
      : baseFine;

  const walletDebit = minBigInt(profile.moneyBalance, rawFine);
  const bankDebit = minBigInt(profile.bankBalance, rawFine - walletDebit);
  const paidFine = walletDebit + bankDebit;
  const unpaidShortfall = rawFine > paidFine ? rawFine - paidFine : 0n;

  return {
    rawFine,
    walletDebit,
    bankDebit,
    paidFine,
    unpaidShortfall,
    hasLawyer,
  };
}

export function buildCorruptionSuccessNotes(
  syndicateLabel: string | null,
  synergy: CorruptionPetSynergy,
  skillBonusRate: number,
): string | null {
  const perkNotes: string[] = [];
  if (syndicateLabel) perkNotes.push(syndicateLabel);
  if (synergy.ownedCount > 0) {
    perkNotes.push(
      `Tim ${String(synergy.ownedCount)}/6 Pet (+${String(Math.round(synergy.successRateBonus * 100))}% Anti-OTT)`,
    );
  }
  if (synergy.kyubiMoneyPct > 0) perkNotes.push(`Kyubi +${String(synergy.kyubiMoneyPct)}%`);
  if (synergy.centaurMoneyPct > 0) perkNotes.push(`Centaur +${String(synergy.centaurMoneyPct)}%`);
  if (synergy.nagaMoneyPct > 0) perkNotes.push(`Naga +${String(synergy.nagaMoneyPct)}%`);
  if (synergy.phonixXpPct > 0) perkNotes.push(`Phonix +${String(synergy.phonixXpPct)}% XP`);
  if (synergy.kucingCrateBonus > 0) {
    perkNotes.push(`Kucing +${String(Math.round(synergy.kucingCrateBonus * 100))}% Crate`);
  }
  if (skillBonusRate > 0) {
    perkNotes.push(`CHA/LUK +${String(Math.round(skillBonusRate * 100))}% Rate`);
  }
  return perkNotes.length > 0 ? perkNotes.join(" · ") : null;
}

export function buildCorruptionOttNotes(
  synergy: CorruptionPetSynergy,
  baseJailMinutes: number,
  jailMinutes: number,
): string | null {
  const ottPerkNotes: string[] = [];
  if (synergy.griffinFineDiscountPct > 0) {
    ottPerkNotes.push(`Griffin -${String(synergy.griffinFineDiscountPct)}% Denda`);
  }
  if (synergy.centaurJailReductionMin > 0) {
    ottPerkNotes.push(`Centaur -${String(baseJailMinutes - jailMinutes)}m Tahanan`);
  }
  if (synergy.phonixOttBonusXp > 0) {
    ottPerkNotes.push(`Phonix +${String(synergy.phonixOttBonusXp)} XP`);
  }
  return ottPerkNotes.length > 0 ? ottPerkNotes.join(" · ") : null;
}
