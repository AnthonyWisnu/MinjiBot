import { AppUserError } from "../../../../errors/appUserError";
import { normalizeUserJid } from "../../../../utils/jid";
import {
  readGlobalEventState,
  writeGlobalEventSection,
  type GlobalEventStateDb,
} from "../../../group/globalEventState.store";
import {
  getActiveGroupXpEvent,
  setCachedGroupXpEvent,
  syncGlobalXpEventFromState,
  type ActiveGroupXpEvent,
} from "../../../group/groupXpEvent.cache";
import {
  XP_EVENT_MIN_DURATION_MS,
  XP_EVENT_DEFAULT_DURATION_MS,
  XP_EVENT_MAX_DURATION_MS,
} from "./groupEconomy.constants";
import { GroupProfileThemes } from "./groupProfileThemes";

export const XP_EVENT_TREASURY_COST = 0n;

export abstract class XpEvents extends GroupProfileThemes {
  private getGlobalEventDb(): GlobalEventStateDb {
    return this.db as unknown as GlobalEventStateDb;
  }

  async getXpEventStatus(groupJid: string, now = new Date()): Promise<ActiveGroupXpEvent | null> {
    const rawGlobal = await readGlobalEventState(this.getGlobalEventDb());
    const manual = syncGlobalXpEventFromState(rawGlobal, now.getTime());
    if (!manual && rawGlobal.xpEvent) {
      await writeGlobalEventSection("xpEvent", null, this.getGlobalEventDb(), now).catch(() => undefined);
    }
    return getActiveGroupXpEvent(groupJid, now.getTime());
  }

  async startXpEvent(
    groupJid: string,
    actorJid: string,
    durationMs = XP_EVENT_DEFAULT_DURATION_MS,
    multiplier = 2,
    now = new Date(),
  ): Promise<ActiveGroupXpEvent> {
    if (
      !Number.isSafeInteger(durationMs) ||
      durationMs < XP_EVENT_MIN_DURATION_MS ||
      durationMs > XP_EVENT_MAX_DURATION_MS
    ) {
      throw new AppUserError("Durasi Event XP harus antara 10 menit sampai 6 jam.");
    }
    if (multiplier !== 2 && multiplier !== 1.5) {
      throw new AppUserError("Pengali Event XP global manual adalah 1,5x atau 2x.");
    }

    const nowMs = now.getTime();
    const event: ActiveGroupXpEvent = {
      groupJid,
      multiplier,
      startedByJid: normalizeUserJid(actorJid),
      startedAt: nowMs,
      endsAt: nowMs + durationMs,
      label: `Event Global ${String(multiplier)}x XP`,
    };
    await writeGlobalEventSection(
      "xpEvent",
      {
        multiplier: event.multiplier,
        startedByJid: event.startedByJid,
        startedAt: event.startedAt,
        endsAt: event.endsAt,
        label: event.label,
      },
      this.getGlobalEventDb(),
      now,
    );
    setCachedGroupXpEvent("global", event);
    return event;
  }

  async stopXpEvent(_groupJid?: string, now = new Date()): Promise<void> {
    await writeGlobalEventSection("xpEvent", null, this.getGlobalEventDb(), now);
    setCachedGroupXpEvent("global", null);
  }
}
