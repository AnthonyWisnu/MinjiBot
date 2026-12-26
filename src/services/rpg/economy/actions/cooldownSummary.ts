import { TIMESTAMP_COOLDOWN_DEFS, COOLDOWN_ORDER } from "./cooldownSummary.catalog";
import { applyCooldownVisibility } from "./cooldownVisibility.helper";
import { resolveEffectiveLevel } from "../../../member/level.service";
import { menfessService } from "../../../fun/menfess.service";
import { openRouterService } from "../../../ai/openRouter.service";
import { msUntilNextWibMidnight, toWibDateKey } from "../../../../utils/wibDate";
import {
  AI_COOLDOWN_MS,
  MENFESS_COOLDOWN_MS,
  MONTHLY_COOLDOWN_MS,
  NPC_DATE_COOLDOWN_MS,
  PET_EXPEDITION_DURATION_MS,
  PROPERTY_MIN_HARVEST_MS,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STOCK_DIVIDEND_COOLDOWN_MS,
  WEEKLY_COOLDOWN_MS,
} from "../../cooldownCatalog";
import { getPetDisplayName, PET_EXPEDITION_ZONE_MAP } from "../../rpgCatalog";
import { STOCK_DIVIDEND_MAX_DAYS, STOCK_DIVIDEND_RATE_BPS, STOCK_MAP } from "../../catalogs/stock.catalog";
import { accrueStockBatchDividends } from "../../market/stockFifo.helper";
import {
  getPrimaryNpcPartner,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  parseRpgState,
} from "../../rpgState";
import type { CooldownEntry, CooldownSummary } from "./rpgEconomy.types";
import { RpgCasino } from "./rpgCasino";

export abstract class CooldownSummaryService extends RpgCasino {
  async getCooldownSummary(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
    externalRemainingMs?: Partial<Record<"menfess" | "ai", number>>,
  ): Promise<CooldownSummary> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const todayWibKey = toWibDateKey(now);
    const todayWibInt = Number.parseInt(todayWibKey.replace(/-/g, ""), 10);
    const msUntilWibReset = msUntilNextWibMidnight(now);

    const entriesByKey = new Map<string, CooldownEntry>();
    for (const [key, label, category, durationMs] of TIMESTAMP_COOLDOWN_DEFS) {
      const rem = getRemainingCooldownMs(state, key, durationMs, nowMs);
      entriesByKey.set(key, {
        key,
        label,
        category,
        durationMs,
        remainingMs: rem,
      });
    }

    entriesByKey.set("bansos", {
      key: "bansos",
      label: ".bansos",
      category: "kerja",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: (state.cooldowns.bansos_day ?? 0) === todayWibInt ? msUntilWibReset : 0,
    });

    // Startup Dividen
    const lastDividendAt = Math.max(
      state.cooldowns.startup_dividend ?? 0,
      state.startup?.lastDividendAt ?? 0,
    );
    const dividendElapsed =
      lastDividendAt > 0 ? Math.max(0, nowMs - lastDividendAt) : STARTUP_DIVIDEND_COOLDOWN_MS;
    const dividendRem =
      lastDividendAt > 0 && dividendElapsed < STARTUP_DIVIDEND_COOLDOWN_MS
        ? STARTUP_DIVIDEND_COOLDOWN_MS - dividendElapsed
        : 0;
    entriesByKey.set("startup_dividend", {
      key: "startup_dividend",
      label: ".dividen",
      category: "kerja",
      durationMs: STARTUP_DIVIDEND_COOLDOWN_MS,
      remainingMs: dividendRem,
    });

    // Tabungan Dividen Saham (akumulasi per batch hingga 7 hari)
    const fallbackDividendAt = Math.max(
      state.cooldowns.stock_dividend ?? 0,
      state.lastStockDividendAt,
    );
    let stockDivRem = 0;
    const heldStockEntries = Object.entries(state.stocks).filter(([, h]) => h.lots > 0);
    if (heldStockEntries.length > 0) {
      let hasReadyBatch = false;
      let earliestWait = Number.POSITIVE_INFINITY;
      for (const [ticker, holding] of heldStockEntries) {
        const spec = STOCK_MAP.get(ticker);
        if (!spec) continue;
        const accrual = accrueStockBatchDividends({
          holding,
          baseLotPrice: spec.baseLotPrice,
          rateBps: STOCK_DIVIDEND_RATE_BPS,
          nowMs,
          fallbackBoughtAtMs: profile.createdAt.getTime(),
          fallbackDividendAtMs: fallbackDividendAt,
          maxDays: STOCK_DIVIDEND_MAX_DAYS,
        });
        if (accrual.eligibleLots > 0 && accrual.grossDividend > 0n) {
          hasReadyBatch = true;
          break;
        }
        if (accrual.minWaitMs < earliestWait) {
          earliestWait = accrual.minWaitMs;
        }
      }
      if (!hasReadyBatch && Number.isFinite(earliestWait)) {
        stockDivRem = earliestWait;
      }
    }
    entriesByKey.set("stock_dividend", {
      key: "stock_dividend",
      label: ".dividensaham",
      category: "kerja",
      durationMs: STOCK_DIVIDEND_COOLDOWN_MS,
      remainingMs: stockDivRem,
    });

    // Panen Properti
    const totalOwnedProperties = Object.values(state.properties).reduce((acc, qty) => acc + qty, 0);
    const lastHarvestAt =
      totalOwnedProperties > 0
        ? state.lastPropertyHarvestAt
        : Math.max(state.lastPropertyHarvestAt, state.cooldowns.panen ?? 0);
    const harvestElapsed =
      lastHarvestAt > 0 ? Math.max(0, nowMs - lastHarvestAt) : PROPERTY_MIN_HARVEST_MS;
    const harvestRem =
      totalOwnedProperties > 0 && lastHarvestAt > 0 && harvestElapsed < PROPERTY_MIN_HARVEST_MS
        ? PROPERTY_MIN_HARVEST_MS - harvestElapsed
        : 0;
    entriesByKey.set("panen", {
      key: "panen",
      label: ".panen",
      category: "kerja",
      durationMs: PROPERTY_MIN_HARVEST_MS,
      remainingMs: harvestRem,
    });

    // Klaim Harian & Periodik
    const dailyClaimedToday =
      profile.lastDailyClaimAt !== null && toWibDateKey(profile.lastDailyClaimAt) === todayWibKey;
    entriesByKey.set("daily", {
      key: "daily",
      label: ".daily",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: dailyClaimedToday ? msUntilWibReset : 0,
    });

    entriesByKey.set("gaji", {
      key: "gaji",
      label: ".gaji",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: state.lastSalaryDateKey === todayWibKey ? msUntilWibReset : 0,
    });

    entriesByKey.set("spin_day", {
      key: "spin_day",
      label: ".spin",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: (state.cooldowns.spin_day ?? 0) === todayWibInt ? msUntilWibReset : 0,
    });

    const weeklyElapsed =
      profile.lastWeeklyClaimAt !== null
        ? Math.max(0, nowMs - profile.lastWeeklyClaimAt.getTime())
        : WEEKLY_COOLDOWN_MS;
    entriesByKey.set("weekly", {
      key: "weekly",
      label: ".weekly",
      category: "klaim",
      durationMs: WEEKLY_COOLDOWN_MS,
      remainingMs:
        profile.lastWeeklyClaimAt !== null && weeklyElapsed < WEEKLY_COOLDOWN_MS
          ? WEEKLY_COOLDOWN_MS - weeklyElapsed
          : 0,
    });

    const monthlyElapsed =
      profile.lastMonthlyClaimAt !== null
        ? Math.max(0, nowMs - profile.lastMonthlyClaimAt.getTime())
        : MONTHLY_COOLDOWN_MS;
    entriesByKey.set("monthly", {
      key: "monthly",
      label: ".monthly",
      category: "klaim",
      durationMs: MONTHLY_COOLDOWN_MS,
      remainingMs:
        profile.lastMonthlyClaimAt !== null && monthlyElapsed < MONTHLY_COOLDOWN_MS
          ? MONTHLY_COOLDOWN_MS - monthlyElapsed
          : 0,
    });

    // Ekspedisi Pet & Ladang
    const exp = state.petExpedition;
    const expedition = exp
      ? {
          petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
          zoneName: PET_EXPEDITION_ZONE_MAP.get(exp.zoneId)?.name ?? exp.zoneId,
          remainingMs: Math.max(0, exp.endsAt - nowMs),
          ready: nowMs >= exp.endsAt,
        }
      : null;

    entriesByKey.set("pet_expedition", {
      key: "pet_expedition",
      label: ".ekspedisipet",
      category: "petualangan",
      durationMs: PET_EXPEDITION_DURATION_MS,
      remainingMs: expedition && !expedition.ready ? expedition.remainingMs : 0,
    });

    const plots = state.farm.plots;
    let farmSummary: CooldownSummary["farmSummary"] = null;
    if (plots.length > 0) {
      const readyCount = plots.filter((plot) => nowMs >= plot.readyAt).length;
      const nextReadyRemainingMs =
        readyCount > 0 ? 0 : Math.min(...plots.map((plot) => Math.max(0, plot.readyAt - nowMs)));
      farmSummary = {
        plantedCount: plots.length,
        readyCount,
        nextReadyRemainingMs,
      };
    }

    entriesByKey.set("panenladang", {
      key: "panenladang",
      label: ".panenladang",
      category: "petualangan",
      durationMs: 0,
      durationLabel: "Sesuai Bibit",
      remainingMs: farmSummary?.readyCount === 0 ? farmSummary.nextReadyRemainingMs : 0,
    });

    // Kencan NPC (primary partner atau tanggal kencan terakhir)
    const primaryNpc = getPrimaryNpcPartner(state);
    const latestNpcDateAt =
      primaryNpc?.lastDateAt ??
      state.npcRomance.partners.reduce((maxAt, partner) => Math.max(maxAt, partner.lastDateAt), 0);
    const npcDateElapsed =
      latestNpcDateAt > 0 ? Math.max(0, nowMs - latestNpcDateAt) : NPC_DATE_COOLDOWN_MS;
    entriesByKey.set("npc_date", {
      key: "npc_date",
      label: ".kencan",
      category: "arena",
      durationMs: NPC_DATE_COOLDOWN_MS,
      remainingMs:
        latestNpcDateAt > 0 && npcDateElapsed < NPC_DATE_COOLDOWN_MS
          ? NPC_DATE_COOLDOWN_MS - npcDateElapsed
          : 0,
    });

    // Fitur Sosial & AI (in-memory service cooldowns)
    entriesByKey.set("menfess", {
      key: "menfess",
      label: ".menfess",
      category: "arena",
      durationMs: MENFESS_COOLDOWN_MS,
      remainingMs:
        externalRemainingMs?.menfess ?? menfessService.getRemainingCooldownMs(userJid, nowMs),
    });

    entriesByKey.set("ai", {
      key: "ai",
      label: ".ai",
      category: "arena",
      durationMs: AI_COOLDOWN_MS,
      remainingMs:
        externalRemainingMs?.ai ??
        openRouterService.getRemainingCooldownMs(groupJid, userJid, nowMs),
    });

    const rawEntries = COOLDOWN_ORDER.map((key) => entriesByKey.get(key)).filter(
      (entry): entry is CooldownEntry => entry !== undefined,
    );
    const effectiveLevel = resolveEffectiveLevel(profile);
    const entries = applyCooldownVisibility(rawEntries, {
      effectiveLevel,
      accountAgeMs: Math.max(0, nowMs - profile.createdAt.getTime()),
      state,
    });

    return {
      playerLevel: effectiveLevel,
      jailedRemainingMs: getRemainingJailMs(state, nowMs),
      ugdRemainingMs: getRemainingUgdMs(state, nowMs),
      expedition,
      farmSummary,
      entries,
    };
  }
}
