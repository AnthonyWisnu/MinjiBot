import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { resolveRank } from "../../member/rank.service";
import {
  getPrestigeCost,
  getStartupValuation,
  PRESTIGE_BONUS_PERCENT_PER_STAR,
  PRESTIGE_MAX_LEVEL,
  PRESTIGE_MIN_PLAYER_LEVEL,
  PRESTIGE_REWARD_LIMIT,
  PRESTIGE_REWARD_POINTS,
} from "../careerPrestigeCatalog";
import { getLoanTotalDue } from "../netWorth";
import { getPetDisplayName } from "../rpgCatalog";
import {
  getFeaturedPet,
  getPendingWealthTax,
  parseRpgState,
  serializeRpgState,
  withPrestige,
} from "../rpgState";
import type { PrestigeOverview, RebirthResult, TopPrestigeEntry, TopStartupEntry, AssetSummary } from "./career.types";
import { ReleaseStatus } from "./releaseStatus";

export abstract class Prestige extends ReleaseStatus {
  async getPrestigeOverview(groupJid: string, userJid: string): Promise<PrestigeOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    return {
      prestige: state.prestige,
      maxPrestige: PRESTIGE_MAX_LEVEL,
      currentBoostPercent: state.prestige * PRESTIGE_BONUS_PERCENT_PER_STAR,
      playerLevel: resolveEffectiveLevel(profile),
      minLevelRequired: PRESTIGE_MIN_PLAYER_LEVEL,
      nextCost: state.prestige < PRESTIGE_MAX_LEVEL ? getPrestigeCost(state.prestige) : null,
      moneyBalance: profile.moneyBalance,
    };
  }

  async performRebirth(groupJid: string, userJid: string): Promise<RebirthResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      if (state.prestige >= PRESTIGE_MAX_LEVEL) {
        throw new AppUserError(
          `Kamu sudah mencapai Prestige tertinggi (${String(PRESTIGE_MAX_LEVEL)})!`,
        );
      }
      const effectiveLevel = resolveEffectiveLevel(profile);
      if (effectiveLevel < PRESTIGE_MIN_PLAYER_LEVEL) {
        throw new AppUserError(
          `Syarat .rebirth minimal Level ${String(PRESTIGE_MIN_PLAYER_LEVEL)} (levelmu saat ini Lv.${String(effectiveLevel)}).`,
        );
      }

      const cost = getPrestigeCost(state.prestige);
      if (profile.moneyBalance < cost) {
        throw new AppUserError(
          `Biaya Rebirth ke Prestige ${String(state.prestige + 1)} adalah ${formatRupiah(cost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const newPrestige = state.prestige + 1;
      const nextState = withPrestige(state, newPrestige);

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: cost } },
        data: {
          moneyBalance: { decrement: cost },
          limitBalance: { increment: PRESTIGE_REWARD_LIMIT },
          totalLimitsEarned: { increment: PRESTIGE_REWARD_LIMIT },
          pointsBalance: { increment: PRESTIGE_REWARD_POINTS },
          totalPointsEarned: { increment: PRESTIGE_REWARD_POINTS },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk melakukan Rebirth.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -cost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `rebirth:prestige_${String(newPrestige)}`,
        },
        tx,
      );

      return {
        newPrestige,
        newBoostPercent: newPrestige * PRESTIGE_BONUS_PERCENT_PER_STAR,
        costPaid: cost,
        limitBonus: PRESTIGE_REWARD_LIMIT,
        pointsBonus: PRESTIGE_REWARD_POINTS,
        currentMoney: updated.moneyBalance,
        currentLimit: updated.limitBalance,
      };
    });
  }

  async listTopPrestige(groupJid: string, limit = 10): Promise<TopPrestigeEntry[]> {
    const profiles = await this.db.groupMemberProfile.findMany({ where: { groupJid } });
    return profiles
      .filter((p) => !roleGuard.isSuperOwner(p.userJid))
      .map((p) => {
        const state = parseRpgState(p.rpgState);
        return {
          userJid: p.userJid,
          prestige: state.prestige,
          level: resolveEffectiveLevel(p),
          netCash: p.moneyBalance + p.bankBalance,
        };
      })
      .filter((e) => e.prestige > 0)
      .sort((a, b) => {
        if (b.prestige !== a.prestige) return b.prestige - a.prestige;
        return b.level - a.level;
      })
      .slice(0, limit);
  }

  async listTopStartups(groupJid: string, limit = 10): Promise<TopStartupEntry[]> {
    const profiles = await this.db.groupMemberProfile.findMany({ where: { groupJid } });
    const rows: TopStartupEntry[] = [];
    for (const p of profiles) {
      if (roleGuard.isSuperOwner(p.userJid)) continue;
      const state = parseRpgState(p.rpgState);
      if (!state.startup) continue;
      rows.push({
        userJid: p.userJid,
        startupName: state.startup.name,
        level: state.startup.level,
        employees: state.startup.employees,
        valuation: getStartupValuation(state.startup.level, state.startup.employees),
      });
    }
    return rows
      .sort((a, b) => (b.valuation > a.valuation ? 1 : b.valuation < a.valuation ? -1 : 0))
      .slice(0, limit);
  }

  async getAssetSummary(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<AssetSummary> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const pf = await this.expansionService.getFullPortfolio(groupJid, userJid, now);
    const startupValuation =
      pf.startupValuation ??
      (state.startup ? getStartupValuation(state.startup.level, state.startup.employees) : 0n);
    const inventoryValue = pf.inventoryValue ?? 0n;
    const loanDebt = pf.loanDebt ?? getLoanTotalDue(state, nowMs);
    const pendingWealthTax = pf.pendingWealthTax ?? getPendingWealthTax(state);
    const grossAssets =
      pf.grossAssets ??
      pf.moneyBalance +
        pf.bankBalance +
        pf.depositoValue +
        pf.totalStocksValue +
        pf.totalCryptoValue +
        pf.totalPropertyValue +
        startupValuation +
        inventoryValue;
    const netWorth = pf.netWorth;
    const wealthPosition = await this.profileRepo.getPositionByWealth(groupJid, userJid);
    const featured = getFeaturedPet(state);

    return {
      userJid,
      customTitle: state.customTitle,
      rank: resolveRank(profile.experience),
      level: resolveEffectiveLevel(profile),
      prestige: state.prestige,
      moneyBalance: pf.moneyBalance,
      bankBalance: pf.bankBalance,
      depositoValue: pf.depositoValue,
      stocksValue: pf.totalStocksValue,
      cryptoValue: pf.totalCryptoValue,
      propertyValue: pf.totalPropertyValue,
      startupName: state.startup?.name ?? null,
      startupValuation,
      inventoryValue,
      loanDebt,
      pendingWealthTax,
      grossAssets,
      netWorth,
      wealthPosition,
      profileTheme: state.profileTheme,
      featuredPet: featured
        ? {
            id: featured.id,
            label: getPetDisplayName(featured.id, featured.stage),
            level: featured.level,
            power: featured.power,
          }
        : null,
    };
  }
}
