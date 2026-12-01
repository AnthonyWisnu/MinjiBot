import { AppUserError } from "../../errors/appUserError";
import { prisma } from "../../repositories/prismaClient";
import { normalizeUserJid } from "../../utils/jid";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import {
  FLASH_WEATHER_DURATION_MS,
  FLASH_WEATHER_MANUAL_COOLDOWN_MS,
  FLASH_WEATHER_MANUAL_DURATION_MS,
  FLASH_WEATHER_MAX_INTERVAL_MS,
  FLASH_WEATHER_MIN_INTERVAL_MS,
} from "../rpg/cooldownCatalog";
import {
  readGlobalEventState,
  writeGlobalEventSection,
  type GlobalEventStateDb,
} from "./globalEventState.store";
import {
  FLASH_WEATHER_MAP,
  FLASH_WEATHER_MANUAL_COST,
  FLASH_WEATHER_SPECS,
  clearCacheForSeasonReset,
  getActiveFlashWeather,
  getNextGlobalFlashWeatherSlot,
  setCachedGlobalFlashWeather,
  syncGlobalFlashWeatherFromState,
  type ActiveFlashWeather,
  type FlashWeatherType,
  type NextScheduledFlashWeather,
} from "./groupFlashEvent.cache";

export {
  FLASH_WEATHER_DURATION_MS,
  FLASH_WEATHER_MANUAL_COOLDOWN_MS,
  FLASH_WEATHER_MANUAL_COST,
  FLASH_WEATHER_MANUAL_DURATION_MS,
  FLASH_WEATHER_MAX_INTERVAL_MS,
  FLASH_WEATHER_MIN_INTERVAL_MS,
};

export interface FlashWeatherStatusResult {
  active: ActiveFlashWeather | null;
  nextScheduled: NextScheduledFlashWeather;
  manualOverrideActive: boolean;
}

export interface FlashWeatherTriggerResult {
  event: ActiveFlashWeather;
}

export class FlashWeatherService {
  clearCacheForSeasonReset(): void {
    clearCacheForSeasonReset();
  }

  constructor(
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: GlobalEventStateDb = prisma,
  ) {}

  async getStatus(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<FlashWeatherStatusResult> {
    const rawGlobal = await readGlobalEventState(this.db);
    const manual = syncGlobalFlashWeatherFromState(rawGlobal, nowMs);
    if (!manual && rawGlobal.flashWeather) {
      await writeGlobalEventSection("flashWeather", null, this.db, new Date(nowMs)).catch(() => undefined);
    }
    const active = getActiveFlashWeather(groupJid, nowMs);
    return {
      active,
      nextScheduled: getNextGlobalFlashWeatherSlot(nowMs),
      manualOverrideActive: Boolean(manual),
    };
  }

  async triggerGlobalManual(
    actorJid: string,
    requestedType?: FlashWeatherType | null,
    durationMs: number = FLASH_WEATHER_MANUAL_DURATION_MS,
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

    const safeDuration = Math.max(10 * 60_000, Math.min(6 * 3_600_000, Math.floor(durationMs)));
    const event: ActiveFlashWeather = {
      groupJid: "global",
      type: chosenSpec.id,
      label: chosenSpec.label,
      emoji: chosenSpec.emoji,
      effectDesc: chosenSpec.effectDesc,
      triggeredBy: "manual",
      actorJid: normActor,
      startedAt: nowMs,
      endsAt: nowMs + safeDuration,
    };

    await writeGlobalEventSection(
      "flashWeather",
      {
        type: event.type,
        startedAt: event.startedAt,
        endsAt: event.endsAt,
        triggeredBy: "manual",
        actorJid: event.actorJid,
      },
      this.db,
      new Date(nowMs),
    );
    setCachedGlobalFlashWeather(event);
    return { event };
  }

  async stopGlobalManual(nowMs: number = Date.now()): Promise<void> {
    await writeGlobalEventSection("flashWeather", null, this.db, new Date(nowMs));
    setCachedGlobalFlashWeather(null);
  }
}

export const flashWeatherService = new FlashWeatherService();
