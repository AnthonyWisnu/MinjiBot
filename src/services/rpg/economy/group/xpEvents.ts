import { AppUserError } from "../../../../errors/appUserError";
import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { formatRemainingDuration } from "../../../../utils/currency";
import { normalizeUserJid } from "../../../../utils/jid";
import {
  extractGroupEventStateObject,
  readGroupEventSection,
} from "../../../group/groupEventState.store";
import {
  getActiveGroupXpEvent,
  getLastXpEventActivation,
  getWeekendXpEvent,
  parsePersistedXpEvent,
  setCachedGroupXpEvent,
  type ActiveGroupXpEvent,
} from "../../../group/groupXpEvent.cache";
import {
  XP_EVENT_MIN_DURATION_MS, XP_EVENT_DEFAULT_DURATION_MS, XP_EVENT_MAX_DURATION_MS,
} from "./groupEconomy.constants";
import { GroupProfileThemes } from "./groupProfileThemes";

export const XP_EVENT_TREASURY_COST = 5_000_000n;
const MANUAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export abstract class XpEvents extends GroupProfileThemes {
  async getXpEventStatus(groupJid: string, now = new Date()): Promise<ActiveGroupXpEvent | null> {
    const raw = await readGroupEventSection(this.db.tenantGroup, groupJid, "xpEvent");
    setCachedGroupXpEvent(groupJid, parsePersistedXpEvent(groupJid, raw));
    return getActiveGroupXpEvent(groupJid, now.getTime());
  }

  async startXpEvent(
    groupJid: string,
    actorJid: string,
    durationMs = XP_EVENT_DEFAULT_DURATION_MS,
    multiplier = 2,
    now = new Date(),
  ): Promise<ActiveGroupXpEvent> {
    if (!Number.isSafeInteger(durationMs) || durationMs < XP_EVENT_MIN_DURATION_MS || durationMs > XP_EVENT_MAX_DURATION_MS) {
      throw new AppUserError("Durasi Event XP harus antara 10 menit sampai 6 jam.");
    }
    if (multiplier !== 2) {
      throw new AppUserError("Pengali Event XP manual adalah 2x.");
    }
    const nowMs = now.getTime();
    if (getWeekendXpEvent(groupJid, nowMs)) {
      throw new AppUserError("Festival XP aktif otomatis pada Sabtu dan Minggu WIB. Event manual tersedia pada hari kerja.");
    }

    const event: ActiveGroupXpEvent = {
      groupJid, multiplier, startedByJid: normalizeUserJid(actorJid),
      startedAt: nowMs, endsAt: nowMs + durationMs, label: `Happy Hour ${String(multiplier)}x XP`,
    };
    await this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      const store = tx.tenantGroup;
      const tenant = await store?.findUnique({ where: { groupJid } });
      if (!store?.update || !tenant) throw new AppUserError("Kas grup belum tersedia.");
      const data = extractGroupEventStateObject(tenant.groupEventState);
      const last = getLastXpEventActivation(data.xpEvent);
      const remaining = last > 0 ? last + MANUAL_COOLDOWN_MS - nowMs : 0;
      if (remaining > 0) {
        throw new AppUserError(`Event XP manual dapat diaktifkan lagi dalam ${formatRemainingDuration(remaining)}.`);
      }
      if (tenant.treasuryBalance < XP_EVENT_TREASURY_COST) {
        throw new AppUserError("Kas grup perlu Rp 5.000.000 untuk memulai Event XP.");
      }
      await store.update({
        where: { groupJid },
        data: {
          treasuryBalance: { decrement: XP_EVENT_TREASURY_COST },
          groupEventState: { ...data, xpEvent: { active: event, lastManualTriggerAt: nowMs } },
        },
      });
    });
    setCachedGroupXpEvent(groupJid, event);
    return event;
  }

  async stopXpEvent(groupJid: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      const store = tx.tenantGroup;
      const tenant = await store?.findUnique({ where: { groupJid } });
      if (!store?.update || !tenant) return;
      const data = extractGroupEventStateObject(tenant.groupEventState);
      if (data.xpEvent) {
        data.xpEvent = { active: null, lastManualTriggerAt: getLastXpEventActivation(data.xpEvent) };
        await store.update({ where: { groupJid }, data: { groupEventState: data } });
      }
    });
    setCachedGroupXpEvent(groupJid, null);
  }
}
