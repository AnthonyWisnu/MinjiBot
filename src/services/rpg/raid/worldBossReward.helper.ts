import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { clampMoneyCredit } from "../../../utils/currency";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import {
  isBuffActive,
  parseRpgState,
  serializeRpgState,
  withBossRaidStatsDelta,
  withCrateDelta,
  type CrateType,
} from "../rpgState";
import { applyXpMultipliers, buildDamageRankings } from "./raid.rules";
import type { ActiveWorldBoss, WorldBossRewardDistribution } from "./raid.types";
import type { RaidProfileStore, RaidTx, RaidTxStore } from "./raid.ports";
import { computeWorldBossMinShareRatio, computeWorldBossPayouts } from "./worldBossPayouts";

export interface WorldBossPoolContext {
  profileRepo: RaidProfileStore;
  txRepo: RaidTxStore;
  tx: RaidTx;
  groupJid: string;
  finisherJid: string;
  activeBoss: ActiveWorldBoss;
  correlationId: string;
  nowMs: number;
}

export async function distributeWorldBossPoolInTx(ctx: WorldBossPoolContext): Promise<{
  rankings: { userJid: string; damage: number; sharePercent: number }[];
  distributions: WorldBossRewardDistribution[];
  totalPoolPaid: bigint;
}> {
  const {
    profileRepo,
    txRepo,
    tx,
    groupJid,
    finisherJid,
    activeBoss,
    correlationId,
    nowMs,
  } = ctx;
  const rankings = buildDamageRankings(activeBoss.damageByUser);
  const totalDamage = rankings.reduce((acc, r) => acc + r.damage, 0);
  const distributions: WorldBossRewardDistribution[] = [];
  let totalPoolPaid = 0n;
  const payouts = computeWorldBossPayouts(rankings, activeBoss.spec.rewardPool, finisherJid);
  const isMultiAttacker = rankings.length > 1;

  for (let i = 0; i < rankings.length; i += 1) {
    const entry = rankings[i];
    if (!entry) continue;
    const memberProf = await profileRepo.findOrCreate(groupJid, entry.userJid, tx);
    const memberState = parseRpgState(memberProf.rpgState);
    const isMvp = i === 0;
    const isFinisher = entry.userJid === finisherJid;
    const damageRatio = totalDamage > 0 ? entry.damage / totalDamage : 1;
    const minShareRatio = computeWorldBossMinShareRatio(rankings.length);
    const bossCrateShareRatio = rankings.length <= 1 ? 0 : Math.min(0.05, 0.85 / rankings.length);
    const qualifiesForBossCrate = !isMultiAttacker || damageRatio >= bossCrateShareRatio;
    const qualifiesForAnyCrate = !isMultiAttacker || damageRatio >= minShareRatio;
    const leechXpScale =
      isMultiAttacker && minShareRatio > 0 && damageRatio < minShareRatio
        ? Math.max(0.15, damageRatio / minShareRatio)
        : 1;

    const rawPayout = applyPrestigeMoneyBoost(
      payouts.get(entry.userJid) ?? 0n,
      memberState.prestige,
    );
    const moneyGained = clampMoneyCredit(memberProf.moneyBalance, rawPayout);

    const baseKillXp = activeBoss.spec.baseXp + (isMvp ? 120 : 0) + (isFinisher ? 150 : 0);
    const rawXp = Math.max(10, Math.round(baseKillXp * leechXpScale));
    const xpGained = Math.min(
      rawXp * 2,
      applyPrestigeXpBoost(
        applyXpMultipliers(
          rawXp,
          memberState.skills.int,
          isBuffActive(memberState, "ramuanxp", nowMs),
          groupJid,
          nowMs,
          memberState.legacyStars,
        ),
        memberState.prestige,
      ),
    );

    const crateGained: CrateType | null = !qualifiesForAnyCrate
      ? null
      : i < 2 && qualifiesForBossCrate
        ? activeBoss.spec.crateDrop
        : "common";
    let nextMemberState = crateGained ? withCrateDelta(memberState, crateGained, 1) : memberState;
    nextMemberState = withBossRaidStatsDelta(nextMemberState, {
      killsDelta: 1,
      mvpDelta: isMvp ? 1 : 0,
    });

    const updatedMember = await tx.groupMemberProfile.update({
      where: { id: memberProf.id },
      data: {
        moneyBalance: { increment: moneyGained },
        totalMoneyEarned: { increment: moneyGained },
        experience: { increment: xpGained },
        rpgState: serializeRpgState(nextMemberState),
      },
    });

    if (moneyGained > 0n) {
      await txRepo.create(
        {
          profileId: memberProf.id,
          groupJid,
          userJid: entry.userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: memberProf.moneyBalance,
          balanceAfter: updatedMember.moneyBalance,
          correlationId,
          note: `worldboss_${activeBoss.spec.id}`,
        },
        tx,
      );
    }

    await applyIncomePolicyInTx({
      tx,
      profile: updatedMember,
      grossIncome: moneyGained,
      correlationId,
      txRepo,
      now: new Date(nowMs),
    });
    totalPoolPaid += moneyGained;
    distributions.push({
      userJid: entry.userJid,
      damage: entry.damage,
      sharePercent: entry.sharePercent,
      moneyGained,
      xpGained,
      crateGained,
      isMvp,
      isFinisher,
    });
  }

  return { rankings, distributions, totalPoolPaid };
}
