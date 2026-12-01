import type { Prisma } from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { lockTenantRow } from "../../repositories/economyLocks.repository";
import { prisma } from "../../repositories/prismaClient";
import { formatRemainingDuration, formatRupiah } from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import {
  FLASH_WEATHER_DURATION_MS,
  FLASH_WEATHER_MANUAL_COOLDOWN_MS,
  FLASH_WEATHER_MANUAL_DURATION_MS,
  FLASH_WEATHER_MAX_INTERVAL_MS,
  FLASH_WEATHER_MIN_INTERVAL_MS,
} from "../rpg/cooldownCatalog";
import { DEFAULT_GROUP_TREASURY } from "../rpg/rpgEconomy.service";
import { writeGroupEventSection, type GroupEventTenantClient } from "./groupEventState.store";
import {
  FLASH_WEATHER_MAP,
  FLASH_WEATHER_MANUAL_COST,
  FLASH_WEATHER_SPECS,
  clearCacheForSeasonReset,
  parsePersistedFlashWeatherState,
  setCachedFlashWeatherSection,
  syncFlashWeatherFromTenantState,
  type ActiveFlashWeather,
  type FlashWeatherType,
  type PersistedFlashWeatherSection,
} from "./groupFlashEvent.cache";

export {
  FLASH_WEATHER_DURATION_MS,
  FLASH_WEATHER_MANUAL_COOLDOWN_MS,
  FLASH_WEATHER_MANUAL_COST,
  FLASH_WEATHER_MANUAL_DURATION_MS,
  FLASH_WEATHER_MAX_INTERVAL_MS,
  FLASH_WEATHER_MIN_INTERVAL_MS,
};

const AUTO_FLASH_TRIGGER_PROBABILITY = 0.25;

interface FlashWeatherTenantRow {
  groupJid: string;
  treasuryBalance?: bigint;
  groupEventState?: Prisma.JsonValue | null;
}

interface FlashWeatherTenantStore extends GroupEventTenantClient {
  findUnique(args: { where: { groupJid: string } }): Promise<FlashWeatherTenantRow | null>;
  updateMany(args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }): Promise<{ count: number }>;
  update(args: {
    where: { groupJid: string };
    data: Record<string, unknown>;
  }): Promise<unknown>;
}

interface FlashWeatherDb {
  tenantGroup: FlashWeatherTenantStore;
  $transaction<T>(fn: (tx: { tenantGroup: FlashWeatherTenantStore }) => Promise<T>): Promise<T>;
}

export interface FlashWeatherStatusResult {
  active: ActiveFlashWeather | null;
  nextAutoEligibleAt: number;
  lastManualTriggerAt: number;
  manualCooldownRemainingMs: number;
  treasuryBalance: bigint;
  manualCost: bigint;
  manualDurationMs: number;
}

export interface FlashWeatherTriggerResult {
  event: ActiveFlashWeather;
  costPaid: bigint;
  treasuryAfter: bigint;
  nextManualAt: number;
}

function serializeSection(section: PersistedFlashWeatherSection): Prisma.InputJsonValue {
  return {
    active: section.active
      ? {
          type: section.active.type,
          startedAt: section.active.startedAt,
          endsAt: section.active.endsAt,
          triggeredBy: section.active.triggeredBy,
          actorJid: section.active.actorJid,
        }
      : null,
    nextAutoEligibleAt: section.nextAutoEligibleAt,
    lastManualTriggerAt: section.lastManualTriggerAt,
  };
}

export class FlashWeatherService {
  clearCacheForSeasonReset(): void {
    clearCacheForSeasonReset();
  }

  constructor(
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: FlashWeatherDb = prisma,
  ) {}

  async getStatus(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<FlashWeatherStatusResult> {
    const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
    const parsed = syncFlashWeatherFromTenantState(groupJid, tenant?.groupEventState, nowMs);

    if (
      tenant?.groupEventState &&
      typeof tenant.groupEventState === "object" &&
      !Array.isArray(tenant.groupEventState)
    ) {
      const rawSection = (tenant.groupEventState as Record<string, unknown>).flashWeather;
      const rawParsed = parsePersistedFlashWeatherState(groupJid, rawSection);
      if (rawParsed.active && rawParsed.active.endsAt <= nowMs) {
        await writeGroupEventSection(this.db.tenantGroup, groupJid, "flashWeather", serializeSection(parsed));
      }
    }

    const nextManualAt =
      parsed.lastManualTriggerAt > 0
        ? parsed.lastManualTriggerAt + FLASH_WEATHER_MANUAL_COOLDOWN_MS
        : 0;
    const manualCooldownRemainingMs = nextManualAt > nowMs ? nextManualAt - nowMs : 0;

    return {
      active: parsed.active,
      nextAutoEligibleAt: parsed.nextAutoEligibleAt,
      lastManualTriggerAt: parsed.lastManualTriggerAt,
      manualCooldownRemainingMs,
      treasuryBalance: tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY,
      manualCost: FLASH_WEATHER_MANUAL_COST,
      manualDurationMs: FLASH_WEATHER_MANUAL_DURATION_MS,
    };
  }

  async triggerManual(
    groupJid: string,
    actorJid: string,
    requestedType?: FlashWeatherType | null,
    nowMs: number = Date.now(),
  ): Promise<FlashWeatherTriggerResult> {
    const normActor = normalizeUserJid(actorJid);
    const chosenSpec =
      (requestedType ? FLASH_WEATHER_MAP.get(requestedType) : undefined) ??
      FLASH_WEATHER_SPECS[this.random.intBetween(0, FLASH_WEATHER_SPECS.length - 1)] ??
      FLASH_WEATHER_SPECS[0];
    if (!chosenSpec) {
      throw new AppUserError("Jenis cuaca event tidak ditemukan.");
    }

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      if (!tenant) {
        throw new AppUserError("Data tenant grup tidak ditemukan.");
      }

      const section = syncFlashWeatherFromTenantState(groupJid, tenant.groupEventState, nowMs);
      if (section.active) {
        const rem = Math.max(0, section.active.endsAt - nowMs);
        throw new AppUserError(
          `Cuaca *${section.active.label}* masih berlangsung (*${formatRemainingDuration(rem)}* lagi)! Tunggu selesai sebelum memicu event baru.`,
        );
      }

      const nextManualAt =
        section.lastManualTriggerAt > 0
          ? section.lastManualTriggerAt + FLASH_WEATHER_MANUAL_COOLDOWN_MS
          : 0;
      if (nextManualAt > nowMs) {
        throw new AppUserError(
          `Pemicu cuaca Kas Negara baru bisa dipakai lagi dalam *${formatRemainingDuration(nextManualAt - nowMs)}* (batas 1x per 24 jam).`,
        );
      }

      const currentTreasury = tenant.treasuryBalance ?? 0n;
      if (currentTreasury < FLASH_WEATHER_MANUAL_COST) {
        throw new AppUserError(
          `Kas Negara grup tidak mencukupi! Dibutuhkan ${formatRupiah(FLASH_WEATHER_MANUAL_COST)}, Kas Negara saat ini: ${formatRupiah(currentTreasury)}.`,
        );
      }

      const debitRes = await tx.tenantGroup.updateMany({
        where: { groupJid, treasuryBalance: { gte: FLASH_WEATHER_MANUAL_COST } },
        data: { treasuryBalance: { decrement: FLASH_WEATHER_MANUAL_COST } },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Kas Negara grup berubah dan tidak mencukupi untuk memicu cuaca.");
      }

      const afterTenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const treasuryAfter = afterTenant?.treasuryBalance ?? currentTreasury - FLASH_WEATHER_MANUAL_COST;

      const event: ActiveFlashWeather = {
        groupJid,
        type: chosenSpec.id,
        label: chosenSpec.label,
        emoji: chosenSpec.emoji,
        effectDesc: chosenSpec.effectDesc,
        triggeredBy: "manual",
        actorJid: normActor,
        startedAt: nowMs,
        endsAt: nowMs + FLASH_WEATHER_MANUAL_DURATION_MS,
      };

      const nextSection: PersistedFlashWeatherSection = {
        active: event,
        nextAutoEligibleAt:
          section.nextAutoEligibleAt > nowMs
            ? section.nextAutoEligibleAt
            : nowMs +
              this.random.intBetween(FLASH_WEATHER_MIN_INTERVAL_MS, FLASH_WEATHER_MAX_INTERVAL_MS),
        lastManualTriggerAt: nowMs,
      };

      await writeGroupEventSection(tx.tenantGroup, groupJid, "flashWeather", serializeSection(nextSection));
      setCachedFlashWeatherSection(groupJid, nextSection);

      return {
        event,
        costPaid: FLASH_WEATHER_MANUAL_COST,
        treasuryAfter,
        nextManualAt: nowMs + FLASH_WEATHER_MANUAL_COOLDOWN_MS,
      };
    });
  }

  async maybeAutoTrigger(
    groupJid: string,
    rawGroupEventState: unknown,
    nowMs: number = Date.now(),
  ): Promise<ActiveFlashWeather | null> {
    const section = syncFlashWeatherFromTenantState(groupJid, rawGroupEventState, nowMs);
    if (section.active) {
      return null;
    }

    // Jika grup belum pernah punya jadwal auto, atur jendela acak 24-48 jam ke depan dulu
    if (section.nextAutoEligibleAt <= 0) {
      const initialNextAt =
        nowMs +
        this.random.intBetween(FLASH_WEATHER_MIN_INTERVAL_MS, FLASH_WEATHER_MAX_INTERVAL_MS);
      const nextSection: PersistedFlashWeatherSection = {
        active: null,
        nextAutoEligibleAt: initialNextAt,
        lastManualTriggerAt: section.lastManualTriggerAt,
      };
      setCachedFlashWeatherSection(groupJid, nextSection);
      await writeGroupEventSection(this.db.tenantGroup, groupJid, "flashWeather", serializeSection(nextSection));
      return null;
    }

    if (nowMs < section.nextAutoEligibleAt) {
      return null;
    }

    if (!this.random.chance(AUTO_FLASH_TRIGGER_PROBABILITY)) {
      return null;
    }

    const chosenSpec =
      FLASH_WEATHER_SPECS[this.random.intBetween(0, FLASH_WEATHER_SPECS.length - 1)] ??
      FLASH_WEATHER_SPECS[0];
    if (!chosenSpec) {
      return null;
    }

    const event: ActiveFlashWeather = {
      groupJid,
      type: chosenSpec.id,
      label: chosenSpec.label,
      emoji: chosenSpec.emoji,
      effectDesc: chosenSpec.effectDesc,
      triggeredBy: "auto",
      actorJid: null,
      startedAt: nowMs,
      endsAt: nowMs + FLASH_WEATHER_DURATION_MS,
    };

    const nextSection: PersistedFlashWeatherSection = {
      active: event,
      nextAutoEligibleAt:
        nowMs +
        this.random.intBetween(FLASH_WEATHER_MIN_INTERVAL_MS, FLASH_WEATHER_MAX_INTERVAL_MS),
      lastManualTriggerAt: section.lastManualTriggerAt,
    };

    await writeGroupEventSection(this.db.tenantGroup, groupJid, "flashWeather", serializeSection(nextSection));
    setCachedFlashWeatherSection(groupJid, nextSection);
    return event;
  }
}

export const flashWeatherService = new FlashWeatherService();
