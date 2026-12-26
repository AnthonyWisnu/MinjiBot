import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertBountyTargetCooldownClear } from "../economy/p2pDailyUsage";
import {
  assertActiveChatForP2pTransfer,
  assertEligibleForP2pEconomy,
  assertWealthTaxClearForP2p,
  P2P_VALUE_TRANSFER_MIN_MESSAGES,
} from "../economy/p2pSecurity.guard";
import { consumeWeeklyTransferInCap } from "../economy/p2pTransferPolicy";
import { creditTreasuryInTx } from "../autoWealthTax";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  maxBigInt,
  minBigInt,
  percentOfBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { BOUNTY_HUNT_COOLDOWN_MS } from "../cooldownCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import {
  getArmorFortressPvpMult,
  computeSkillAgiCritRate,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  isBuffActive,
  isInsuranceActive,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  type MemberRpgState,
  withHp,
  withUgdUntil,
  withUpdatedCooldown,
} from "../rpgState";
import {
  WORLD_BOSS_MIN_HP,
  BOUNTY_FAIL_PENALTY,
  BOUNTY_FAIL_MAX_PENALTY,
  BOUNTY_FAIL_PENALTY_PERCENT,
  BOUNTY_UGD_MS,
  BOUNTY_TAX_PERCENT,
} from "./raid.constants";
import type { HuntBountyResult } from "./raid.types";
import { applyXpMultipliers } from "./raid.rules";
import { BountyBoard } from "./bountyBoard";

export abstract class BountyHunt extends BountyBoard {
  async huntBounty(
    groupJid: string,
    hunterJid: string,
    targetJid: string,
    nowMs: number = Date.now(),
  ): Promise<HuntBountyResult> {
    const normHunter = normalizeUserJid(hunterJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normHunter || !normTarget || normHunter === normTarget) {
      throw new AppUserError("Tidak bisa memburu diri sendiri!");
    }

    const correlationId = generateCorrelationId();

    return this.bountyMutex.run(groupJid, async () => {
      await this.hydrateGroupBountyState(groupJid);
      await this.sweepAndRefundExpiredBounties(groupJid, nowMs);

      return this.db.$transaction(async (tx) => {
        await this.lockBountyStateInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normHunter, normTarget);
        await this.hydrateGroupBountyState(groupJid, tx, true);
        this.sweepBounties(nowMs);

        const board = this.bountiesByGroup.get(groupJid);
        const entry = board?.get(normTarget);
        if (!entry || entry.expiresAt <= nowMs) {
          throw new AppUserError(
            "Target tersebut tidak sedang menjadi buronan. Cek daftar aktif di *.listbounty*.",
          );
        }
        const isContributor =
          normalizeUserJid(entry.lastPosterJid) === normHunter ||
          Boolean(
            entry.contributors &&
            Object.keys(entry.contributors).some((jid) => normalizeUserJid(jid) === normHunter),
          );
        if (isContributor) {
          throw new AppUserError(
            "Pemasang atau penyumbang bounty tidak boleh memburu buronannya sendiri.",
          );
        }

        const hunter = await this.profileRepo.findOrCreate(groupJid, normHunter, tx);
        const target = await this.profileRepo.findOrCreate(groupJid, normTarget, tx);
        const hunterState = assertEligibleForP2pEconomy(hunter, nowMs, "Pemburu");
        assertWealthTaxClearForP2p(hunterState, "Pemburu");
        assertActiveChatForP2pTransfer(hunter, P2P_VALUE_TRANSFER_MIN_MESSAGES, "Pemburu");

        const targetState = parseRpgState(target.rpgState);
        assertBountyTargetCooldownClear(targetState.bountyActivity, nowMs);
        const targetJailRem = getRemainingJailMs(targetState, nowMs);
        if (targetJailRem > 0) {
          throw new AppUserError(
            `Target sedang ditahan di penjara (*${formatRemainingDuration(targetJailRem)}* lagi) dan tidak bisa diburu sementara.`,
          );
        }
        const targetUgdRem = getRemainingUgdMs(targetState, nowMs);
        if (targetUgdRem > 0) {
          throw new AppUserError(
            `Target sedang dirawat di UGD (*${formatRemainingDuration(targetUgdRem)}* lagi) dan tidak bisa diburu sementara.`,
          );
        }

        const jailRem = getRemainingJailMs(hunterState, nowMs);
        if (jailRem > 0) {
          throw new AppUserError(
            `Kamu sedang di penjara (*${formatRemainingDuration(jailRem)}*)! Tidak bisa berburu bounty.`,
          );
        }
        const ugdRem = getRemainingUgdMs(hunterState, nowMs);
        if (ugdRem > 0) {
          throw new AppUserError(
            `Kamu sedang di UGD (*${formatRemainingDuration(ugdRem)}*)! Pulih dulu sebelum berburu.`,
          );
        }
        if (hunterState.hp < WORLD_BOSS_MIN_HP) {
          throw new AppUserError(
            `HP terlalu rendah (${String(hunterState.hp)}/${String(MAX_PLAYER_HP)})! Ketik *.heal* dulu.`,
          );
        }

        const cdRem = getRemainingCooldownMs(
          hunterState,
          "bounty_hunt",
          BOUNTY_HUNT_COOLDOWN_MS,
          nowMs,
        );
        if (cdRem > 0) {
          throw new AppUserError(
            `Tunggu *${formatRemainingDuration(cdRem)}* lagi sebelum berburu buronan berikutnya.`,
          );
        }

        const taxPaid = percentOfBigInt(entry.amount, BOUNTY_TAX_PERCENT);
        const netRaw = entry.amount - taxPaid;
        const weeklyInCheck = consumeWeeklyTransferInCap({
          targetTransferIn: hunterState.dailyTransferIn,
          targetLevel: resolveEffectiveLevel(hunter),
          amount: netRaw,
          todayKey: toWibDateKey(new Date(nowMs)),
          nowMs,
          limitContextLabel: "Batas terima dana antarpemain & buronan mingguanmu",
        });

        const hunterBase =
          calculatePlayerCombatPower(resolveEffectiveLevel(hunter), hunterState, undefined, nowMs) +
          Math.round(computeSkillAgiCritRate(hunterState.skills.agi) * 1_800);
        const targetRaw = calculatePlayerCombatPower(
          resolveEffectiveLevel(target),
          targetState,
          undefined,
          nowMs,
        );
        const targetFortressRaw = Math.round(targetRaw * getArmorFortressPvpMult(targetState));
        const targetBase = isBuffActive(targetState, "perisaibaja", nowMs)
          ? Math.round(targetFortressRaw * 1.25)
          : targetFortressRaw;

        const hunterRoll = hunterBase + this.random.intBetween(20, 120);
        const targetRoll = targetBase + this.random.intBetween(15, 115);
        const won = hunterRoll >= targetRoll;

        if (won) {
          const netReward = clampMoneyCredit(hunter.moneyBalance, netRaw);
          const xpGained = applyXpMultipliers(
            120,
            hunterState.skills.int,
            isBuffActive(hunterState, "ramuanxp", nowMs),
            groupJid,
            nowMs,
            hunterState.legacyStars,
          );

          const nextHunterState = {
            ...withUpdatedCooldown(hunterState, "bounty_hunt", nowMs),
            dailyTransferIn: weeklyInCheck.nextTransferIn,
          };
          const updatedHunter = await tx.groupMemberProfile.update({
            where: { id: hunter.id },
            data: {
              moneyBalance: { increment: netReward },
              totalMoneyEarned: { increment: netReward },
              experience: { increment: xpGained },
              rpgState: serializeRpgState(nextHunterState),
            },
          });

          await this.txRepo.create(
            {
              profileId: hunter.id,
              groupJid,
              userJid: normHunter,
              targetUserJid: normTarget,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: netReward,
              balanceBefore: hunter.moneyBalance,
              balanceAfter: updatedHunter.moneyBalance,
              correlationId,
              note: "bounty_claim",
            },
            tx,
          );

          if (taxPaid > 0n) {
            await creditTreasuryInTx(tx, groupJid, taxPaid);
          }

          const targetProtectedByBpjs = isInsuranceActive(targetState, "bpjs", nowMs);
          let targetSentToUgd = false;
          let nextTargetState: MemberRpgState = {
            ...targetState,
            bountyActivity: {
              ...targetState.bountyActivity,
              targetClaimedAt: nowMs,
            },
          };
          if (!targetProtectedByBpjs) {
            targetSentToUgd = true;
            nextTargetState = withUgdUntil(
              withHp(nextTargetState, Math.max(15, nextTargetState.hp - 25)),
              nowMs + BOUNTY_UGD_MS,
            );
          }
          await tx.groupMemberProfile.update({
            where: { id: target.id },
            data: { rpgState: serializeRpgState(nextTargetState) },
          });

          const settledProfile = await applyIncomePolicyInTx({
            tx,
            profile: updatedHunter,
            grossIncome: netReward,
            correlationId: correlationId,
            txRepo: this.txRepo,
            now: new Date(nowMs),
          });

          board?.delete(normTarget);
          if (board?.size === 0) {
            this.bountiesByGroup.delete(groupJid);
          }
          await this.persistGroupBountyState(groupJid, tx);

          return {
            won: true,
            hunterJid: normHunter,
            targetJid: normTarget,
            hunterPower: hunterRoll,
            targetPower: targetRoll,
            grossBounty: entry.amount,
            netReward,
            taxPaid,
            xpGained,
            targetSentToUgd,
            targetProtectedByBpjs,
            hunterHpAfter: hunterState.hp,
            failPenaltyPaid: 0n,
            hunterMoneyAfter: settledProfile.moneyBalance,
          };
        }

        // Target escaped! Denda proporsional (8% nilai bounty, range 500rb - 5jt) + ATM fallback
        const rawPenalty = maxBigInt(
          BOUNTY_FAIL_PENALTY,
          minBigInt(
            BOUNTY_FAIL_MAX_PENALTY,
            percentOfBigInt(entry.amount, BOUNTY_FAIL_PENALTY_PERCENT),
          ),
        );
        const walletPenalty = minBigInt(hunter.moneyBalance, rawPenalty);
        const bankPenalty = minBigInt(hunter.bankBalance, rawPenalty - walletPenalty);
        const failPenaltyPaid = walletPenalty + bankPenalty;
        const hunterHpAfter = Math.max(5, hunterState.hp - 15);
        const nextHunterState = withUpdatedCooldown(
          withHp(hunterState, hunterHpAfter),
          "bounty_hunt",
          nowMs,
        );

        const updatedHunter = await tx.groupMemberProfile.update({
          where: { id: hunter.id },
          data: {
            ...(walletPenalty > 0n ? { moneyBalance: { decrement: walletPenalty } } : {}),
            ...(bankPenalty > 0n ? { bankBalance: { decrement: bankPenalty } } : {}),
            experience: { increment: 25 },
            rpgState: serializeRpgState(nextHunterState),
          },
        });

        if (walletPenalty > 0n) {
          await this.txRepo.create(
            {
              profileId: hunter.id,
              groupJid,
              userJid: normHunter,
              targetUserJid: normTarget,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_LOSS,
              amount: -walletPenalty,
              balanceBefore: hunter.moneyBalance,
              balanceAfter: updatedHunter.moneyBalance,
              correlationId,
              note: "bounty_hunt_fail",
            },
            tx,
          );
        }
        if (failPenaltyPaid > 0n) {
          await creditTreasuryInTx(tx, groupJid, failPenaltyPaid);
        }
        if (bankPenalty > 0n) {
          await this.txRepo.create(
            {
              profileId: hunter.id,
              groupJid,
              userJid: normHunter,
              targetUserJid: normTarget,
              asset: MemberTransactionAsset.BANK,
              type: MemberTransactionType.RPG_LOSS,
              amount: -bankPenalty,
              balanceBefore: hunter.bankBalance,
              balanceAfter: updatedHunter.bankBalance,
              correlationId,
              note: "bounty_hunt_fail_atm",
            },
            tx,
          );
        }

        return {
          won: false,
          hunterJid: normHunter,
          targetJid: normTarget,
          hunterPower: hunterRoll,
          targetPower: targetRoll,
          grossBounty: entry.amount,
          netReward: 0n,
          taxPaid: 0n,
          xpGained: 25,
          targetSentToUgd: false,
          targetProtectedByBpjs: false,
          hunterHpAfter,
          failPenaltyPaid,
          hunterMoneyAfter: updatedHunter.moneyBalance,
        };
      });
    });
  }
}
