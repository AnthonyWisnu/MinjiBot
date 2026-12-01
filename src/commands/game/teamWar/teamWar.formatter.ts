import {
  WAR_DEFAULT_BET,
  WAR_MAX_BET,
  WAR_MIN_BET,
  WAR_VICTORY_BONUS_PER_WINNER,
  WAR_WIN_XP,
  type TeamWarSession,
  type WarAttackOutcome,
} from "../../../services/game/teamWar.service";
import { formatRupiah } from "../../../utils/currency";
import { tagOf } from "./teamWar.helpers";

export function formatWarBoard(session: TeamWarSession): string {
  const teamA = session.fighters.filter((f) => f.team === "a");
  const teamB = session.fighters.filter((f) => f.team === "b");

  const renderTeam = (members: TeamWarSession["fighters"]): string[] => {
    if (members.length === 0) {
      return ["  (Belum ada anggota)"];
    }
    return members.map((f) => {
      const state = f.hp > 0 ? `HP ${String(f.hp)}/100` : "TUMBANG";
      return `  • ${tagOf(f.userJid)} [${state}] (Swd Lv.${String(f.swordLevel)} | Arm Lv.${String(f.armorLevel)})`;
    });
  };

  return ["*Tim A:*", ...renderTeam(teamA), "*Tim B:*", ...renderTeam(teamB)].join("\n");
}

export function buildWarGuide(): string {
  return [
    "*── [ PERANG TIM (.war) ] ──*",
    `Taruhan : ${formatRupiah(WAR_MIN_BET)} - ${formatRupiah(WAR_MAX_BET)}`,
    `Bonus   : Pot lawan + Bonus Kemenangan ${formatRupiah(WAR_VICTORY_BONUS_PER_WINNER)}/pemain!`,
    "",
    "*Perintah:*",
    `• *.war buat [taruhan]* : Buat lobby (default ${formatRupiah(WAR_DEFAULT_BET)})`,
    "• *.war join a*         : Gabung Tim A",
    "• *.war join b*         : Gabung Tim B",
    "• *.war mulai*          : Mulai perang (Host)",
    "• *.attack @lawan*      : Serang anggota tim lawan",
    "• *.war status*         : Cek HP & tim saat ini",
    "• *.war batal*          : Batalkan sesi (Host/Admin)",
  ].join("\n");
}

export function formatAttackOutcomeReply(outcome: WarAttackOutcome): {
  text: string;
  mentions: string[];
} {
  if (outcome.winningTeam) {
    const winnerMentions = outcome.winnerJids.map(tagOf).join(", ");
    const allMentions = [
      ...new Set([
        outcome.attackerJid,
        outcome.targetJid,
        ...outcome.winnerJids,
        ...outcome.loserJids,
      ]),
    ];

    return {
      text: [
        `*── [ TIM ${outcome.winningTeam.toUpperCase()} MENANG PERANG! ] ──*`,
        `${tagOf(outcome.attackerJid)} melancarkan serangan penghabisan (-${String(outcome.damage)} HP) ke ${tagOf(outcome.targetJid)}!`,
        "",
        `Pemenang : ${winnerMentions}`,
        `Hadiah   : ${formatRupiah(outcome.rewardPerWinner)} + ${String(outcome.winnerXpGained ?? WAR_WIN_XP)} XP / pemain`,
      ].join("\n"),
      mentions: allMentions,
    };
  }

  const statusLine = outcome.targetEliminated
    ? `${tagOf(outcome.targetJid)} *TUMBANG* (0/100 HP)!`
    : `Sisa HP ${tagOf(outcome.targetJid)}: *${String(outcome.targetHpAfter)}/100*`;

  return {
    text: [
      "*── [ SERANGAN PERANG ] ──*",
      `${tagOf(outcome.attackerJid)} menyerang ${tagOf(outcome.targetJid)} sebesar *-${String(outcome.damage)} HP*!`,
      statusLine,
    ].join("\n"),
    mentions: [outcome.attackerJid, outcome.targetJid],
  };
}
