import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, scaleMoneyByLevel } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import {
  applyPhonixActiveXpBonus,
  computeDungeonPowerBonusPct,
  computeGearDurabilityWear,
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_CHRONO_EDGE_POWER_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  ENCHANT_SOUL_BREAKER_POWER_PCT,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  resolveDungeonPetSynergy,
  resolveFatalHpSurvival,
} from "../rpgCatalog";
import {
  computeBossHpDamage,
  computeSkillAgiCritRate,
  getFeaturedPet,
  getPetHungerScale,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withHp,
  withItemsDelta,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
  type CrateType,
} from "../rpgState";
import { DUNGEON_BOSSES } from "./interaction.constants";
import type { DungeonRunResult } from "./interaction.types";
import { DungeonLobbyService } from "./dungeonLobby";
import { validateDungeonParticipant } from "./dungeonTier";

export abstract class DungeonRaid extends DungeonLobbyService {
  async startDungeonRaid(
    groupJid: string,
    actorJid: string,
    now: Date = new Date(),
  ): Promise<DungeonRunResult> {
    const nowMs = now.getTime();
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Belum ada lobby dungeon! Ketik *.dungeon* untuk membuat lobby.");
    }

    const normActor = normalizeUserJid(actorJid);
    if (lobby.hostJid !== normActor) {
      throw new AppUserError("Hanya host pembuat lobby yang bisa menjalankan *.dungeon mulai*.");
    }

    this.dungeonLobbies.delete(groupJid);
    const baseBossName =
      DUNGEON_BOSSES[this.random.intBetween(0, DUNGEON_BOSSES.length - 1)] ?? DUNGEON_BOSSES[0];
    const teamSize = lobby.players.length;
    const baseLootEach = BigInt(this.random.intBetween(400_000, 900_000));
    const teamBonusBasis = BigInt(100 + (teamSize - 1) * 16);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, ...lobby.players);
      const loaded: {
        profile: GroupMemberProfile;
        effectiveLevel: number;
        state: ReturnType<typeof parseRpgState>;
        execCrit: boolean;
      }[] = [];
      let baseTeamPower = 0;
      let teamPower = 0;

      for (const jid of lobby.players) {
        const profile = await this.profileRepo.findOrCreate(groupJid, jid, tx);
        const effectiveLevel = resolveEffectiveLevel(profile);
        const state = parseRpgState(profile.rpgState);
        validateDungeonParticipant(effectiveLevel, state, lobby.minLevel, nowMs);
        const basePower = calculatePlayerCombatPower(effectiveLevel, state);
        const swActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
        const armActive = state.tools.armor.level > 0 && state.tools.armor.durability > 0;
        const swEnchant = swActive ? state.tools.sword.enchant : null;
        const armEnchant = armActive ? state.tools.armor.enchant : null;
        const slayerPct =
          swEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_PCT[swEnchant.tier] : 0;
        const chronoPct =
          swEnchant?.id === "chrono_edge" ? ENCHANT_CHRONO_EDGE_POWER_PCT[swEnchant.tier] : 0;
        const breakerPct =
          swEnchant?.id === "soul_breaker" ? ENCHANT_SOUL_BREAKER_POWER_PCT[swEnchant.tier] : 0;
        const thornsPct =
          armEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armEnchant.tier] : 0;
        const execCritChance =
          swEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swEnchant.tier] : 0;
        const totalCrit = Math.min(0.6, computeSkillAgiCritRate(state.skills.agi) + execCritChance);
        const execCrit = totalCrit > 0 && this.random.chance(totalCrit);
        const memberPower = Math.round(
          basePower * (1 + (slayerPct + chronoPct + breakerPct + thornsPct + (execCrit ? 20 : 0)) / 100),
        );
        const bonusRoll = this.random.intBetween(8, 28);
        baseTeamPower += basePower + bonusRoll;
        teamPower += memberPower + bonusRoll;
        loaded.push({ profile, effectiveLevel, state, execCrit });
      }

      // Skala boss dungeon wajib setara total teamPower; Berserk memakai power dasar (92%-112%)
      // sehingga Enchant & Pet Stage 4-5 mampu menembus Berserk untuk 2x loot, Guaranteed Mythic Crate & Material!
      const berserk = this.random.chance(0.2);
      const bossName = berserk ? `${baseBossName} [BERSERK]` : baseBossName;
      const bossMinPower = berserk
        ? Math.max(145, Math.round(baseTeamPower * 0.92))
        : Math.max(90, Math.round(teamPower * 0.7));
      const bossMaxPower = berserk
        ? Math.max(195, Math.round(baseTeamPower * 1.12))
        : Math.max(130, Math.round(teamPower * 0.99));
      const bossPower = this.random.intBetween(bossMinPower, bossMaxPower);
      const effectiveBossPower = Math.max(100, Math.round(bossPower / Math.max(1, teamSize)));
      const powerBonusPct = computeDungeonPowerBonusPct(effectiveBossPower);
      const won = teamPower >= bossPower;
      const teamMaxLevel = loaded.reduce(
        (maxLv, entry) => Math.max(maxLv, entry.effectiveLevel),
        1,
      );
      const members: DungeonRunResult["members"] = [];

      for (const { profile, effectiveLevel, state, execCrit } of loaded) {
        const levelSharePct =
          teamSize > 1 && effectiveLevel < teamMaxLevel
            ? Math.max(35, Math.min(100, Math.round((effectiveLevel * 100) / teamMaxLevel)))
            : 100;
        const featured = getFeaturedPet(state);
        const dungeonPets = resolveDungeonPetSynergy(state);
        const petMitPct = Math.min(25, dungeonPets.griffinMitPct + dungeonPets.phonixMitPct);
        const petMitFactor = Math.max(
          0.55,
          1 - (petMitPct * getPetHungerScale(featured)) / 100,
        );
        const hpLost = computeBossHpDamage(
          won ? 28 : berserk ? 60 : 50,
          state,
          won ? 12 : 24,
          petMitFactor,
        );
        const rawHpAfter = Math.max(0, state.hp - hpLost);
        const fatalGuard = resolveFatalHpSurvival(rawHpAfter, won, state, (c) =>
          this.random.chance(c),
        );
        const swActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
        const vampiricHeal =
          won && fatalGuard.hpAfter > 0 && swActive && state.tools.sword.enchant?.id === "vampiric"
            ? ENCHANT_VAMPIRIC_HEAL[state.tools.sword.enchant.tier]
            : 0;
        const hpAfter =
          vampiricHeal > 0
            ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHeal)
            : fatalGuard.hpAfter;

        const maxGearLv = Math.max(
          swActive ? state.tools.sword.level : 0,
          state.tools.armor.durability > 0 ? state.tools.armor.level : 0,
        );
        const wearDelta = computeGearDurabilityWear(
          maxGearLv,
          5,
          featured,
          this.random.chance(0.35),
        );
        let nextState = withUpdatedCooldown(withHp(state, hpAfter), "dungeon", nowMs);
        if (hpAfter === 0 && effectiveLevel >= 15) {
          nextState = withUgdUntil(nextState, nowMs + 10 * 60 * 1000);
        }
        nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });

        let moneyGained = 0n;
        let xpGained = capXpBoost(60, applyGroupXpEvent(groupJid, applyPhonixActiveXpBonus(60, state), nowMs), state.legacyStars);
        let crateGained: CrateType | null = null;
        const itemsGained: Record<string, number> = {};

        if (won) {
          const berserkMultBasis = berserk ? 200n : 100n;
          const execMoneyPct = execCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
          // Dungeon pemula (< Lv.20) diskalakan agar Hari ke-1 tidak langsung panen jutaan rupiah
          const earlyScaleBasis =
            effectiveLevel < 10 ? 40n : effectiveLevel < 15 ? 55n : effectiveLevel < 20 ? 75n : 100n;

          const boosted =
            (baseLootEach *
              teamBonusBasis *
              berserkMultBasis *
              BigInt(100 + powerBonusPct) *
              BigInt(100 + dungeonPets.kyubiMoneyPct + execMoneyPct) *
              BigInt(levelSharePct) *
              earlyScaleBasis) /
            1_000_000_000_000n;
          moneyGained = clampMoneyCredit(
            profile.moneyBalance,
            applyPrestigeMoneyBoost(scaleMoneyByLevel(boosted, effectiveLevel), state.prestige),
          );

          const rawBaseXp = Math.round(
            ((180 + teamSize * 45 + Math.min(400, Math.round(effectiveBossPower * 0.15))) *
              levelSharePct) /
              100,
          );
          const berserkXpMult = berserk ? 1.75 : 1;
          const baseDungeonXp = Math.round(
            (rawBaseXp * berserkXpMult * (100 + dungeonPets.phonixXpPct)) / 100,
          );
          xpGained = capXpBoost(rawBaseXp, applyGroupXpEvent(
            groupJid,
            applyPrestigeXpBoost(
              isFlashWeatherActive(groupJid, "boss_frenzy", nowMs)
                ? Math.round(baseDungeonXp * 1.35)
                : baseDungeonXp,
              state.prestige,
            ),
            nowMs,
          ), state.legacyStars);

          const crateChance = berserk
            ? 1
            : Math.min(0.92, (0.45 + dungeonPets.kucingDropBonus) * (execCrit ? 1.65 : 1));
          if (this.random.chance(crateChance)) {
            crateGained =
              effectiveBossPower >= 2_000 || (berserk && effectiveLevel >= 25)
                ? "mythic"
                : effectiveLevel >= 15 || (berserk && effectiveLevel >= 10)
                  ? "uncommon"
                  : "common";
            nextState = withCrateDelta(nextState, crateGained, 1);
          }

          itemsGained.emas =
            (berserk ? this.random.intBetween(3, 5) : this.random.intBetween(1, 2)) +
            (effectiveBossPower >= 1_500 ? 1 : 0) +
            (effectiveBossPower >= 3_200 ? 1 : 0);

          if (berserk) {
            itemsGained.berlian =
              effectiveBossPower >= 1_500
                ? this.random.intBetween(2, 3)
                : this.random.intBetween(1, 2);
          } else if (effectiveBossPower >= 3_000) {
            itemsGained.berlian = this.random.intBetween(1, 2);
          } else if (
            effectiveBossPower >= 1_500 ||
            this.random.chance(
              Math.min(0.75, 0.3 + dungeonPets.kucingDropBonus + dungeonPets.nagaMaterialBonusChance),
            )
          ) {
            itemsGained.berlian = 1;
          }

          const ramuanChance = Math.min(
            0.85,
            (berserk ? 0.45 : 0.2) + dungeonPets.kucingDropBonus,
          );
          if (this.random.chance(ramuanChance)) {
            itemsGained.ramuanpet = berserk && effectiveBossPower >= 2_500 ? 2 : 1;
          }

          const batuChance = Math.min(
            0.7,
            (berserk ? 0.3 : effectiveBossPower >= 1_500 ? 0.14 : 0.05) +
              dungeonPets.nagaMaterialBonusChance * 0.5,
          );
          if (this.random.chance(batuChance)) {
            itemsGained.batutempa = 1;
          }

          nextState = withItemsDelta(nextState, itemsGained);
        }

        const updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            ...(moneyGained > 0n
              ? {
                  moneyBalance: { increment: moneyGained },
                  totalMoneyEarned: { increment: moneyGained },
                }
              : {}),
            experience: { increment: xpGained },
            rpgState: serializeRpgState(nextState),
          },
        });

        if (moneyGained > 0n) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: profile.userJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: moneyGained,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: berserk ? "dungeon_berserk_clear" : "dungeon_clear",
            },
            tx,
          );
        }

        await applyIncomePolicyInTx({
          tx, profile: updated, grossIncome: moneyGained, correlationId: correlationId,
          txRepo: this.txRepo, now: now,
        });
        members.push({
          userJid: profile.userJid,
          moneyGained,
          xpGained,
          hpLost,
          hpAfter,
          crateGained,
          itemsGained,
        });
      }

      return {
        bossName,
        berserk,
        won,
        teamPower,
        bossPower,
        members,
      };
    });
  }
}
