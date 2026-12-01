import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, scaleMoneyByLevel } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { INFINITE_RPG_COOLDOWNS_MS } from "../cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import {
  applyPetExpGain,
  BOSS_FIGHT_SPECS,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  getPetDisplayName,
  isSoloEndgameBossId,
  normalizeBossFightId,
  PET_KUCING_BOSS_DROP_BONUS,
  PET_KYUBI_BOSS_MONEY_PCT,
  PET_PHONIX_BOSS_XP_PCT,
  PET_SPECIES_PERKS,
  SOLO_ENDGAME_BOSS_SPECS,
} from "../rpgCatalog";
import {
  getActiveFoodBuff,
  getPetHungerScale,
  MAX_PET_LEVEL,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withHp,
  withItemsDelta,
  withPetState,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
  type CrateType,
} from "../rpgState";
import { getBossCooldownKey } from "./infinite.constants";
import type { BossFightResult } from "./combatAndGear.types";
import { applyActivePetCombatProgression, resolveSoloBossRound, validateSoloBossEntry } from "./combatRules";
import { SoloBossOverview } from "./soloBossOverview";

export abstract class SoloBossCombat extends SoloBossOverview {
  async fightBoss(
    groupJid: string,
    userJid: string,
    rawBossId: string,
    now: Date = new Date(),
  ): Promise<BossFightResult> {
    const bossId = normalizeBossFightId(rawBossId);
    if (!bossId) {
      throw new AppUserError(
        "Boss tidak ditemukan! Ketik *.fight* untuk melihat daftar semua solo boss.",
      );
    }

    const isEndgame = isSoloEndgameBossId(bossId);
    const petSpec = !isEndgame ? BOSS_FIGHT_SPECS[bossId] : null;
    const endgameSpec = isEndgame ? SOLO_ENDGAME_BOSS_SPECS[bossId] : null;
    const baseSpec = endgameSpec ?? petSpec;
    if (!baseSpec) {
      throw new AppUserError("Konfigurasi boss tidak ditemukan.");
    }
    const bossTitle = baseSpec.bossName;
    const cooldownKey = endgameSpec ? endgameSpec.cooldownKey : getBossCooldownKey(bossId);
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[cooldownKey] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const effectiveLevel = resolveEffectiveLevel(profile);
      const state = parseRpgState(profile.rpgState);
      validateSoloBossEntry(
        state,
        effectiveLevel,
        endgameSpec,
        bossTitle,
        cooldownKey,
        cooldownMs,
        nowMs,
      );

      const { won, evolved, evolvedFrom, bossName, bossPower, playerPower, featured, hpLost, hpAfter, fatalGuard, wearDelta, executionerCrit, vampiricHealed, autoWin, bossSlayerPct, thornsBossPct } = resolveSoloBossRound(
        state, effectiveLevel, bossId, baseSpec, petSpec, bossTitle, nowMs, this.random,
      );
      let nextState = withUpdatedCooldown(withHp(state, hpAfter), cooldownKey, nowMs);
      nextState = { ...nextState, lastSoloBossAt: nowMs };
      if (hpAfter === 0 && effectiveLevel >= 15) {
        nextState = withUgdUntil(nextState, nowMs + 10 * 60 * 1000);
      }
      nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });
      if (won) {
        const passivePetExp = endgameSpec ? 250 + endgameSpec.tier * 25 : 150;
        nextState = applyActivePetCombatProgression(nextState, passivePetExp, 5);
      }

      const curBossPet = !isEndgame ? state.pets[bossId] : null;
      const petDisplayName =
        !isEndgame && curBossPet ? getPetDisplayName(bossId, curBossPet.stage) : "";

      if (!won) {
        const loseXp = endgameSpec ? 100 : 35;
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            experience: { increment: loseXp },
            rpgState: serializeRpgState(nextState),
          },
        });

        return {
          bossId,
          bossName,
          tierLabel: endgameSpec ? `Tier ${String(endgameSpec.tier)}`: undefined,
          evolved,
          evolvedFrom,
          autoWon: false,
          won: false,
          playerPower,
          bossPower,
          hpLost,
          hpAfter,
          moneyGained: 0n,
          xpGained: loseXp,
          crateGained: null,
          petDropped: false,
          petNewLevel: curBossPet?.level ?? 0,
          petDisplayName,
          perkNote: null,
          currentMoney: profile.moneyBalance,
          swordDurabilityAfter: nextState.tools.sword.durability,
          armorDurabilityAfter: nextState.tools.armor.durability,
          vampiricHealed: 0,
          enchantNote: fatalGuard.survivalNote,
        };
      }

      const hungerScale = getPetHungerScale(featured);
      const kyubiMoneyBonusPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? Math.round(PET_KYUBI_BOSS_MONEY_PCT[featured.stage] * hungerScale)
          : 0;
      const kucingLuckBonus =
        featured?.id === "kucing" && featured.stage > 0
          ? PET_KUCING_BOSS_DROP_BONUS[featured.stage] * hungerScale
          : 0;
      const phonixXpBonusPct =
        featured?.id === "phonix" && featured.stage > 0
          ? Math.round(PET_PHONIX_BOSS_XP_PCT[featured.stage] * hungerScale)
          : 0;

      const evolvedMoneyPct = evolved ? 50 : 0;
      const execMoneyPct = executionerCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
      const rawBaseMoney = BigInt(this.random.intBetween(baseSpec.minMoney, baseSpec.maxMoney));
      const moneyBonusPct = kyubiMoneyBonusPct + evolvedMoneyPct + execMoneyPct;
      const moneyWithPerk =
        moneyBonusPct > 0
          ? (rawBaseMoney * BigInt(100 + moneyBonusPct)) / 100n
          : rawBaseMoney;
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        applyPrestigeMoneyBoost(scaleMoneyByLevel(moneyWithPerk, effectiveLevel), state.prestige),
      );

      const dropMult = (executionerCrit ? 2 : 1) * (evolved ? 1.5 : 1);
      let crateGained: CrateType | null = null;
      const materialsGained: Record<string, number> = {};

      if (endgameSpec) {
        const emasQty = this.random.intBetween(endgameSpec.emasMin, endgameSpec.emasMax);
        const berlianQty = this.random.intBetween(endgameSpec.berlianMin, endgameSpec.berlianMax);
        materialsGained.emas = emasQty;
        materialsGained.berlian = berlianQty;
        if (endgameSpec.guaranteedBatutempa) {
          materialsGained.batutempa =
            (materialsGained.batutempa ?? 0) + endgameSpec.guaranteedBatutempa;
        }
        for (const extraDrop of endgameSpec.bonusDrops) {
          const adjChance = Math.min(0.95, extraDrop.chance * (executionerCrit ? 1.35 : 1));
          if (this.random.chance(adjChance)) {
            materialsGained[extraDrop.id] = (materialsGained[extraDrop.id] ?? 0) + 1;
          }
        }

        const primaryChance = Math.min(0.98, endgameSpec.crateDropChance + kucingLuckBonus);
        if (this.random.chance(primaryChance)) {
          crateGained = endgameSpec.crateDrop;
        } else if (endgameSpec.guaranteedCrate && endgameSpec.fallbackCrate) {
          crateGained = endgameSpec.fallbackCrate;
        } else if (
          endgameSpec.fallbackCrate &&
          this.random.chance(Math.min(0.85, 0.35 + kucingLuckBonus))
        ) {
          crateGained = endgameSpec.fallbackCrate;
        }
      } else if (petSpec) {
        const primaryCrateChance = Math.min(
          0.9,
          (petSpec.crateDropChance + kucingLuckBonus) * dropMult,
        );
        if (this.random.chance(primaryCrateChance)) {
          crateGained = petSpec.crateDrop;
        }
      }

      if (crateGained) {
        nextState = withCrateDelta(nextState, crateGained, 1);
      }
      if (Object.keys(materialsGained).length > 0) {
        nextState = withItemsDelta(nextState, materialsGained);
      }

      let petDropped = false;
      let petNewLevel = curBossPet?.level ?? 0;
      if (petSpec && curBossPet) {
        const petDropChance = Math.min(
          0.75,
          (petSpec.petDropChance + kucingLuckBonus) * dropMult,
        );
        if (this.random.chance(petDropChance)) {
          petDropped = true;
          const curStatePet = nextState.pets[petSpec.id];
          if (curStatePet.level === 0) {
            petNewLevel = 1;
            nextState = withPetState(nextState, petSpec.id, {
              level: 1,
              exp: 0,
              hunger: 100,
              stage: curStatePet.stage,
            });
          } else if (curStatePet.level < 10) {
            petNewLevel = Math.min(MAX_PET_LEVEL, curStatePet.level + 1);
            nextState = withPetState(nextState, petSpec.id, {
              level: petNewLevel,
              exp: curStatePet.exp,
              hunger: 100,
              stage: curStatePet.stage,
            });
          } else {
            const expAward = applyPetExpGain(curStatePet.level, curStatePet.exp, 2_000, MAX_PET_LEVEL);
            petNewLevel = expAward.level;
            nextState = withPetState(nextState, petSpec.id, {
              level: expAward.level,
              exp: expAward.exp,
              hunger: 100,
              stage: curStatePet.stage,
            });
          }
        }
      }

      const bossFrenzyXpMult = isFlashWeatherActive(groupJid, "boss_frenzy", nowMs) ? 1.35 : 1;
      const evolvedXpMult = evolved ? 1.5 : 1;
      const foodXpPct = getActiveFoodBuff(state, nowMs)?.xpPct ?? 0;
      const boostedXp =
        phonixXpBonusPct > 0 || foodXpPct > 0
          ? Math.round((baseSpec.xp * (100 + phonixXpBonusPct + foodXpPct) * bossFrenzyXpMult * evolvedXpMult) / 100)
          : Math.round(baseSpec.xp * bossFrenzyXpMult * evolvedXpMult);
      const xpGained = capXpBoost(baseSpec.xp, applyPrestigeXpBoost(
        applyGroupXpEvent(groupJid, boostedXp, nowMs),
        state.prestige,
      ), state.legacyStars);

      const perkNotes: string[] = [];
      if (featured && featured.stage > 0) {
        const featName = getPetDisplayName(featured.id, featured.stage);
        perkNotes.push(`${featName} (${PET_SPECIES_PERKS[featured.id].title})`);
      }

      const enchantNotes: string[] = [];
      if (fatalGuard.survivalNote) {
        enchantNotes.push(fatalGuard.survivalNote);
      }
      if (bossSlayerPct > 0) {
        enchantNotes.push(`Boss Slayer (+${String(bossSlayerPct)}% ATK)`);
      }
      if (thornsBossPct > 0) enchantNotes.push(`Thorns (+${String(thornsBossPct)}% Counter Boss)`);
      if (executionerCrit) enchantNotes.push("Executioner Crit (+20% ATK, +25% Cuan, 2x Drop)");
      if (vampiricHealed > 0) enchantNotes.push(`Vampiric (+${String(vampiricHealed)} HP)`);
      if (evolved) enchantNotes.push("Bonus Evolved Boss (+50% Cuan & Drop)");

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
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
          note: `boss_${bossId}`,
        },
        tx,
      );
      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyGained, correlationId, txRepo: this.txRepo, now,
      });
      return {
        bossId,
        bossName,
        tierLabel: endgameSpec ? `Tier ${String(endgameSpec.tier)}`: undefined,
        evolved,
        evolvedFrom,
        autoWon: autoWin,
        won: true,
        playerPower,
        bossPower,
        hpLost,
        hpAfter,
        moneyGained,
        xpGained,
        crateGained,
        ...(Object.keys(materialsGained).length > 0 ? { materialsGained } : {}),
        petDropped,
        petNewLevel,
        petDisplayName,
        perkNote: perkNotes.length > 0 ? perkNotes.join(", ") : null,
        currentMoney: settledProfile.moneyBalance,
        swordDurabilityAfter: nextState.tools.sword.durability,
        armorDurabilityAfter: nextState.tools.armor.durability,
        vampiricHealed,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }
}
