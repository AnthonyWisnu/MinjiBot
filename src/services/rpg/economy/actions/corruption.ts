import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  maxBigInt,
  MAX_SAFE_MONEY_BIGINT,
  minBigInt,
  scaleMoneyByLevel,
} from "../../../../utils/currency";
import { applyGroupXpEvent } from "../../../group/groupXpEvent.cache";
import { capXpBoost } from "../../../member/economy/xpBoost.policy";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../../member/level.service";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../../careerPrestigeCatalog";
import { RPG_COOLDOWNS_MS } from "../../cooldownCatalog";
import { resolveCorruptionPetSynergy, SHOP_ITEM_MAP } from "../../rpgCatalog";
import {
  getPendingWealthTax,
  getRemainingCooldownMs,
  getRemainingJailMs,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withItemsDelta,
  withJailUntil,
  withPendingWealthTax,
  withUpdatedCooldown,
  type CrateType,
} from "../../rpgState";
import { DEFAULT_GROUP_TREASURY } from "./rpgEconomy.constants";
import { CORRUPTION_SUCCESS_STORIES, MEGA_CORRUPTION_SUCCESS_STORIES } from "./corruptionStories";
import type { CorruptionResult } from "./rpgEconomy.types";
import {
  buildCorruptionOttNotes,
  buildCorruptionSuccessNotes,
  computeCorruptionOttFine,
} from "./corruption.helper";
import { Jobs } from "./jobs";

const CORRUPTION_MIN_LEVEL = 25;
const MEGA_CORRUPTION_MIN_LEVEL = 75;
const CORRUPTION_MIN_TREASURY = 50_000_000n;
const MEGA_CORRUPTION_MIN_TREASURY = 150_000_000n;

export abstract class Corruption extends Jobs {
  async runCorruption(
    groupJid: string,
    userJid: string,
    mega: boolean,
    now: Date = new Date(),
  ): Promise<CorruptionResult> {
    const actionKey = mega ? "megakorupsi" : "korupsi";
    const minLevelRequired = mega ? MEGA_CORRUPTION_MIN_LEVEL : CORRUPTION_MIN_LEVEL;
    const minTreasuryRequired = mega ? MEGA_CORRUPTION_MIN_TREASURY : CORRUPTION_MIN_TREASURY;
    const cooldownMs = RPG_COOLDOWNS_MS[actionKey] ?? 15 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const effectiveLevel = resolveEffectiveLevel(profile);
      if (effectiveLevel < minLevelRequired) {
        throw new AppUserError(
          `Aksi *.${actionKey}* membutuhkan minimal *Level ${String(minLevelRequired)}* (levelmu saat ini Lv.${String(effectiveLevel)}).`,
        );
      }

      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      if (currentTreasury < minTreasuryRequired) {
        throw new AppUserError(
          `Kas grup sedang kosong/kritis! Minimal saldo kas *${formatRupiah(minTreasuryRequired)}* untuk aksi *.${actionKey}* saat ini.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      const jailRemaining = getRemainingJailMs(state, nowMs);
      if (jailRemaining > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan KPK grup! Bebas dalam *${formatRemainingDuration(jailRemaining)}*.`,
        );
      }

      const cooldownRemaining = getRemainingCooldownMs(state, actionKey, cooldownMs, nowMs);
      if (cooldownRemaining > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(cooldownRemaining)}* lagi sebelum berani .${actionKey} lagi.`,
        );
      }

      const skillBonusRate = Math.min(
        0.05,
        state.skills.cha * 0.00025 + state.skills.luk * 0.00015,
      );
      const synergy = resolveCorruptionPetSynergy(state);
      const baseSuccessRate = mega ? 0.25 : 0.4;
      const maxSuccessRate = mega ? 0.45 : 0.58;
      const effectiveSuccessRate = Math.min(
        maxSuccessRate,
        baseSuccessRate + skillBonusRate + synergy.successRateBonus,
      );
      const success = this.random.chance(effectiveSuccessRate);

      if (success) {
        const baseGain = BigInt(
          mega
            ? this.random.intBetween(20_000_000, 35_000_000)
            : this.random.intBetween(8_000_000, 15_000_000),
        );

        let syndicateBonusPct = 0;
        let syndicateLabel: string | null = null;
        if (synergy.bonusTriggerChance > 0 && this.random.chance(synergy.bonusTriggerChance)) {
          if (synergy.tier3Chance > 0 && this.random.chance(synergy.tier3Chance)) {
            syndicateBonusPct = 60;
            syndicateLabel = "JACKPOT SINDIKAT +60%";
          } else if (synergy.tier2Chance > 0 && this.random.chance(synergy.tier2Chance)) {
            syndicateBonusPct = 35;
            syndicateLabel = "Markup Besar +35%";
          } else {
            syndicateBonusPct = 18;
            syndicateLabel = "Bonus Tim Pet +18%";
          }
        }

        const totalMoneyBonusPct = synergy.guaranteedMoneyPct + syndicateBonusPct;
        const gainWithPet =
          totalMoneyBonusPct > 0 ? (baseGain * BigInt(100 + totalMoneyBonusPct)) / 100n : baseGain;
        const scaledGain = applyPrestigeMoneyBoost(
          scaleMoneyByLevel(gainWithPet, effectiveLevel),
          state.prestige,
        );
        const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledGain);

        const baseRawXp = mega ? 320 : 120;
        const baseXp = applyGroupXpEvent(groupJid, baseRawXp, nowMs);
        const xpGained = capXpBoost(
          baseRawXp,
          applyPrestigeXpBoost(
            synergy.phonixXpPct > 0
              ? Math.round((baseXp * (100 + synergy.phonixXpPct)) / 100)
              : baseXp,
            state.prestige,
          ),
          state.legacyStars,
        );
        const treasuryShare = moneyGained / 5n;
        const maxTreasuryDrainPerAction = (currentTreasury * 5n) / 100n;
        const treasuryDeduction = minBigInt(
          currentTreasury,
          treasuryShare,
          maxTreasuryDrainPerAction,
        );
        const nextTreasury = maxBigInt(0n, currentTreasury - treasuryDeduction);
        let nextState = withUpdatedCooldown(state, actionKey, nowMs);

        const crateChance = Math.min(0.85, (mega ? 0.35 : 0.2) + synergy.totalCrateBonus);
        let crateGained: CrateType | null = null;
        if (this.random.chance(crateChance)) {
          crateGained = mega ? "mythic" : "common";
          nextState = withCrateDelta(nextState, crateGained, 1);
        }

        const itemsGained: { id: string; label: string; qty: number }[] = [];
        const itemDeltas: Record<string, number> = {};
        if (synergy.nagaOwned && this.random.chance(synergy.nagaEmasChance)) {
          const emasQty =
            synergy.nagaEmasMax > 1 ? this.random.intBetween(1, synergy.nagaEmasMax) : 1;
          itemDeltas.emas = emasQty;
          itemsGained.push({
            id: "emas",
            label: SHOP_ITEM_MAP.get("emas")?.label ?? "Bongkahan Emas",
            qty: emasQty,
          });
        }
        if (
          synergy.nagaOwned &&
          synergy.nagaBerlianChance > 0 &&
          this.random.chance(synergy.nagaBerlianChance)
        ) {
          itemDeltas.berlian = 1;
          itemsGained.push({
            id: "berlian",
            label: SHOP_ITEM_MAP.get("berlian")?.label ?? "Berlian",
            qty: 1,
          });
        }
        if (Object.keys(itemDeltas).length > 0) {
          nextState = withItemsDelta(nextState, itemDeltas);
        }

        const updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { increment: moneyGained },
            totalMoneyEarned: { increment: moneyGained },
            experience: { increment: xpGained },
            rpgState: serializeRpgState(nextState),
          },
        });

        if (tenant) {
          await tx.tenantGroup.update({
            where: { groupJid },
            data: { treasuryBalance: nextTreasury },
          });
        }

        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_EARN,
            amount: moneyGained,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: actionKey,
          },
          tx,
        );

        const pool = mega ? MEGA_CORRUPTION_SUCCESS_STORIES : CORRUPTION_SUCCESS_STORIES;
        const story = pool[this.random.intBetween(0, pool.length - 1)] ?? pool[0];
        const settledProfile = await applyIncomePolicyInTx({
          tx,
          profile: updated,
          grossIncome: moneyGained,
          correlationId,
          txRepo: this.txRepo,
          now,
        });
        return {
          mega,
          success: true,
          story,
          amountDelta: moneyGained,
          xpGained,
          jailMinutes: 0,
          crateGained,
          itemsGained: itemsGained.length > 0 ? itemsGained : undefined,
          perkNote: buildCorruptionSuccessNotes(syndicateLabel, synergy, skillBonusRate),
          currentMoney: settledProfile.moneyBalance,
          treasuryBalance: nextTreasury,
        };
      }

      const fineOutcome = computeCorruptionOttFine(profile, state, synergy, mega, now);
      const baseJailMinutes = mega ? 20 : 8;
      const minJailMinutes = mega ? 12 : 4;
      const jailMinutes = Math.max(
        minJailMinutes,
        baseJailMinutes - synergy.centaurJailReductionMin,
      );
      const ottXpGained = 25 + synergy.phonixOttBonusXp;
      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + fineOutcome.paidFine);
      let nextState = withJailUntil(
        withUpdatedCooldown(state, actionKey, nowMs),
        nowMs + jailMinutes * 60 * 1000,
      );
      if (fineOutcome.unpaidShortfall > 0n) {
        nextState = withPendingWealthTax(
          nextState,
          getPendingWealthTax(nextState) + fineOutcome.unpaidShortfall,
        );
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(fineOutcome.walletDebit > 0n
            ? { moneyBalance: { decrement: fineOutcome.walletDebit } }
            : {}),
          ...(fineOutcome.bankDebit > 0n
            ? { bankBalance: { decrement: fineOutcome.bankDebit } }
            : {}),
          experience: { increment: ottXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (tenant && fineOutcome.paidFine > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      if (fineOutcome.walletDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -fineOutcome.walletDebit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `${actionKey}_ott`,
          },
          tx,
        );
      }

      if (fineOutcome.bankDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.BANK,
            type: MemberTransactionType.RPG_LOSS,
            amount: -fineOutcome.bankDebit,
            balanceBefore: profile.bankBalance,
            balanceAfter: updated.bankBalance,
            correlationId,
            note: `${actionKey}_ott_bank_autodebit`,
          },
          tx,
        );
      }

      return {
        mega,
        success: false,
        story: mega
          ? "OTT KPK GRUP! Kamu tertangkap tangan bawa koper uang tunai dan langsung pakai rompi oranye!"
          : "KETANGKAP KPK! Bukti kuitansi palsumu bocor ke grup dan kamu langsung diciduk!",
        amountDelta: -fineOutcome.rawFine,
        xpGained: ottXpGained,
        jailMinutes,
        perkNote: buildCorruptionOttNotes(synergy, baseJailMinutes, jailMinutes),
        lawyerDiscounted: fineOutcome.hasLawyer,
        currentMoney: updated.moneyBalance,
        treasuryBalance: nextTreasury,
      };
    });
  }
}
