import type {
  ClanBuffResult,
  ClanUpgradeResult,
  ClanWarResult,
} from "../../../services/rpg/politicsClanAnalytics.service";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { tagOf } from "./politicsContext";

export function formatClanUpgradeMessage(res: ClanUpgradeResult): string {
  return [
    uiHeader("UPGRADE MARKAS GENG"),
    uiBoldField("Geng", res.clanName),
    uiField("Level", `Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}*`),
    uiField("Biaya Kas", `-${formatRupiah(res.costPaid)}`),
    uiField("Sisa Kas", formatRupiah(res.remainingTreasury)),
    uiBoldField("Bonus War", `+${String(res.warPowerBonusPercent)}% Power Tim`),
    uiBoldField("Durasi Buff", `${String(res.buffDurationMinutes)} menit (.gengbuff)`),
  ].join("\n");
}

export function formatClanBuffMessage(res: ClanBuffResult): string {
  return [
    uiHeader("BUFF MARKAS GENG AKTIF"),
    uiBoldField("Geng", `${res.clanName} (Lv.${String(res.clanLevel)})`),
    uiBoldField("HP Pulih", `${String(res.hpAfter)} / 100`),
    uiBoldField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiField("Jamu Kuat", `+35% Power (+${String(res.buffMinutesAdded)} mnt | sisa ${formatRemainingDuration(res.jamuRemainingMs)})`),
  ].join("\n");
}

export function formatClanWarMessage(res: ClanWarResult): { text: string; mentions: string[] } {
  const mentions = Array.from(
    new Set(
      [res.attackerMvpJid, res.defenderMvpJid, ...res.rewardedMemberJids.slice(0, 6)].filter(
        (v): v is string => Boolean(v),
      ),
    ),
  );

  return {
    text: [
      uiHeader("HASIL PERANG GENG"),
      `*${res.attackerClanName}* (Lv.${String(res.attackerLevel)}, ${String(res.attackerMemberCount)} org) vs *${res.defenderClanName}* (Lv.${String(res.defenderLevel)}, ${String(res.defenderMemberCount)} org)`,
      "",
      uiField("Power Penyerang", `*${res.attackerPower.toLocaleString("id-ID")}*${res.attackerMvpJid ? ` (MVP: ${tagOf(res.attackerMvpJid)})` : ""}`),
      uiField("Power Bertahan", `*${res.defenderPower.toLocaleString("id-ID")}*${res.defenderMvpJid ? ` (MVP: ${tagOf(res.defenderMvpJid)})` : ""}`),
      "",
      uiField("Pemenang", `*${res.winnerClanName}* (Total Menang: ${String(res.winnerWarWins)}x)`),
      uiBoldField("Rampasan Kas", `+${formatRupiah(res.treasuryLoot)} dari ${res.loserClanName}`),
      ...(res.warTax && res.warTax > 0n
        ? [uiField("Pajak Perang (10%)", `-${formatRupiah(res.warTax)} (Kas Negara)`)]
        : []),
      uiField("Kas Pemenang", formatRupiah(res.winnerTreasuryAfter)),
      uiField("Bonus Anggota", `+${formatCompactRupiah(res.memberBonusMoney)} & +${String(res.memberBonusXp)} XP (${String(res.rewardedMemberJids.length)} org)`),
    ].join("\n"),
    mentions,
  };
}
