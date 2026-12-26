import type { GroupMemberProfile } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";
import { calculateReachableLevel, resolveEffectiveLevel, xpRequiredForLevel } from "../../member/level.service";
import {
  nextRankName,
  nextRankThreshold,
  rankProgress,
  resolveRank,
} from "../../member/rank.service";
import {
  CAREER_CATALOG,
  CAREER_MAP,
  PRESTIGE_MIN_PLAYER_LEVEL,
  STARTUP_MIN_PLAYER_LEVEL,
} from "../careerPrestigeCatalog";
import { FARM_CROP_CATALOG } from "../raidFarmBuffBounty.service";
import { PROPERTY_CATALOG } from "../rpgExpansionCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import { parseRpgState } from "../rpgState";
import type {
  PlayerCompareMetrics,
  ComparePlayersResult,
  TargetRankMilestone,
  TargetRankResult,
} from "./playerAnalytics.types";
import { ClanWar } from "./clanWar";

export abstract class PlayerComparison extends ClanWar {
  // ==================== 3. ANALISIS PROGRES & HEAD-TO-HEAD ====================

  private buildCompareMetrics(
    profile: GroupMemberProfile,
    clanName: string | null,
    nowMs: number,
  ): PlayerCompareMetrics {
    const state = parseRpgState(profile.rpgState);
    const level = resolveEffectiveLevel(profile);
    const careerSpec = state.career ? CAREER_MAP.get(state.career.jobId) : null;
    const careerTitle =
      careerSpec && state.career
        ? `${careerSpec.title} (Lv.${String(state.career.level)})`
        : "Belum bekerja";
    const startupLabel = state.startup
      ? `${state.startup.name} (Lv.${String(state.startup.level)})`
      : "-";
    const propertyCount = Object.values(state.properties).reduce((sum, n) => sum + n, 0);
    const winRatePercent =
      profile.totalGamesPlayed > 0
        ? Math.round((profile.totalGamesWon / profile.totalGamesPlayed) * 100)
        : 0;

    return {
      userJid: profile.userJid,
      level,
      rank: resolveRank(profile.experience),
      experience: profile.experience,
      totalCash: profile.moneyBalance + profile.bankBalance,
      wallet: profile.moneyBalance,
      bank: profile.bankBalance,
      combatPower: calculatePlayerCombatPower(level, state, undefined, nowMs),
      prestige: state.prestige,
      careerTitle,
      startupLabel,
      gamesWon: profile.totalGamesWon,
      gamesPlayed: profile.totalGamesPlayed,
      winRatePercent,
      longestStreak: profile.longestStreak,
      totalDonated: BigInt(state.totalDonated),
      propertyCount,
      uniqueCardCount: Object.keys(state.cards).length,
      clanName,
    };
  }

  async comparePlayers(
    groupJid: string,
    leftUserJid: string,
    rightUserJid: string,
    now: Date = new Date(),
  ): Promise<ComparePlayersResult> {
    const leftJid = normalizeUserJid(leftUserJid);
    const rightJid = normalizeUserJid(rightUserJid);
    if (leftJid === rightJid) {
      throw new AppUserError("Tag pemain lain untuk dibandingkan! Contoh: *.bandingkan @anggota*");
    }

    const nowMs = now.getTime();
    const [leftProfile, rightProfile, leftClan, rightClan] = await Promise.all([
      this.profileRepo.findOrCreate(groupJid, leftJid),
      this.profileRepo.findOrCreate(groupJid, rightJid),
      this.clanRepo.findByMember(groupJid, leftJid),
      this.clanRepo.findByMember(groupJid, rightJid),
    ]);

    const left = this.buildCompareMetrics(leftProfile, leftClan?.name ?? null, nowMs);
    const right = this.buildCompareMetrics(rightProfile, rightClan?.name ?? null, nowMs);

    const scoreAxis = (cmp: number): void => {
      if (cmp > 0) leftWins += 1;
      else if (cmp < 0) rightWins += 1;
      else ties += 1;
    };

    let leftWins = 0;
    let rightWins = 0;
    let ties = 0;

    scoreAxis(left.level - right.level);
    scoreAxis(left.experience - right.experience);
    scoreAxis(left.totalCash > right.totalCash ? 1 : left.totalCash < right.totalCash ? -1 : 0);
    scoreAxis(left.combatPower - right.combatPower);
    scoreAxis(left.gamesWon - right.gamesWon);
    scoreAxis(left.prestige - right.prestige);
    scoreAxis(
      left.totalDonated > right.totalDonated ? 1 : left.totalDonated < right.totalDonated ? -1 : 0,
    );

    const overallWinnerJid =
      leftWins > rightWins ? leftJid : rightWins > leftWins ? rightJid : null;

    return { left, right, leftWins, rightWins, ties, overallWinnerJid };
  }

  async getTargetRank(groupJid: string, userJid: string): Promise<TargetRankResult> {
    const normUser = normalizeUserJid(userJid);
    const profile = await this.profileRepo.findOrCreate(groupJid, normUser);
    const currentLevel = resolveEffectiveLevel(profile);
    const reachableLevel = calculateReachableLevel(profile.experience);
    const currentLevelXp = xpRequiredForLevel(currentLevel);
    const nextLevelXp = xpRequiredForLevel(currentLevel + 1);
    const xpToNextLevel = Math.max(0, nextLevelXp - profile.experience);
    const levelSpan = Math.max(1, nextLevelXp - currentLevelXp);
    const levelProgressPercent =
      xpToNextLevel === 0
        ? 100
        : Math.max(
            0,
            Math.min(99, Math.round(((profile.experience - currentLevelXp) / levelSpan) * 100)),
          );

    const currentRank = resolveRank(profile.experience);
    const nextRank = nextRankName(profile.experience);
    const rp = rankProgress(profile.experience);
    const nextRankXp = nextRankThreshold(profile.experience);
    const xpToNextRank = nextRankXp !== null ? Math.max(0, nextRankXp - profile.experience) : 0;
    const rankProgressPercent =
      rp.next === null
        ? 100
        : Math.max(
            0,
            Math.min(99, Math.round((rp.current / Math.max(1, rp.next - rp.threshold)) * 100)),
          );

    const xpBasis = xpToNextRank > 0 ? xpToNextRank : xpToNextLevel;
    const estimatedKuisRuns = xpBasis > 0 ? Math.ceil(xpBasis / 80) : 0;
    const estimatedKerjaRuns = xpBasis > 0 ? Math.ceil(xpBasis / 90) : 0;
    const estimatedBossRuns = xpBasis > 0 ? Math.ceil(xpBasis / 350) : 0;

    const milestones: TargetRankMilestone[] = [];
    const nextCareer = CAREER_CATALOG.find((c) => c.minLevel > currentLevel);
    if (nextCareer) {
      milestones.push({
        label: `Karir ${nextCareer.title} (.lamar ${nextCareer.id})`,
        requiredLevel: nextCareer.minLevel,
        levelsAway: nextCareer.minLevel - currentLevel,
      });
    }
    if (currentLevel < STARTUP_MIN_PLAYER_LEVEL) {
      milestones.push({
        label: "Buka Startup Unicorn (.buatstartup)",
        requiredLevel: STARTUP_MIN_PLAYER_LEVEL,
        levelsAway: STARTUP_MIN_PLAYER_LEVEL - currentLevel,
      });
    }
    if (currentLevel < PRESTIGE_MIN_PLAYER_LEVEL) {
      milestones.push({
        label: "Prestige / Rebirth (.rebirth)",
        requiredLevel: PRESTIGE_MIN_PLAYER_LEVEL,
        levelsAway: PRESTIGE_MIN_PLAYER_LEVEL - currentLevel,
      });
    }
    const nextProp = PROPERTY_CATALOG.find((p) => p.minLevel > currentLevel);
    if (nextProp) {
      milestones.push({
        label: `Properti ${nextProp.name} (.beliproperti ${nextProp.id})`,
        requiredLevel: nextProp.minLevel,
        levelsAway: nextProp.minLevel - currentLevel,
      });
    }
    const nextCrop = FARM_CROP_CATALOG.find((c) => c.minLevel > currentLevel);
    if (nextCrop) {
      milestones.push({
        label: `Bibit ${nextCrop.label} (.tanam ${nextCrop.id})`,
        requiredLevel: nextCrop.minLevel,
        levelsAway: nextCrop.minLevel - currentLevel,
      });
    }

    milestones.sort((a, b) => a.requiredLevel - b.requiredLevel);

    return {
      userJid: normUser,
      currentLevel,
      reachableLevel,
      experience: profile.experience,
      currentLevelXp,
      nextLevelXp,
      xpToNextLevel,
      levelProgressPercent,
      currentRank,
      nextRank,
      xpToNextRank,
      rankProgressPercent,
      estimatedKuisRuns,
      estimatedKerjaRuns,
      estimatedBossRuns,
      upcomingMilestones: milestones.slice(0, 5),
    };
  }
}
