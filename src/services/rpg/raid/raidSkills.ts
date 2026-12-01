import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import {
  getSkillUpgradeSpCost,
  getSpentSkillPoints,
  getTotalSkillPointsForLevel,
  MAX_SKILL_STAT,
  parseRpgState,
  serializeRpgState,
  SKILL_KEYS,
  withSkills,
  type SkillKey,
} from "../rpgState";
import { SKILL_RESET_COST } from "./raid.constants";
import { SKILL_SPECS } from "./raid.catalog";
import type { SkillOverviewResult, SkillUpgradeResult, SkillResetResult } from "./raid.types";
import { WorldBossAttack } from "./worldBossAttack";

export abstract class RaidSkills extends WorldBossAttack {
  // ======================== 2. SKILL TREE ========================

  async getSkillOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<SkillOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const effectiveLevel = resolveEffectiveLevel(profile);
    const state = parseRpgState(profile.rpgState);
    const totalSkillPoints = getTotalSkillPointsForLevel(effectiveLevel);
    const spentSkillPoints = getSpentSkillPoints(state);
    const freeSkillPoints = Math.max(0, totalSkillPoints - spentSkillPoints);

    return {
      level: effectiveLevel,
      totalSkillPoints,
      spentSkillPoints,
      freeSkillPoints,
      skills: { ...state.skills },
      combatPower: calculatePlayerCombatPower(effectiveLevel, state, undefined, nowMs),
    };
  }

  async upgradeSkill(
    groupJid: string,
    userJid: string,
    rawStat: string,
    amount = 1,
    nowMs: number = Date.now(),
  ): Promise<SkillUpgradeResult> {
    const key = rawStat.trim().toLowerCase() as SkillKey;
    if (!SKILL_KEYS.includes(key)) {
      throw new AppUserError(
        "Stat tidak dikenal. Pilih salah satu: *str*, *agi*, *luk*, *int*, *cha*.",
      );
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_SKILL_STAT) {
      throw new AppUserError(`Jumlah poin skill harus antara 1 sampai ${String(MAX_SKILL_STAT)}.`);
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const effectiveLevel = resolveEffectiveLevel(profile);
      const state = parseRpgState(profile.rpgState);
      const totalSp = getTotalSkillPointsForLevel(effectiveLevel);
      const spentSp = getSpentSkillPoints(state);
      const freeSp = Math.max(0, totalSp - spentSp);
      const currentVal = state.skills[key];
      if (currentVal + amount > MAX_SKILL_STAT) {
        throw new AppUserError(
          `Stat *${key.toUpperCase()}* maksimal ${String(MAX_SKILL_STAT)} (saat ini: ${String(currentVal)}).`,
        );
      }

      const spCost = getSkillUpgradeSpCost(currentVal, amount);
      if (freeSp < spCost) {
        throw new AppUserError(
          `Skill Point kamu tidak cukup! Dibutuhkan *${String(spCost)} SP* (Lv.1-75 = 1 SP, Lv.76-150 = 2 SP), sisa SP: *${String(freeSp)}*.`,
        );
      }

      const nextSkills: Record<SkillKey, number> = {
        ...state.skills,
        [key]: currentVal + amount,
      };
      const nextState = withSkills(state, nextSkills);

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        stat: key,
        statLabel: SKILL_SPECS[key].label,
        added: amount,
        newStatValue: nextState.skills[key],
        freeSkillPoints: freeSp - spCost,
        combatPower: calculatePlayerCombatPower(effectiveLevel, nextState, undefined, nowMs),
      };
    });
  }

  async resetSkills(groupJid: string, userJid: string): Promise<SkillResetResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const spentSp = getSpentSkillPoints(state);

      if (spentSp <= 0) {
        throw new AppUserError("Semua stat skill kamu masih 0, tidak perlu di-reset.");
      }

      if (profile.moneyBalance < SKILL_RESET_COST) {
        throw new AppUserError(
          `Biaya reset skill adalah *${formatRupiah(SKILL_RESET_COST)}*, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withSkills(state, { str: 0, agi: 0, luk: 0, int: 0, cha: 0 });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: SKILL_RESET_COST } },
        data: {
          moneyBalance: { decrement: SKILL_RESET_COST },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak mencukupi untuk reset skill.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -SKILL_RESET_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "skill_reset",
        },
        tx,
      );

      return {
        costPaid: SKILL_RESET_COST,
        refundedPoints: spentSp,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
