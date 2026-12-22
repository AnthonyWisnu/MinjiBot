import { Prisma } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import {
  bmkgBroadcastRepository,
  type BmkgBroadcastRepository,
} from "../../../repositories/bmkgBroadcast.repository";
import { TenantGroupSettingRepository } from "../../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../../types/command";
import type { Role } from "../../../types/role";
import { safeFetchExternal } from "../../../utils/urlValidator";
import { identityResolverService } from "../../identity/identityResolver.service";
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
  fetchBmkgCapDetail,
  filterWeatherAlertsByProvinces,
  parseSeenWeatherGuids,
  partitionFreshWeatherAlerts,
  resolveLiveWeatherTarget,
  sendBmkgGroupPayload,
  type BmkgCapDetail,
} from "./bmkgCap.helper";
import {
  buildGempaBootstrapEntry,
  evaluateGempaUpdate,
  mergeSeenBmkgEntries,
} from "./bmkgGempaDedup.helper";
import {
  fetchBmkgWeatherNowcast,
  formatBmkgGempaBroadcast,
  formatBmkgWeatherBroadcast,
  parseBmkgOidTimestampAndSuffix,
  type BmkgWeatherAlert,
} from "./bmkgFeed.helper";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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

export interface BmkgLiveWeatherResult {
  filterLabel: string;
  alerts: BmkgWeatherAlert[];
  topCapDetail: BmkgCapDetail | null;
}

type FeatureServiceLike = Pick<
  typeof tenantFeatureService,
  "resolveManagedTenant" | "getFeatureSetting" | "updateFeature" | "invalidateCache"
>;

export class BmkgBroadcastService {
  constructor(
    private readonly repo: Pick<
      BmkgBroadcastRepository,
      "getState" | "saveState" | "listEligibleActiveGroups"
    > = bmkgBroadcastRepository,
    private readonly groupSettingRepo = new TenantGroupSettingRepository(),
    private readonly fetchFn: typeof safeFetchExternal = safeFetchExternal,
    private readonly isGroupAdminFn: typeof identityResolverService.isGroupAdmin = (
      socket,
      groupJid,
      senderJid,
      altJids,
    ) => identityResolverService.isGroupAdmin(socket, groupJid, senderJid, altJids),
    private readonly featureSvc: FeatureServiceLike = tenantFeatureService,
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

    if (!state) {
      const gempaInit = gempa
        ? buildGempaBootstrapEntry(gempa)
        : { lastGempaKey: null, gempaEntries: [] };
      const initialWeatherKeys = [
        ...new Set((weatherAlerts ?? []).flatMap((alert) => [alert.guid, alert.contentHash])),
      ].slice(0, BMKG_MAX_SEEN_WEATHER_GUIDS);
      await this.repo.saveState({
        lastGempaKey: gempaInit.lastGempaKey,
        seenWeatherGuids: [...gempaInit.gempaEntries, ...initialWeatherKeys],
      });
      logger.info(
        { lastGempaKey: gempaInit.lastGempaKey, seededWeatherCount: initialWeatherKeys.length },
        "Baseline Auto-BMKG berhasil diinisialisasi tanpa spam berita lama",
      );
      return { gempaSent: 0, weatherSent: 0, bootstrapped: true };
    }

    const existingEntries = parseSeenWeatherGuids(state.seenWeatherGuids);
    const gempaEval = evaluateGempaUpdate(gempa, state.lastGempaKey, existingEntries);
    const hasNewGempa = gempaEval.isNew;
    const { freshWeatherAlerts, migratedOrNewKeys } = partitionFreshWeatherAlerts(
      weatherAlerts,
      existingEntries,
      BMKG_WEATHER_MAX_AGE_MS,
      now.getTime(),
      parseBmkgOidTimestampAndSuffix,
    );

    const nextSeenEntries = mergeSeenBmkgEntries(
      gempaEval.nextGempaEntries,
      migratedOrNewKeys,
      existingEntries,
      now.getTime(),
      parseBmkgOidTimestampAndSuffix,
    );
    const stateChanged =
      hasNewGempa ||
      migratedOrNewKeys.length > 0 ||
      gempaEval.nextLastGempaKey !== state.lastGempaKey ||
      nextSeenEntries.length !== existingEntries.length;

    if (!stateChanged) {
      return { gempaSent: 0, weatherSent: 0, bootstrapped: false };
    }

    // Simpan state lebih dulu agar restart di tengah siaran tidak menyebabkan duplikasi
    await this.repo.saveState({
      lastGempaKey: gempaEval.nextLastGempaKey,
      seenWeatherGuids: nextSeenEntries,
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
        if (
          await sendBmkgGroupPayload(
            socket,
            group.groupJid,
            caption,
            gempa.shakemapBuffer,
            {},
            "Gagal mengirim info gempa BMKG ke grup",
          )
        ) {
          gempaSent += 1;
        }
        await sleep(BMKG_BROADCAST_DELAY_MS);
      }
    }

    let weatherSent = 0;
    for (const alert of freshWeatherAlerts) {
      const matchTarget = alert.province || alert.title;
      const targetGroups = eligibleGroups.filter((group) =>
        matchesAnyBmkgProvince(
          matchTarget,
          resolveEffectiveBmkgProvinces(group.groupSetting?.bmkgWeatherProvinces),
        ),
      );
      if (targetGroups.length === 0) continue;

      const capDetail = alert.link ? await fetchBmkgCapDetail(this.fetchFn, alert.link, now) : null;
      if (capDetail?.isExpired) continue;

      const caption = formatBmkgWeatherBroadcast(alert, capDetail);
      for (const group of targetGroups) {
        if (
          await sendBmkgGroupPayload(
            socket,
            group.groupJid,
            caption,
            capDetail?.infographicBuffer,
            { guid: alert.guid },
            "Gagal mengirim peringatan cuaca BMKG ke grup",
          )
        ) {
          weatherSent += 1;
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

  private async resolveBmkgManagerRole(context: CommandContext): Promise<Role> {
    if (
      context.role === "SUPER_OWNER" ||
      context.role === "TENANT_OWNER" ||
      context.role === "TENANT_ADMIN"
    ) {
      return context.role;
    }
    if (context.isGroup && context.tenantGroup) {
      const altJids = [...new Set([context.senderJid, ...context.senderAltJids])];
      const isWaAdmin = await this.isGroupAdminFn(
        context.socket,
        context.chatJid,
        context.senderUserJid,
        altJids,
      );
      if (isWaAdmin) return "TENANT_ADMIN";
    }
    throw new AppUserError(
      "Perintah ini hanya dapat digunakan oleh Admin Grup WA atau Pengelola Tenant.",
    );
  }

  async getGroupBmkgConfig(context: CommandContext): Promise<BmkgGroupConfigSummary> {
    const effectiveRole = await this.resolveBmkgManagerRole(context);
    const tenantGroup = await this.featureSvc.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: effectiveRole,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
    const feature = await this.featureSvc.getFeatureSetting(tenantGroup.groupJid);
    const groupSetting = await this.groupSettingRepo.ensureForGroup(tenantGroup.groupJid);
    const rawProvinces = groupSetting.bmkgWeatherProvinces;

    return {
      tenantName: tenantGroup.name ?? "Tanpa Nama",
      tenantCode: tenantGroup.tenantCode,
      enabled: feature.bmkgEnabled,
      provinces: resolveEffectiveBmkgProvinces(rawProvinces),
      isDefaultJava: rawProvinces === null,
    };
  }

  async setGroupBmkgEnabled(
    context: CommandContext,
    enabled: boolean,
  ): Promise<BmkgGroupConfigSummary> {
    const effectiveRole = await this.resolveBmkgManagerRole(context);
    const tenantGroup = await this.featureSvc.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: effectiveRole,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
    await this.featureSvc.updateFeature({
      actorJid: context.senderUserJid,
      actorRole: effectiveRole,
      tenantGroup,
      feature: "bmkg",
      enabled,
    });
    return this.getGroupBmkgConfig({ ...context, role: effectiveRole, tenantGroup });
  }

  async setGroupBmkgProvinces(
    context: CommandContext,
    rawInput: string,
  ): Promise<{ config: BmkgGroupConfigSummary; label: string }> {
    const effectiveRole = await this.resolveBmkgManagerRole(context);
    const tenantGroup = await this.featureSvc.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: effectiveRole,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });

    const parsed = parseProvinceCommandInput(rawInput);
    if (!parsed.ok) {
      throw new AppUserError(parsed.message);
    }

    await this.groupSettingRepo.ensureForGroup(tenantGroup.groupJid);
    await this.groupSettingRepo.update(tenantGroup.groupJid, {
      bmkgWeatherProvinces: parsed.value ?? Prisma.DbNull,
    });

    tenantRuntimeCacheService.invalidate(tenantGroup.groupJid);
    this.featureSvc.invalidateCache(tenantGroup.groupJid);

    const config = await this.getGroupBmkgConfig({ ...context, role: effectiveRole, tenantGroup });
    return {
      config,
      label: parsed.value === null ? DEFAULT_BMKG_JAVA_PROVINCES.join(", ") : parsed.label,
    };
  }

  async getLiveWeatherWarnings(
    context: CommandContext,
    rawFilter: string,
    now = new Date(),
  ): Promise<BmkgLiveWeatherResult> {
    const allAlerts = await fetchBmkgWeatherNowcast(this.fetchFn);
    let groupProvinces: readonly string[] | null = null;
    let isGroupDefaultJava = false;

    if (!rawFilter.trim() && context.isGroup && context.tenantGroup) {
      const setting = await this.groupSettingRepo.ensureForGroup(context.tenantGroup.groupJid);
      groupProvinces = resolveEffectiveBmkgProvinces(setting.bmkgWeatherProvinces);
      isGroupDefaultJava = setting.bmkgWeatherProvinces === null;
    }

    const { targetProvinces, filterLabel } = resolveLiveWeatherTarget({
      rawFilter,
      groupProvinces,
      isGroupDefaultJava,
    });
    const matched = filterWeatherAlertsByProvinces(allAlerts, targetProvinces);
    const first = matched[0];
    const topCapDetail = first?.link
      ? await fetchBmkgCapDetail(this.fetchFn, first.link, now)
      : null;

    return {
      filterLabel,
      alerts: matched,
      topCapDetail: topCapDetail?.isExpired ? null : topCapDetail,
    };
  }
}

export const bmkgBroadcastService = new BmkgBroadcastService();
