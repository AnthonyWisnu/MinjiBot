import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import type { BmkgEligibleGroup } from "../../../repositories/bmkgBroadcast.repository";
import { BoundedTtlCache } from "../../../utils/ttlCache";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import {
  BMKG_BROADCAST_DELAY_MS,
  BMKG_NIGHTLY_FORECAST_END_HOUR_WIB,
  BMKG_NIGHTLY_FORECAST_HOUR_WIB,
  matchesAnyBmkgProvince,
  resolveEffectiveBmkgProvinces,
} from "./bmkg.constants";
import { sendBmkgGroupPayload } from "./bmkgCap.helper";
import { getCapitalCityByProvince } from "./bmkgCities.catalog";
import type { BmkgWeatherAlert } from "./bmkgFeed.helper";
import {
  buildPm25StateKey,
  fetchBmkgPm25,
  fetchInatewsTsunamiAlerts,
  formatPm25AlertBroadcast,
  formatTsunamiAlertBroadcast,
  isUnhealthyPm25Category,
  type BmkgPm25Station,
  type InatewsTsunamiAlert,
} from "./bmkgExtras.helper";
import {
  fetchDailyForecastByCity,
  formatIndonesianDateLabel,
  formatNightlyForecastDigest,
  getJakartaDateKey,
  getJakartaHour,
  type DailyWeatherSummary,
  type NightlyDigestBonus,
} from "./bmkgForecast.helper";
import { NIGHTLY_PREFIX, PM25_PREFIX, TSUNAMI_PREFIX } from "./bmkgGempaDedup.helper";
import { bmkgWeatherCardService } from "./bmkgWeatherCard.service";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface ExtraPollStatePlan {
  nextTsunamiEntries: string[];
  freshTsunamiAlerts: InatewsTsunamiAlert[];
  nextPm25Entries: string[];
  escalatedPm25Stations: BmkgPm25Station[];
  nextNightlyEntries: string[];
  shouldSendNightly: boolean;
  tomorrowDateKey: string;
  currentPm25Stations?: BmkgPm25Station[];
  changed: boolean;
}

export function planTsunamiPoll(
  existingEntries: readonly string[],
  alerts: readonly InatewsTsunamiAlert[] | null,
): { nextTsunamiEntries: string[]; freshTsunamiAlerts: InatewsTsunamiAlert[]; changed: boolean } {
  const existing = existingEntries.filter((e) => e.startsWith(TSUNAMI_PREFIX));
  if (!alerts || alerts.length === 0) {
    return { nextTsunamiEntries: existing, freshTsunamiAlerts: [], changed: false };
  }

  // Bootstrap agar peringatan tsunami historis (mis. 15 Agt 2026) tidak ter-spam saat deploy pertama
  if (existing.length === 0) {
    const seeded = [...new Set(alerts.map((a) => a.dedupKey))];
    return { nextTsunamiEntries: seeded, freshTsunamiAlerts: [], changed: seeded.length > 0 };
  }

  const seenSet = new Set(existing);
  const fresh = alerts.filter((a) => !seenSet.has(a.dedupKey));
  if (fresh.length === 0) {
    return { nextTsunamiEntries: existing, freshTsunamiAlerts: [], changed: false };
  }

  return {
    nextTsunamiEntries: [...new Set([...fresh.map((a) => a.dedupKey), ...existing])],
    freshTsunamiAlerts: fresh,
    changed: true,
  };
}

export function planPm25Poll(
  existingEntries: readonly string[],
  stations: readonly BmkgPm25Station[] | null,
): { nextPm25Entries: string[]; escalatedPm25Stations: BmkgPm25Station[]; changed: boolean } {
  const existing = existingEntries.filter((e) => e.startsWith(PM25_PREFIX));
  if (!stations || stations.length === 0) {
    return { nextPm25Entries: existing, escalatedPm25Stations: [], changed: false };
  }

  const currentKeys = stations.map((s) => buildPm25StateKey(s.location, s.category));
  if (existing.length === 0) {
    return { nextPm25Entries: [...new Set(currentKeys)], escalatedPm25Stations: [], changed: true };
  }

  const prevSet = new Set(existing);
  const escalated = stations.filter((s) => {
    if (!isUnhealthyPm25Category(s.category)) return false;
    return !prevSet.has(buildPm25StateKey(s.location, s.category));
  });

  const changed =
    escalated.length > 0 ||
    currentKeys.length !== existing.length ||
    currentKeys.some((k) => !prevSet.has(k));

  return {
    nextPm25Entries: [...new Set(currentKeys)],
    escalatedPm25Stations: escalated,
    changed,
  };
}

export function planNightlyForecast(
  existingEntries: readonly string[],
  now: Date,
): {
  nextNightlyEntries: string[];
  shouldSendNightly: boolean;
  tomorrowDateKey: string;
  currentPm25Stations?: BmkgPm25Station[];
  changed: boolean;
} {
  const existing = existingEntries.filter((e) => e.startsWith(NIGHTLY_PREFIX));
  const hourWib = getJakartaHour(now);
  const todayKey = getJakartaDateKey(now, 0);
  const tomorrowKey = getJakartaDateKey(now, 1);
  const marker = `${NIGHTLY_PREFIX}${todayKey}`;

  const inWindow =
    hourWib >= BMKG_NIGHTLY_FORECAST_HOUR_WIB && hourWib < BMKG_NIGHTLY_FORECAST_END_HOUR_WIB;
  if (!inWindow || existing.includes(marker)) {
    return {
      nextNightlyEntries: existing,
      shouldSendNightly: false,
      tomorrowDateKey: tomorrowKey,
      changed: false,
    };
  }

  return {
    nextNightlyEntries: [...new Set([marker, ...existing])],
    shouldSendNightly: true,
    tomorrowDateKey: tomorrowKey,
    changed: true,
  };
}

export async function pollExtraBmkgFeeds(
  fetchFn: typeof safeFetchExternal,
  existingEntries: readonly string[],
  now: Date,
): Promise<ExtraPollStatePlan> {
  const [tsunamiRes, pm25Res] = await Promise.allSettled([
    fetchInatewsTsunamiAlerts(fetchFn),
    fetchBmkgPm25(fetchFn),
  ]);

  const tsunamiAlerts = tsunamiRes.status === "fulfilled" ? tsunamiRes.value : null;
  const pm25Stations = pm25Res.status === "fulfilled" ? pm25Res.value : null;

  if (tsunamiRes.status === "rejected") {
    logger.warn({ err: tsunamiRes.reason }, "Polling tsunami InaTEWS gagal");
  }
  if (pm25Res.status === "rejected") {
    logger.warn({ err: pm25Res.reason }, "Polling PM2.5 BMKG gagal");
  }

  const tsPlan = planTsunamiPoll(existingEntries, tsunamiAlerts);
  const pmPlan = planPm25Poll(existingEntries, pm25Stations);
  const nightPlan = planNightlyForecast(existingEntries, now);

  return {
    nextTsunamiEntries: tsPlan.nextTsunamiEntries,
    freshTsunamiAlerts: tsPlan.freshTsunamiAlerts,
    nextPm25Entries: pmPlan.nextPm25Entries,
    escalatedPm25Stations: pmPlan.escalatedPm25Stations,
    nextNightlyEntries: nightPlan.nextNightlyEntries,
    shouldSendNightly: nightPlan.shouldSendNightly,
    tomorrowDateKey: nightPlan.tomorrowDateKey,
    ...(pm25Stations ? { currentPm25Stations: pm25Stations } : {}),
    changed: tsPlan.changed || pmPlan.changed || nightPlan.changed,
  };
}

export async function dispatchExtraBmkgBroadcasts(
  socket: WASocket,
  fetchFn: typeof safeFetchExternal,
  eligibleGroups: readonly BmkgEligibleGroup[],
  plan: ExtraPollStatePlan,
  activeWeatherAlerts: readonly BmkgWeatherAlert[] = [],
): Promise<{ tsunamiSent: number; pm25Sent: number; nightlySent: number }> {
  let tsunamiSent = 0;
  for (const alert of plan.freshTsunamiAlerts) {
    const text = formatTsunamiAlertBroadcast(alert);
    for (const group of eligibleGroups) {
      if (
        await sendBmkgGroupPayload(
          socket,
          group.groupJid,
          text,
          null,
          { tsunamiId: alert.identifier },
          "Gagal mengirim peringatan tsunami InaTEWS ke grup",
        )
      ) {
        tsunamiSent += 1;
      }
      await sleep(BMKG_BROADCAST_DELAY_MS);
    }
  }

  let pm25Sent = 0;
  if (plan.escalatedPm25Stations.length > 0) {
    const text = formatPm25AlertBroadcast(plan.escalatedPm25Stations);
    for (const group of eligibleGroups) {
      if (
        await sendBmkgGroupPayload(
          socket,
          group.groupJid,
          text,
          null,
          {},
          "Gagal mengirim peringatan kualitas udara PM2.5 ke grup",
        )
      ) {
        pm25Sent += 1;
      }
      await sleep(BMKG_BROADCAST_DELAY_MS);
    }
  }

  let nightlySent = 0;
  if (plan.shouldSendNightly) {
    nightlySent = await dispatchNightlyTomorrowDigest(
      socket,
      fetchFn,
      eligibleGroups,
      plan.tomorrowDateKey,
      activeWeatherAlerts,
      plan.currentPm25Stations ?? [],
    );
  }

  return { tsunamiSent, pm25Sent, nightlySent };
}

function buildGroupNightlyBonus(
  provinces: readonly string[],
  activeWeatherAlerts: readonly BmkgWeatherAlert[],
  currentPm25Stations: readonly BmkgPm25Station[],
): NightlyDigestBonus {
  const matchedAlerts = activeWeatherAlerts.filter((alert) =>
    matchesAnyBmkgProvince(alert.province || alert.title, provinces),
  );
  const activeNowcastProvinces = [
    ...new Set(matchedAlerts.map((a) => a.province).filter((p) => p.length > 0)),
  ];
  const unhealthyPm25 = currentPm25Stations
    .filter((s) => isUnhealthyPm25Category(s.category))
    .map((s) => ({ location: s.location, pm25: s.pm25, category: s.category }));

  return {
    activeNowcastCount: matchedAlerts.length,
    activeNowcastProvinces,
    unhealthyPm25,
  };
}

async function dispatchNightlyTomorrowDigest(
  socket: WASocket,
  fetchFn: typeof safeFetchExternal,
  eligibleGroups: readonly BmkgEligibleGroup[],
  tomorrowDateKey: string,
  activeWeatherAlerts: readonly BmkgWeatherAlert[],
  currentPm25Stations: readonly BmkgPm25Station[],
): Promise<number> {
  const uniqueProvinces = new Set<string>();
  for (const group of eligibleGroups) {
    for (const prov of resolveEffectiveBmkgProvinces(group.groupSetting?.bmkgWeatherProvinces)) {
      uniqueProvinces.add(prov);
    }
  }
  if (uniqueProvinces.size === 0) return 0;

  const forecastCache = new BoundedTtlCache<DailyWeatherSummary>(50, 30 * 60 * 1000);
  const byProvince = new Map<string, DailyWeatherSummary>();
  const provList = [...uniqueProvinces];

  // Fetch berurutan dengan jeda kecil agar tidak menyentuh rate limit 60 req/menit BMKG
  for (const prov of provList) {
    const capital = getCapitalCityByProvince(prov);
    if (!capital) continue;
    try {
      const summary = await fetchDailyForecastByCity(
        fetchFn,
        forecastCache,
        capital.city,
        tomorrowDateKey,
      );
      byProvince.set(prov, summary);
    } catch (err: unknown) {
      logger.warn({ err, province: prov }, "Gagal memuat prakiraan cuaca besok");
    }
    await sleep(150);
  }

  const targetDateLabel = formatIndonesianDateLabel(tomorrowDateKey);
  let sentCount = 0;
  for (const group of eligibleGroups) {
    const provinces = resolveEffectiveBmkgProvinces(group.groupSetting?.bmkgWeatherProvinces);
    const summaries = provinces
      .map((p) => byProvince.get(p))
      .filter((s): s is DailyWeatherSummary => s !== undefined);
    if (summaries.length === 0) continue;

    const bonus = buildGroupNightlyBonus(provinces, activeWeatherAlerts, currentPm25Stations);
    const text = formatNightlyForecastDigest(targetDateLabel, summaries, bonus);
    let cardBuffer: Buffer | null = null;
    try {
      cardBuffer = await bmkgWeatherCardService.renderNightlyWeatherCard(
        targetDateLabel,
        summaries,
        bonus,
      );
    } catch (err: unknown) {
      logger.warn({ err, groupJid: group.groupJid }, "Render kartu PNG cuaca besok gagal");
    }

    if (
      await sendBmkgGroupPayload(
        socket,
        group.groupJid,
        text,
        cardBuffer,
        { tomorrowDateKey },
        "Gagal mengirim ringkasan cuaca besok ke grup",
        "image/png",
      )
    ) {
      sentCount += 1;
    }
    await sleep(BMKG_BROADCAST_DELAY_MS);
  }
  return sentCount;
}
