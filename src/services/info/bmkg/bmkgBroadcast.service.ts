import { Prisma } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import {
  bmkgBroadcastRepository,
  type BmkgBroadcastRepository,
} from "../../../repositories/bmkgBroadcast.repository";
import { TenantGroupSettingRepository } from "../../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../../types/command";
import { safeFetchExternal } from "../../../utils/urlValidator";
import { tenantFeatureService } from "../../tenant/tenantFeature.service";
import { tenantRuntimeCacheService } from "../../tenant/tenantRuntimeCache.service";
import { fetchBmkgGempaFresh } from "../public/weatherAndGeo.helper";
import {
  BMKG_BROADCAST_DELAY_MS,
  BMKG_MAX_SEEN_WEATHER_GUIDS,
  BMKG_WEATHER_MAX_AGE_MS,
  DEFAULT_BMKG_JAVA_PROVINCES,
  matchesAnyBmkgProvince,
  parseProvinceCommandInput,
  resolveEffectiveBmkgProvinces,
} from "./bmkg.constants";
import {
  fetchBmkgWeatherNowcast,
  formatBmkgGempaBroadcast,
  formatBmkgWeatherBroadcast,
  parseBmkgOidTimestampAndSuffix,
  type BmkgWeatherAlert,
} from "./bmkgFeed.helper";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function parseSeenGuids(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export interface BmkgPollResult {
  gempaSent: number;
  weatherSent: number;
  bootstrapped: boolean;
}

export interface BmkgGroupConfigSummary {
  tenantName: string;
  tenantCode: string;
  enabled: boolean;
  provinces: string[];
  isDefaultJava: boolean;
}

export class BmkgBroadcastService {
  constructor(
    private readonly repo: Pick<
      BmkgBroadcastRepository,
      "getState" | "saveState" | "listEligibleActiveGroups"
    > = bmkgBroadcastRepository,
    private readonly groupSettingRepo = new TenantGroupSettingRepository(),
    private readonly fetchFn: typeof safeFetchExternal = safeFetchExternal,
  ) {}

  async pollAndBroadcast(socket: WASocket, now = new Date()): Promise<BmkgPollResult> {
    const state = await this.repo.getState();

    const [gempaOutcome, weatherOutcome] = await Promise.allSettled([
      fetchBmkgGempaFresh(this.fetchFn),
      fetchBmkgWeatherNowcast(this.fetchFn),
    ]);

    const gempa = gempaOutcome.status === "fulfilled" ? gempaOutcome.value : null;
    const weatherAlerts = weatherOutcome.status === "fulfilled" ? weatherOutcome.value : null;

    if (gempaOutcome.status === "rejected") {
      logger.warn({ err: gempaOutcome.reason }, "Polling gempa BMKG gagal");
    }
    if (weatherOutcome.status === "rejected") {
      logger.warn({ err: weatherOutcome.reason }, "Polling nowcast cuaca BMKG gagal");
    }

    if (!gempa && !weatherAlerts) {
      return { gempaSent: 0, weatherSent: 0, bootstrapped: false };
    }

    const gempaKey = gempa
      ? (gempa.dateTime ?? `${gempa.tanggal}|${gempa.jam}|${gempa.koordinat}`)
      : null;

    if (!state) {
      const initialGuids = [
        ...new Set((weatherAlerts ?? []).flatMap((alert) => [alert.guid, alert.contentHash])),
      ].slice(0, BMKG_MAX_SEEN_WEATHER_GUIDS);
      await this.repo.saveState({
        lastGempaKey: gempaKey,
        seenWeatherGuids: initialGuids,
      });
      logger.info(
        { lastGempaKey: gempaKey, seededWeatherCount: initialGuids.length },
        "Baseline Auto-BMKG berhasil diinisialisasi tanpa spam berita lama",
      );
      return { gempaSent: 0, weatherSent: 0, bootstrapped: true };
    }

    const hasNewGempa = Boolean(gempa && gempaKey && gempaKey !== state.lastGempaKey);
    const existingGuids = parseSeenGuids(state.seenWeatherGuids);
    const seenSet = new Set(existingGuids);
    const legacyOids: { timestampMs: number; provSeq: string }[] = [];
    for (const storedKey of existingGuids) {
      const parsedOid = parseBmkgOidTimestampAndSuffix(storedKey);
      if (parsedOid) {
        legacyOids.push(parsedOid);
      }
    }

    const freshWeatherAlerts: BmkgWeatherAlert[] = [];
    const migratedOrNewKeys: string[] = [];

    if (weatherAlerts) {
      for (const alert of weatherAlerts) {
        const alertOid = alert.rawGuid ? parseBmkgOidTimestampAndSuffix(alert.rawGuid) : null;
        const matchedLegacyOid =
          alertOid !== null &&
          legacyOids.some(
            (legacy) =>
              legacy.provSeq === alertOid.provSeq &&
              Math.abs(alertOid.timestampMs - legacy.timestampMs) <= BMKG_WEATHER_MAX_AGE_MS,
          );
        const alreadySeen =
          seenSet.has(alert.guid) ||
          seenSet.has(alert.contentHash) ||
          (alert.rawGuid.length > 0 && seenSet.has(alert.rawGuid)) ||
          matchedLegacyOid;

        if (!seenSet.has(alert.guid)) {
          migratedOrNewKeys.push(alert.guid);
          seenSet.add(alert.guid);
        }
        if (!seenSet.has(alert.contentHash)) {
          migratedOrNewKeys.push(alert.contentHash);
          seenSet.add(alert.contentHash);
        }

        if (!alreadySeen) {
          const isRecent =
            alert.pubDateMs === null || now.getTime() - alert.pubDateMs <= BMKG_WEATHER_MAX_AGE_MS;
          if (isRecent) {
            freshWeatherAlerts.push(alert);
          }
        }
      }
    }

    if (!hasNewGempa && migratedOrNewKeys.length === 0) {
      return { gempaSent: 0, weatherSent: 0, bootstrapped: false };
    }

    const nextGempaKey = hasNewGempa ? gempaKey : state.lastGempaKey;
    const nextSeenGuids = [...new Set([...migratedOrNewKeys, ...existingGuids])].slice(
      0,
      BMKG_MAX_SEEN_WEATHER_GUIDS,
    );

    // Simpan state lebih dulu agar restart di tengah siaran tidak menyebabkan duplikasi
    await this.repo.saveState({
      lastGempaKey: nextGempaKey,
      seenWeatherGuids: nextSeenGuids,
    });

    if (!hasNewGempa && freshWeatherAlerts.length === 0) {
      return { gempaSent: 0, weatherSent: 0, bootstrapped: false };
    }

    const eligibleGroups = await this.repo.listEligibleActiveGroups(now);
    if (eligibleGroups.length === 0) {
      return { gempaSent: 0, weatherSent: 0, bootstrapped: false };
    }

    let gempaSent = 0;
    if (hasNewGempa && gempa) {
      const caption = formatBmkgGempaBroadcast(gempa);
      for (const group of eligibleGroups) {
        try {
          if (gempa.shakemapBuffer) {
            await socket.sendMessage(group.groupJid, {
              image: gempa.shakemapBuffer,
              mimetype: "image/jpeg",
              caption,
            });
          } else {
            await socket.sendMessage(group.groupJid, { text: caption });
          }
          gempaSent += 1;
        } catch (err: unknown) {
          logger.warn({ err, groupJid: group.groupJid }, "Gagal mengirim info gempa BMKG ke grup");
        }
        await sleep(BMKG_BROADCAST_DELAY_MS);
      }
    }

    let weatherSent = 0;
    for (const alert of freshWeatherAlerts) {
      const text = formatBmkgWeatherBroadcast(alert);
      const matchTarget = `${alert.province} ${alert.title}`;
      for (const group of eligibleGroups) {
        const provinces = resolveEffectiveBmkgProvinces(group.groupSetting?.bmkgWeatherProvinces);
        if (!matchesAnyBmkgProvince(matchTarget, provinces)) {
          continue;
        }
        try {
          await socket.sendMessage(group.groupJid, { text });
          weatherSent += 1;
        } catch (err: unknown) {
          logger.warn(
            { err, groupJid: group.groupJid, guid: alert.guid },
            "Gagal mengirim peringatan cuaca BMKG ke grup",
          );
        }
        await sleep(BMKG_BROADCAST_DELAY_MS);
      }
    }

    logger.info(
      {
        gempaSent,
        weatherSent,
        eligibleGroupCount: eligibleGroups.length,
        freshWeatherCount: freshWeatherAlerts.length,
      },
      "Broadcast Auto-BMKG selesai",
    );

    return { gempaSent, weatherSent, bootstrapped: false };
  }

  async getGroupBmkgConfig(context: CommandContext): Promise<BmkgGroupConfigSummary> {
    const tenantGroup = await tenantFeatureService.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
    const feature = await tenantFeatureService.getFeatureSetting(tenantGroup.groupJid);
    const groupSetting = await this.groupSettingRepo.ensureForGroup(tenantGroup.groupJid);
    const rawProvinces = groupSetting.bmkgWeatherProvinces;
    const isDefaultJava = rawProvinces === null;

    return {
      tenantName: tenantGroup.name ?? "Tanpa Nama",
      tenantCode: tenantGroup.tenantCode,
      enabled: feature.bmkgEnabled,
      provinces: resolveEffectiveBmkgProvinces(rawProvinces),
      isDefaultJava,
    };
  }

  async setGroupBmkgEnabled(
    context: CommandContext,
    enabled: boolean,
  ): Promise<BmkgGroupConfigSummary> {
    const tenantGroup = await tenantFeatureService.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
    await tenantFeatureService.updateFeature({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup,
      feature: "bmkg",
      enabled,
    });
    return this.getGroupBmkgConfig({ ...context, tenantGroup });
  }

  async setGroupBmkgProvinces(
    context: CommandContext,
    rawInput: string,
  ): Promise<{ config: BmkgGroupConfigSummary; label: string }> {
    const tenantGroup = await tenantFeatureService.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });

    const parsed = parseProvinceCommandInput(rawInput);
    if (!parsed.ok) {
      throw new Error(parsed.message);
    }

    await this.groupSettingRepo.ensureForGroup(tenantGroup.groupJid);
    await this.groupSettingRepo.update(tenantGroup.groupJid, {
      bmkgWeatherProvinces: parsed.value ?? Prisma.DbNull,
    });

    tenantRuntimeCacheService.invalidate(tenantGroup.groupJid);
    tenantFeatureService.invalidateCache(tenantGroup.groupJid);

    const config = await this.getGroupBmkgConfig({ ...context, tenantGroup });
    return {
      config,
      label: parsed.value === null ? DEFAULT_BMKG_JAVA_PROVINCES.join(", ") : parsed.label,
    };
  }
}

export const bmkgBroadcastService = new BmkgBroadcastService();
