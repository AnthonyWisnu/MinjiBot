import type { WASocket } from "@whiskeysockets/baileys";

import type { BmkgEligibleGroup } from "../../../repositories/bmkgBroadcast.repository";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import type { GempaInfo } from "../public/publicInfo.types";
import {
  BMKG_BROADCAST_DELAY_MS,
  matchesAnyBmkgProvince,
  resolveEffectiveBmkgProvinces,
} from "./bmkg.constants";
import { fetchBmkgCapDetail, sendBmkgGroupPayload } from "./bmkgCap.helper";
import { fetchInatewsDataGempa } from "./bmkgExtras.helper";
import {
  formatBmkgGempaBroadcast,
  formatBmkgWeatherBroadcast,
  type BmkgWeatherAlert,
} from "./bmkgFeed.helper";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function dispatchCoreBmkgBroadcasts(params: {
  socket: WASocket;
  fetchFn: typeof safeFetchExternal;
  eligibleGroups: readonly BmkgEligibleGroup[];
  hasNewGempa: boolean;
  gempa: GempaInfo | null;
  freshWeatherAlerts: readonly BmkgWeatherAlert[];
  now: Date;
}): Promise<{ gempaSent: number; weatherSent: number }> {
  let gempaSent = 0;
  if (params.hasNewGempa && params.gempa) {
    const detail = await fetchInatewsDataGempa(params.fetchFn);
    const enrichedGempa = detail?.instruction
      ? { ...params.gempa, instruction: detail.instruction }
      : params.gempa;
    const caption = formatBmkgGempaBroadcast(enrichedGempa);
    for (const group of params.eligibleGroups) {
      if (
        await sendBmkgGroupPayload(
          params.socket,
          group.groupJid,
          caption,
          params.gempa.shakemapBuffer,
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
  for (const alert of params.freshWeatherAlerts) {
    const matchTarget = alert.province || alert.title;
    const targetGroups = params.eligibleGroups.filter((group) =>
      matchesAnyBmkgProvince(
        matchTarget,
        resolveEffectiveBmkgProvinces(group.groupSetting?.bmkgWeatherProvinces),
      ),
    );
    if (targetGroups.length === 0) continue;

    const capDetail = alert.link
      ? await fetchBmkgCapDetail(params.fetchFn, alert.link, params.now)
      : null;
    if (capDetail?.isExpired) continue;

    const caption = formatBmkgWeatherBroadcast(alert, capDetail);
    for (const group of targetGroups) {
      if (
        await sendBmkgGroupPayload(
          params.socket,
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

  return { gempaSent, weatherSent };
}
