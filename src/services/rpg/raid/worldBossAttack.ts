import { MAX_ACTIVE_GROUPS } from "./raid.constants";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { distributeWorldBossPoolInTx } from "./worldBossReward.helper";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import { WORLD_BOSS_ATTACK_COOLDOWN_MS, WORLD_BOSS_RESPAWN_COOLDOWN_MS } from "../cooldownCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  PET_KYUBI_ACTIVE_MONEY_PCT,
} from "../rpgCatalog";
import {
  DAILY_WORLD_BOSS_HIT_CAP,
  getDailyActivityForDay,
  getPetHungerScale,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  isBuffActive,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withBossRaidStatsDelta,
  withDailyActivityUpdated,
  withHp,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
} from "../rpgState";
import { WORLD_BOSS_MIN_HP } from "./raid.constants";
import type { WorldBossAttackResult } from "./raid.types";
import { evictOldestIfNeeded, applyXpMultipliers } from "./raid.rules";
import { WorldBossOverview } from "./worldBossOverview";
import { resolveWorldBossHit } from "./worldBossHit";

export abstract class WorldBossAttack extends WorldBossOverview {
  async attackWorldBoss(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<WorldBossAttackResult> {
    return this.runBossOperation(groupJid, async () => {
      await this.sweepAndPersistBoss(groupJid, nowMs);
      const before = this.snapshotBossState(groupJid);

      const normUser = normalizeUserJid(userJid);
      if (!normUser) {
        throw new AppUserError("Identitas pengguna tidak valid.");
      }

      let boss = this.activeBossByGroup.get(groupJid);
      let autoSpawned = false;
      if (!boss || boss.currentHp <= 0) {
        const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
        if (respawnAt > nowMs) {
          throw new AppUserError(
            `World Boss sedang istirahat! Boss baru muncul dalam *${formatRemainingDuration(respawnAt - nowMs)}*.`,
          );
        }
        boss = await this.createFreshWorldBoss(groupJid, nowMs);
        autoSpawned = true;
      }

      const activeBoss = boss;
      const correlationId = generateCorrelationId();
      const todayKey = toWibDateKey(new Date(nowMs));

      return this.db.$transaction(async (tx) => {
        await this.checkBossInTx(tx, groupJid, before);
        await lockMemberProfilesInTx(tx, groupJid, normUser, ...activeBoss.damageByUser.keys());
        const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
        const state = parseRpgState(profile.rpgState);

        const jailRem = getRemainingJailMs(state, nowMs);
        if (jailRem > 0) {
          throw new AppUserError(
            `Kamu sedang di penjara (*${formatRemainingDuration(jailRem)}*)! Tidak bisa ikut raid.`,
          );
        }
        const ugdRem = getRemainingUgdMs(state, nowMs);
        if (ugdRem > 0) {
          throw new AppUserError(
            `Kamu sedang dirawat di UGD (*${formatRemainingDuration(ugdRem)}*)! Pulihkan diri dulu.`,
          );
        }
        if (state.hp < WORLD_BOSS_MIN_HP) {
          throw new AppUserError(
            `HP terlalu rendah (${String(state.hp)}/${String(MAX_PLAYER_HP)})! Gunakan *.heal* sebelum menyerang World Boss.`,
          );
        }

        const cdRem = getRemainingCooldownMs(
          state,
          "worldboss_hit",
          WORLD_BOSS_ATTACK_COOLDOWN_MS,
          nowMs,
        );
        if (cdRem > 0) {
          throw new AppUserError(
            `Tenagamu masih pulih! Serang World Boss lagi dalam *${formatRemainingDuration(cdRem)}*.`,
          );
        }

        const hitsToday = getDailyActivityForDay(state, todayKey).worldBossHits;
        if (hitsToday >= DAILY_WORLD_BOSS_HIT_CAP) {
          throw new AppUserError(
            `Kuota serangan World Boss hari ini sudah habis (${String(hitsToday)}/${String(DAILY_WORLD_BOSS_HIT_CAP)} hit/hari, reset 00:00 WIB).`,
          );
        }

        const effectiveLevel = resolveEffectiveLevel(profile);
        const {
          featured,
          swordEnchant,
          swordActive,
          armorActive,
          isCrit,
          bossFrenzyActive,
          damageDealt,
          hpLost,
          hpAfter,
        } = resolveWorldBossHit(state, effectiveLevel, activeBoss, groupJid, nowMs, this.random);

        const basePartXp = bossFrenzyActive ? Math.round(45 * 1.35) : 45;
        const participationXp = Math.min(90, applyPrestigeXpBoost(
          applyPhonixActiveXpBonus(
            applyXpMultipliers(
              basePartXp,
              state.skills.int,
              isBuffActive(state, "ramuanxp", nowMs),
              groupJid,
              nowMs,
              state.legacyStars,
            ),
            state,
          ),
          state.prestige,
        ));

        // Direct reward per hit agar setiap anggota antusias berkontribusi menyerang World Boss
        const execMoneyBonusPct =
          isCrit && swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
        const kyubiHitMoneyPct =
          featured?.id === "kyubi" && featured.stage > 0
            ? Math.round(PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage] * getPetHungerScale(featured))
            : 0;
        const rawHitMoney = applyPrestigeMoneyBoost(
          (BigInt(Math.max(25_000, damageDealt * 50)) *
            BigInt(100 + execMoneyBonusPct + kyubiHitMoneyPct)) /
            100n,
          state.prestige,
        );
        const hitMoneyGained = clampMoneyCredit(profile.moneyBalance, rawHitMoney);

        const maxCombatLv = Math.max(
          swordActive ? state.tools.sword.level : 0,
          armorActive ? state.tools.armor.level : 0,
        );
        const wearDelta = computeGearDurabilityWear(
          maxCombatLv,
          5,
          featured,
          this.random.chance(0.35),
        );
        let updatedState = withUpdatedCooldown(withHp(state, hpAfter), "worldboss_hit", nowMs);
        updatedState = withDailyActivityUpdated(updatedState, todayKey, { worldBossHits: 1 });
        if (hpAfter === 0 && effectiveLevel >= 15) {
          updatedState = withUgdUntil(updatedState, nowMs + 10 * 60 * 1000);
        }
        updatedState = withToolsDurabilityDelta(updatedState, {
          sword: wearDelta,
          armor: wearDelta,
        });
        updatedState = withBossRaidStatsDelta(updatedState, { damageDelta: damageDealt });

        const updatedAttacker = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            ...(hitMoneyGained > 0n
              ? {
                  moneyBalance: { increment: hitMoneyGained },
                  totalMoneyEarned: { increment: hitMoneyGained },
                }
              : {}),
            experience: { increment: participationXp },
            rpgState: serializeRpgState(updatedState),
          },
        });

        if (hitMoneyGained > 0n) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: normUser,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: hitMoneyGained,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updatedAttacker.moneyBalance,
              correlationId,
              note: "worldboss_hit",
            },
            tx,
          );
        }

        activeBoss.currentHp = Math.max(0, activeBoss.currentHp - damageDealt);
        activeBoss.hitsCount += 1;
        activeBoss.damageByUser.set(
          normUser,
          (activeBoss.damageByUser.get(normUser) ?? 0) + damageDealt,
        );

        await applyIncomePolicyInTx({
          tx,
          profile: updatedAttacker,
          grossIncome: hitMoneyGained,
          correlationId: correlationId,
          txRepo: this.txRepo,
          now: new Date(nowMs),
        });
        if (activeBoss.currentHp > 0) {
          await this.persistGroupBossState(groupJid, tx);
          return {
            autoSpawned,
            bossName: activeBoss.spec.name,
            damageDealt,
            isCrit,
            bossHpAfter: activeBoss.currentHp,
            bossMaxHp: activeBoss.spec.maxHp,
            hpLost,
            hpAfter,
            hitMoneyGained,
            participationXp,
            defeated: false,
            distributions: [],
            totalPoolPaid: 0n,
          };
        }

        // Boss defeated! Distribute pool proportionally with single-attacker anti-monopoly cap
        const { rankings, distributions, totalPoolPaid } = await distributeWorldBossPoolInTx({
          profileRepo: this.profileRepo,
          txRepo: this.txRepo,
          tx,
          groupJid,
          finisherJid: normUser,
          activeBoss,
          correlationId,
          nowMs,
        });

        this.activeBossByGroup.delete(groupJid);
        this.bossRespawnAtByGroup.set(groupJid, nowMs + WORLD_BOSS_RESPAWN_COOLDOWN_MS);
        this.pushBossHistory(groupJid, {
          bossId: activeBoss.spec.id,
          bossName: activeBoss.spec.name,
          maxHp: activeBoss.spec.maxHp,
          remainingHp: 0,
          outcome: "defeated",
          defeatedAt: nowMs,
          finisherJid: normUser,
          rankings,
        });
        evictOldestIfNeeded(this.bossRespawnAtByGroup, MAX_ACTIVE_GROUPS);
        await this.persistGroupBossState(groupJid, tx);

        return {
          autoSpawned,
          bossName: activeBoss.spec.name,
          damageDealt,
          isCrit,
          bossHpAfter: 0,
          bossMaxHp: activeBoss.spec.maxHp,
          hpLost,
          hpAfter,
          hitMoneyGained,
          participationXp,
          defeated: true,
          distributions,
          totalPoolPaid,
        };
      });
    });
  }
}
