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
import { tagOf } from "./politicsContext";

export function formatClanUpgradeMessage(res: ClanUpgradeResult): string {
  return [
    "*── [ UPGRADE MARKAS GENG ] ──*",
    `Geng       : *${res.clanName}*`,
    `Level      : Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}*`,
    `Biaya Kas  : -${formatRupiah(res.costPaid)}`,
    `Sisa Kas   : ${formatRupiah(res.remainingTreasury)}`,
    `Bonus War  : *+${String(res.warPowerBonusPercent)}%* Power Tim`,
    `Durasi Buff: *${String(res.buffDurationMinutes)} menit* (.gengbuff)`,
  ].join("\n");
}

export function formatClanBuffMessage(res: ClanBuffResult): string {
  return [
    "*── [ BUFF MARKAS GENG AKTIF ] ──*",
    `Geng       : *${res.clanName}* (Lv.${String(res.clanLevel)})`,
    `HP Pulih   : *${String(res.hpAfter)} / 100*`,
    `Bonus XP   : *+${String(res.xpGained)} XP*`,
    `Jamu Kuat  : +35% Power (+${String(res.buffMinutesAdded)} mnt | sisa ${formatRemainingDuration(res.jamuRemainingMs)})`,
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
      "*── [ HASIL PERANG GENG ] ──*",
      `*${res.attackerClanName}* (Lv.${String(res.attackerLevel)}, ${String(res.attackerMemberCount)} org) vs *${res.defenderClanName}* (Lv.${String(res.defenderLevel)}, ${String(res.defenderMemberCount)} org)`,
      "",
      `Power Penyerang : *${res.attackerPower.toLocaleString("id-ID")}*${res.attackerMvpJid ? ` (MVP: ${tagOf(res.attackerMvpJid)})` : ""}`,
      `Power Bertahan  : *${res.defenderPower.toLocaleString("id-ID")}*${res.defenderMvpJid ? ` (MVP: ${tagOf(res.defenderMvpJid)})` : ""}`,
      "",
      `Pemenang        : *${res.winnerClanName}* (Total Menang: ${String(res.winnerWarWins)}x)`,
      `Rampasan Kas    : *+${formatRupiah(res.treasuryLoot)}* dari ${res.loserClanName}`,
      `Kas Pemenang    : ${formatRupiah(res.winnerTreasuryAfter)}`,
      `Bonus Anggota   : +${formatCompactRupiah(res.memberBonusMoney)} & +${String(res.memberBonusXp)} XP (${String(res.rewardedMemberJids.length)} org)`,
    ].join("\n"),
    mentions,
  };
}
