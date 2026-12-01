import type { GroupMemberProfile } from "@prisma/client";
import { toWibDateKey } from "../../../utils/wibDate";
import { resolveEffectiveLevel } from "../../member/level.service";
import { GACHA_CARD_MAP, type DailyQuestSpec } from "../rpgExpansionCatalog";
import type { MemberRpgState } from "../rpgState";

export function evaluateDailyQuestCompletion(
  profile: GroupMemberProfile,
  state: MemberRpgState,
  todayKey: string,
): Record<DailyQuestSpec["id"], boolean> {
  const absenDone =
    profile.lastDailyClaimAt !== null && toWibDateKey(profile.lastDailyClaimAt) === todayKey;

  let rpgActionsToday = 0;
  for (const ts of Object.values(state.cooldowns)) {
    if (ts > 0 && toWibDateKey(new Date(ts)) === todayKey) {
      rpgActionsToday += 1;
    }
  }
  const kerjaDone = rpgActionsToday >= 2;

  const activeToday =
    toWibDateKey(profile.lastActiveAt) === todayKey && profile.messageCount >= 5;
  const hasAssets =
    Object.keys(state.properties).length > 0 ||
    Object.keys(state.stocks).length > 0 ||
    Object.keys(state.cards).length > 0;
  const wargaDone = activeToday || hasAssets;

  const allDone = absenDone && kerjaDone && wargaDone;
  return {
    absen_harian: absenDone,
    pekerja_keras: kerjaDone,
    warga_aktif: wargaDone,
    bonus_semua: allDone,
  };
}

export function evaluateQualifiedAchievements(
  profile: GroupMemberProfile,
  state: MemberRpgState,
): Set<string> {
  const qualified = new Set<string>();
  const depositoPrincipal = state.deposito ? BigInt(state.deposito.principal) : 0n;
  const totalWealth = profile.moneyBalance + profile.bankBalance + depositoPrincipal;
  const totalProps = Object.values(state.properties).reduce((acc, qty) => acc + qty, 0);
  const uniqueCards = Object.keys(state.cards).length;
  const hasUrCard = Object.keys(state.cards).some((id) => GACHA_CARD_MAP.get(id)?.rarity === "UR");

  if (totalWealth >= 25_000_000n) qualified.add("jutawan");
  if (totalWealth >= 1_000_000_000n) qualified.add("miliarder");
  if (totalWealth >= 1_000_000_000_000n) qualified.add("triliuner");
  if (resolveEffectiveLevel(profile) >= 5) qualified.add("petualang");
  if (profile.experience >= 40_000) qualified.add("legenda_xp");
  if (totalProps >= 3) qualified.add("juragan_properti");
  if (Object.keys(state.stocks).length > 0 || Object.keys(state.crypto).length > 0) {
    qualified.add("investor_bursa");
  }
  if (uniqueCards >= 5) qualified.add("kolektor_kartu");
  if (hasUrCard) qualified.add("raja_kartu_ur");
  if (state.spouseJid !== null) qualified.add("pasangan_sah");
  if (state.customTitle !== null) qualified.add("sultan_berkelas");
  if (profile.messageCount >= 100) qualified.add("aktif_grup");

  return qualified;
}
