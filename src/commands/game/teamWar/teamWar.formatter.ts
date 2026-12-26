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
import { uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./teamWar.helpers";

export function formatWarBoard(session: TeamWarSession): string {
  const teamA = session.fighters.filter((f) => f.team === "a");
  const teamB = session.fighters.filter((f) => f.team === "b");

  const renderTeam = (members: TeamWarSession["fighters"]): string[] => {
    if (members.length === 0) return [uiBullet("(Belum ada anggota)")];
    return members.map((f) => {
      const state = f.hp > 0 ? `HP ${String(f.hp)}/100` : "TUMBANG";
      return uiBullet(`${tagOf(f.userJid)} [${state}] (Pedang Lv.${String(f.swordLevel)} · Armor Lv.${String(f.armorLevel)})`);
    });
  };

  return [uiSection("Tim A"), ...renderTeam(teamA), uiSection("Tim B"), ...renderTeam(teamB)].join("\n");
}

export function buildWarGuide(): string {
  return [
    uiHeader("PERANG TIM (.war)"),
    uiField("Taruhan", `${formatRupiah(WAR_MIN_BET)} - ${formatRupiah(WAR_MAX_BET)}`),
    uiField("Bonus", `Pot lawan + Bonus Kemenangan ${formatRupiah(WAR_VICTORY_BONUS_PER_WINNER)}/pemain`),
    "",
    uiSection("Perintah"),
    uiBullet(`*.war buat [taruhan]* · Buat lobi (default ${formatRupiah(WAR_DEFAULT_BET)})`),
    uiBullet("*.war join a* · Gabung Tim A"),
    uiBullet("*.war join b* · Gabung Tim B"),
    uiBullet("*.war mulai* · Mulai perang (Host)"),
    uiBullet("*.attack @lawan* · Serang anggota tim lawan"),
    uiBullet("*.war status* · Cek HP & tim saat ini"),
    uiBullet("*.war batal* · Batalkan sesi (Host/Admin)"),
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
        uiHeader(`TIM ${outcome.winningTeam.toUpperCase()} MENANG PERANG`),
        `${tagOf(outcome.attackerJid)} melancarkan serangan penghabisan (-${String(outcome.damage)} HP) ke ${tagOf(outcome.targetJid)}.`,
        "",
        uiField("Pemenang", winnerMentions),
        uiField("Hadiah", `${formatRupiah(outcome.rewardPerWinner)} + ${String(outcome.winnerXpGained ?? WAR_WIN_XP)} XP / pemain`),
      ].join("\n"),
      mentions: allMentions,
    };
  }

  const statusLine = outcome.targetEliminated
    ? `${tagOf(outcome.targetJid)} *TUMBANG* (0/100 HP)`
    : `Sisa HP ${tagOf(outcome.targetJid)}: *${String(outcome.targetHpAfter)}/100*`;

  return {
    text: [
      uiHeader("SERANGAN PERANG"),
      `${tagOf(outcome.attackerJid)} menyerang ${tagOf(outcome.targetJid)} sebesar *-${String(outcome.damage)} HP*.`,
      statusLine,
    ].join("\n"),
    mentions: [outcome.attackerJid, outcome.targetJid],
  };
}
