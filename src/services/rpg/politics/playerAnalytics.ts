import { roleGuard } from "../../../guards/roleGuard";
import { parseClanMembers } from "../../../repositories/groupClan.repository";
import { normalizeUserJid } from "../../../utils/jid";
import { resolveRank } from "../../member/rank.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { CAREER_MAP } from "../careerPrestigeCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import { getSpentSkillPoints, getTotalSkillPointsForLevel, parseRpgState } from "../rpgState";
import { HISTORY_DEFAULT_LIMIT, HISTORY_MAX_LIMIT } from "./politics.constants";
import type {
  TransactionHistoryResult,
  PlayerStatisticsResult,
  HallOfFameSnapshot,
} from "./playerAnalytics.types";
import { getTransactionTypeLabel } from "./politics.rules";
import { PlayerComparison } from "./playerComparison";

export abstract class PlayerAnalytics extends PlayerComparison {
  async getTransactionHistory(
    groupJid: string,
    userJid: string,
    requestedLimit: number = HISTORY_DEFAULT_LIMIT,
  ): Promise<TransactionHistoryResult> {
    const normUser = normalizeUserJid(userJid);
    const limit = Math.max(1, Math.min(HISTORY_MAX_LIMIT, Math.floor(requestedLimit)));
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, normUser);
    if (!profile) {
      return { userJid: normUser, limit, entries: [] };
    }

    const rows = await this.txRepo.listByProfile(profile.id, limit);
    return {
      userJid: normUser,
      limit,
      entries: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        asset: row.asset,
        type: row.type,
        label: getTransactionTypeLabel(row.type),
        amount: row.amount,
        note: row.note,
      })),
    };
  }

  async getPlayerStatistics(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PlayerStatisticsResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();
    const [profile, clan, wealthRank, xpRank, levelRank] = await Promise.all([
      this.profileRepo.findOrCreate(groupJid, normUser),
      this.clanRepo.findByMember(groupJid, normUser),
      this.profileRepo.getPositionByWealth(groupJid, normUser),
      this.profileRepo.getPositionByExperience(groupJid, normUser),
      this.profileRepo.getPositionByLevel(groupJid, normUser),
    ]);

    const state = parseRpgState(profile.rpgState);
    const level = resolveEffectiveLevel(profile);
    const totalSkillPoints = getTotalSkillPointsForLevel(level);
    const spentSkillPoints = getSpentSkillPoints(state);
    const unspentSkillPoints = Math.max(0, totalSkillPoints - spentSkillPoints);
    const careerSpec = state.career ? CAREER_MAP.get(state.career.jobId) : null;
    const careerLabel =
      careerSpec && state.career
        ? `${careerSpec.title} (Lv.${String(state.career.level)}, ${String(state.career.shiftsDone)} shift)`
        : "Belum bekerja (.karir)";
    const startupLabel = state.startup
      ? `${state.startup.name} (Lv.${String(state.startup.level)}, ${String(state.startup.employees)} staf)`
      : "Belum punya (.startup)";
    const clanLabel = clan
      ? `${clan.name} (Lv.${String(Math.max(1, clan.level))}, ${String(clan.warWins)} menang war)`
      : "Belum gabung (.geng)";

    const winRatePercent =
      profile.totalGamesPlayed > 0
        ? Math.round((profile.totalGamesWon / profile.totalGamesPlayed) * 100)
        : 0;
    const propertyUnits = Object.values(state.properties).reduce((sum, n) => sum + n, 0);

    return {
      userJid: normUser,
      customTitle: state.customTitle,
      level,
      rank: resolveRank(profile.experience),
      experience: profile.experience,
      prestige: state.prestige,
      combatPower: calculatePlayerCombatPower(level, state, undefined, nowMs),
      hp: state.hp,
      unspentSkillPoints,
      totalSkillPoints,
      wallet: profile.moneyBalance,
      bank: profile.bankBalance,
      totalCash: profile.moneyBalance + profile.bankBalance,
      totalMoneyEarned: profile.totalMoneyEarned,
      totalDonated: BigInt(state.totalDonated),
      pointsBalance: profile.pointsBalance,
      limitBalance: profile.limitBalance,
      gamesPlayed: profile.totalGamesPlayed,
      gamesWon: profile.totalGamesWon,
      winRatePercent,
      currentStreak: profile.currentStreak,
      longestStreak: profile.longestStreak,
      messageCount: profile.messageCount,
      propertyUnits,
      uniqueCards: Object.keys(state.cards).length,
      achievementsCount: state.achievements.length,
      careerLabel,
      startupLabel,
      clanLabel,
      wealthRank,
      xpRank,
      levelRank,
    };
  }

  // ==================== 4. TAHTA KEHORMATAN (.halloffame) ====================

  async getHallOfFame(groupJid: string, now: Date = new Date()): Promise<HallOfFameSnapshot> {
    await this.hydratePoliticsState(groupJid);
    const [
      topWealthList,
      topXpList,
      topLevelList,
      topPrestigeList,
      topWinsList,
      topDonatedList,
      topStreakList,
      clans,
    ] = await Promise.all([
      this.profileRepo.listTopByWealth(groupJid, 6),
      this.profileRepo.listTopByExperience(groupJid, 6),
      this.profileRepo.listTopByLevel(groupJid, 6),
      this.prestigeService.listTopPrestige(groupJid, 6),
      this.profileRepo.listTopByGamesWon(groupJid, 6),
      this.profileRepo.listTopByDonated(groupJid, 6),
      this.profileRepo.listTopByStreak(groupJid, 6),
      this.clanRepo.listByGroup(groupJid),
    ]);

    const richestProf = topWealthList.find((p) => !roleGuard.isSuperOwner(p.userJid));
    const xpProf = topXpList.find((p) => !roleGuard.isSuperOwner(p.userJid));
    const levelProf = topLevelList.find((p) => !roleGuard.isSuperOwner(p.userJid));
    const winsProf = topWinsList.find((p) => !roleGuard.isSuperOwner(p.userJid));
    const donatedRow = topDonatedList.find((r) => !roleGuard.isSuperOwner(r.profile.userJid));
    const streakProf = topStreakList.find((p) => !roleGuard.isSuperOwner(p.userJid));
    const topPrestigeEntry = topPrestigeList.find((e) => !roleGuard.isSuperOwner(e.userJid)) ?? null;

    const sortedClans = [...clans].sort((a, b) => {
      if (b.warWins !== a.warWins) return b.warWins - a.warWins;
      if (b.level !== a.level) return b.level - a.level;
      if (b.treasuryBalance > a.treasuryBalance) return 1;
      if (b.treasuryBalance < a.treasuryBalance) return -1;
      return 0;
    });
    const bestClan = sortedClans[0];

    return {
      president: this.getActivePresident(groupJid, now),
      richest: richestProf
        ? {
            userJid: richestProf.userJid,
            totalCash: richestProf.moneyBalance + richestProf.bankBalance,
          }
        : null,
      topXp: xpProf
        ? {
            userJid: xpProf.userJid,
            experience: xpProf.experience,
            rank: resolveRank(xpProf.experience),
          }
        : null,
      topLevel: levelProf
        ? { userJid: levelProf.userJid, level: Math.max(1, levelProf.level) }
        : null,
      topPrestige: topPrestigeEntry,
      topGamesWon: winsProf
        ? { userJid: winsProf.userJid, gamesWon: winsProf.totalGamesWon }
        : null,
      topDonated: donatedRow
        ? { userJid: donatedRow.profile.userJid, totalDonated: donatedRow.totalDonated }
        : null,
      topStreak: streakProf
        ? { userJid: streakProf.userJid, longestStreak: streakProf.longestStreak }
        : null,
      topClan: bestClan
        ? {
            name: bestClan.name,
            level: Math.max(1, bestClan.level),
            warWins: bestClan.warWins,
            treasuryBalance: bestClan.treasuryBalance,
            memberCount: parseClanMembers(bestClan.memberJids).length,
          }
        : null,
    };
  }
}
