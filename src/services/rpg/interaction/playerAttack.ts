import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  minBigInt,
  percentOfBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { ATTACK_COOLDOWN_MS } from "../cooldownCatalog";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { assertPvpTargetAllowed, protectPvpTarget } from "../economy/pvpProtection";
import {
  ENCHANT_AEGIS_SULTAN_LOSS_CUT_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_SOUL_BREAKER_PVP_PEN_PCT,
  ENCHANT_THORNS_PCT,
} from "../rpgCatalog";
import {
  computeSkillAgiCritRate,
  computeSkillAgiDodgeRate,
  computeSkillStrPowerPct,
  getArmorFortressPvpMult,
  getRemainingCooldownMs,
  getRemainingUgdMs,
  isInsuranceActive,
  parseRpgState,
  serializeRpgState,
  withHp,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
} from "../rpgState";
import { UGD_DURATION_MS, UGD_STABILIZED_HP, ATTACK_MIN_TARGET_WALLET, ATTACK_MAX_LOOT } from "./interaction.constants";
import type { AttackPlayerResult } from "./interaction.types";
import { DungeonRaid } from "./dungeonRaid";
import { applyPvpActionFailFineInTx } from "./pvpFailFine.helper";

export abstract class PlayerAttack extends DungeonRaid {
  async attackPlayer(
    groupJid: string,
    attackerJid: string,
    targetJid: string,
    now: Date = new Date(),
  ): Promise<AttackPlayerResult> {
    const normAttacker = normalizeUserJid(attackerJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normAttacker || !normTarget || normAttacker === normTarget) {
      throw new AppUserError("Tidak bisa menyerang diri sendiri!");
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();
    const stealPercent = this.random.intBetween(10, 20);
    const attackerRoll = this.random.intBetween(1, 40);
    const defenderRoll = this.random.intBetween(1, 35);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normAttacker, normTarget);
      const attacker = await this.profileRepo.findOrCreate(groupJid, normAttacker, tx);
      const target = await this.profileRepo.findByGroupAndUser(groupJid, normTarget, tx);

      const attackerState = parseRpgState(attacker.rpgState);
      assertPlayerFree(attackerState, nowMs, "menyerang pemain lain");

      if (attackerState.hp < 20) {
        throw new AppUserError(
          `HP kamu kritis (${String(attackerState.hp)}/100)! Ketik *.heal* dulu sebelum menyerang.`,
        );
      }

      const cdRem = getRemainingCooldownMs(attackerState, "serang", ATTACK_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Senjatamu masih dingin. Bisa .serang lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      if (!target) {
        throw new AppUserError("Target belum punya profil RPG di grup ini.");
      }

      const targetState = parseRpgState(target.rpgState);
      const targetUgd = getRemainingUgdMs(targetState, nowMs);
      if (targetUgd > 0) {
        throw new AppUserError(
          `Lawan sedang dirawat di UGD (kebal serangan selama *${formatRemainingDuration(targetUgd)}* lagi).`,
        );
      }

      if (target.moneyBalance < ATTACK_MIN_TARGET_WALLET) {
        throw new AppUserError(
          `Dompet target tipis (< ${formatRupiah(ATTACK_MIN_TARGET_WALLET)}). Cari sultan lain yang bawa uang tunai!`,
        );
      }

      const attackerEffectiveLevel = resolveEffectiveLevel(attacker);
      const targetEffectiveLevel = resolveEffectiveLevel(target);
      if (isInsuranceActive(targetState, "brankas", nowMs)) {
        throw new AppUserError(
          "Target sedang dilindungi *Asuransi Brankas Anti-Maling*! Serangan dibatalkan.",
        );
      }
      assertPvpTargetAllowed(attackerEffectiveLevel, targetEffectiveLevel, targetState, nowMs);
      const protectedTarget = protectPvpTarget(targetState, nowMs);

      const effectiveAttackerSword =
        attackerState.tools.sword.durability > 0 ? attackerState.tools.sword.level : 0;
      const effectiveTargetArmor =
        targetState.tools.armor.durability > 0 ? targetState.tools.armor.level : 0;
      const swordPowerBonus =
        Math.min(10, effectiveAttackerSword) * 18 +
        Math.max(0, Math.min(10, effectiveAttackerSword - 10)) * 14 +
        Math.max(0, Math.min(10, effectiveAttackerSword - 20)) * 10 +
        Math.max(0, effectiveAttackerSword - 30) * 6;
      const armorPowerBonus =
        Math.min(10, effectiveTargetArmor) * 20 +
        Math.max(0, Math.min(10, effectiveTargetArmor - 10)) * 15 +
        Math.max(0, Math.min(10, effectiveTargetArmor - 20)) * 10 +
        Math.max(0, effectiveTargetArmor - 30) * 6;
      const attackerSwordEnchant = effectiveAttackerSword > 0 ? attackerState.tools.sword.enchant : null;
      const soulBreakerPenPct =
        attackerSwordEnchant?.id === "soul_breaker"
          ? ENCHANT_SOUL_BREAKER_PVP_PEN_PCT[attackerSwordEnchant.tier]
          : 0;
      const fortressPvpMult = getArmorFortressPvpMult(targetState);
      const effectiveArmorDefense = Math.round(
        (armorPowerBonus * fortressPvpMult * (100 - soulBreakerPenPct)) / 100,
      );
      const attackerCritRate = Math.min(
        0.6,
        computeSkillAgiCritRate(attackerState.skills.agi) +
          (attackerSwordEnchant?.id === "executioner"
            ? ENCHANT_EXECUTIONER_CRIT[attackerSwordEnchant.tier]
            : 0),
      );
      const attackerCrit = attackerCritRate > 0 && this.random.chance(attackerCritRate);
      const defenderDodged =
        computeSkillAgiDodgeRate(targetState.skills.agi) > 0 &&
        this.random.chance(Math.min(0.28, computeSkillAgiDodgeRate(targetState.skills.agi)));
      const attackerPower =
        Math.min(40, Math.max(1, attackerEffectiveLevel)) * 4 +
        swordPowerBonus +
        Math.round(computeSkillStrPowerPct(attackerState.skills.str)) +
        (attackerCrit ? 80 : 0) +
        attackerRoll;
      const defenderPower =
        Math.min(40, Math.max(1, targetEffectiveLevel)) * 4 +
        effectiveArmorDefense +
        (defenderDodged ? 80 : 0) +
        defenderRoll;

      let nextAttackerState = withUpdatedCooldown(attackerState, "serang", nowMs);
      if (nextAttackerState.tools.sword.level > 0) {
        nextAttackerState = withToolsDurabilityDelta(nextAttackerState, { sword: -5 });
      }

      const targetArmorEnchant =
        effectiveTargetArmor > 0 ? targetState.tools.armor.enchant : null;
      const thornsReflectPct =
        targetArmorEnchant?.id === "thorns" ? ENCHANT_THORNS_PCT[targetArmorEnchant.tier] : 0;

      if (attackerPower < defenderPower) {
        await tx.groupMemberProfile.update({
          where: { id: target.id }, data: { rpgState: serializeRpgState(protectedTarget) },
        });
        // Serangan gagal, kena counter damage (+ pantulan Thorns) dan denda 5% saldo likuid maks Rp 250rb -> Kas Negara
        const baseCounter = 20;
        const thornsExtraHp = thornsReflectPct > 0 ? Math.round((baseCounter * thornsReflectPct) / 100) : 0;
        const rawAttackerHpAfter = Math.max(0, attackerState.hp - (baseCounter + thornsExtraHp));
        let attackerSentToUgd = false;
        let finalAttackerHp = rawAttackerHpAfter;
        if (rawAttackerHpAfter === 0) {
          finalAttackerHp = UGD_STABILIZED_HP;
          if (!isInsuranceActive(attackerState, "bpjs", nowMs)) {
            attackerSentToUgd = true;
            nextAttackerState = withUgdUntil(nextAttackerState, nowMs + UGD_DURATION_MS);
          }
        }
        nextAttackerState = withHp(nextAttackerState, finalAttackerHp);
        const { failFine, actorMoneyAfter } = await applyPvpActionFailFineInTx({
          tx,
          txRepo: this.txRepo,
          actor: attacker,
          nextState: nextAttackerState,
          groupJid,
          actorJid: normAttacker,
          targetJid: normTarget,
          correlationId,
          note: "pvp_fail_fine",
          xpIncrement: applyGroupXpEvent(groupJid, 20, nowMs),
          errorMessage: "Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.",
        });
        if (failFine > 0n) {
          await creditTreasuryInTx(tx, groupJid, failFine);
        }

        return {
          success: false,
          attackerJid: normAttacker,
          targetJid: normTarget,
          attackerPower,
          defenderPower,
          damageDealt: 0,
          targetHpAfter: targetState.hp,
          attackerHpAfter: finalAttackerHp,
          sentToUgd: false,
          attackerSentToUgd,
          ugdMinutes: attackerSentToUgd ? 15 : 0,
          moneyLooted: 0n,
          failFinePaid: failFine,
          attackerMoney: actorMoneyAfter,
          targetMoney: target.moneyBalance,
        };
      }

      // Serangan tembus! Hanya gear dengan durability > 0 yang menghitung damage & defense
      const damageDealt = Math.max(
        15,
        35 + effectiveAttackerSword * 5 - effectiveTargetArmor * 4,
      );
      if (thornsReflectPct > 0) {
        const reflectedHp = Math.max(3, Math.round((damageDealt * thornsReflectPct) / 100));
        nextAttackerState = withHp(
          nextAttackerState,
          Math.max(1, nextAttackerState.hp - reflectedHp),
        );
      }
      const rawTargetHp = Math.max(0, targetState.hp - damageDealt);
      const victimProtectedByBpjs = rawTargetHp === 0 && isInsuranceActive(targetState, "bpjs", nowMs);
      const sentToUgd = rawTargetHp === 0 && !victimProtectedByBpjs;
      const finalTargetHp = rawTargetHp === 0 ? UGD_STABILIZED_HP : rawTargetHp;

      let nextTargetState = withHp(protectedTarget, finalTargetHp);
      if (effectiveTargetArmor > 0) {
        nextTargetState = withToolsDurabilityDelta(nextTargetState, { armor: -3 });
      }
      if (sentToUgd) {
        nextTargetState = withUgdUntil(nextTargetState, nowMs + UGD_DURATION_MS);
      }

      const rawLoot = percentOfBigInt(target.moneyBalance, stealPercent);
      const aegisCutPct =
        targetArmorEnchant?.id === "aegis_sultan"
          ? ENCHANT_AEGIS_SULTAN_LOSS_CUT_PCT[targetArmorEnchant.tier]
          : 0;
      const lootAfterAegis = aegisCutPct > 0 ? (rawLoot * BigInt(100 - aegisCutPct)) / 100n : rawLoot;
      const moneyLooted = minBigInt(ATTACK_MAX_LOOT, lootAfterAegis, target.moneyBalance);
      const creditAttacker = clampMoneyCredit(attacker.moneyBalance, moneyLooted);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: target.id, moneyBalance: { gte: moneyLooted } },
        data: {
          moneyBalance: { decrement: moneyLooted },
          rpgState: serializeRpgState(nextTargetState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
      }

      const updatedTarget = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: target.id },
      });
      const updatedAttacker = await tx.groupMemberProfile.update({
        where: { id: attacker.id },
        data: {
          moneyBalance: { increment: creditAttacker },
          totalMoneyEarned: { increment: creditAttacker },
          experience: { increment: applyGroupXpEvent(groupJid, 80, nowMs) },
          rpgState: serializeRpgState(nextAttackerState),
        },
      });

      await this.txRepo.create(
        {
          profileId: target.id,
          groupJid,
          userJid: normTarget,
          actorJid: normAttacker,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.ROB_DEBIT,
          amount: -moneyLooted,
          balanceBefore: target.moneyBalance,
          balanceAfter: updatedTarget.moneyBalance,
          correlationId,
          note: "pvp_serang_victim",
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: attacker.id,
          groupJid,
          userJid: normAttacker,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.ROB_CREDIT,
          amount: creditAttacker,
          balanceBefore: attacker.moneyBalance,
          balanceAfter: updatedAttacker.moneyBalance,
          correlationId,
          note: "pvp_serang_attacker",
        },
        tx,
      );

      const settledAttacker = await applyIncomePolicyInTx({
        tx,
        profile: updatedAttacker,
        grossIncome: creditAttacker,
        correlationId: correlationId,
        txRepo: this.txRepo,
        now: now,
      });
      return {
        success: true,
        attackerJid: normAttacker,
        targetJid: normTarget,
        attackerPower,
        defenderPower,
        damageDealt,
        targetHpAfter: finalTargetHp,
        attackerHpAfter: nextAttackerState.hp,
        sentToUgd,
        victimProtectedByBpjs,
        ugdMinutes: sentToUgd ? 15 : 0,
        moneyLooted,
        attackerMoney: settledAttacker.moneyBalance,
        targetMoney: updatedTarget.moneyBalance,
      };
    });
  }
}
