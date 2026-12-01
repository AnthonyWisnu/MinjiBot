import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import { getBotCanonicalJids } from "../../../utils/jid";
import { seasonService, type SeasonService } from "./season.service";
import type { SeasonResetResult } from "./season.types";

const POLL_INTERVAL_MS = 15 * 60 * 1000;
const wibDate = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export class SeasonScheduler {
  private socket: WASocket | null = null;
  private socketOpen = false;
  private interval: NodeJS.Timeout | null = null;
  private inFlight: Promise<SeasonResetResult | null> | null = null;

  constructor(
    private readonly service: Pick<
      SeasonService,
      "getSeasonOverview" | "setBotJids" | "runAutoResetIfDue"
    > = seasonService,
  ) {}

  start(socket: WASocket): void {
    const initialBotJids = getBotCanonicalJids(socket);
    if (initialBotJids.size > 0) {
      this.service.setBotJids(initialBotJids);
    }
    if (this.socket === socket && this.interval) return;
    this.socket = socket;
    this.socketOpen = false;
    if (!this.interval) {
      this.interval = setInterval(() => {
        if (this.socketOpen) this.poll();
      }, POLL_INTERVAL_MS);
      this.interval.unref();
    }
    void this.service.getSeasonOverview().catch((error: unknown) => {
      logger.error({ err: error }, "Gagal menyiapkan data Season saat startup");
    });
  }

  onSocketOpen(socket: WASocket): void {
    if (this.socket !== socket) return;
    this.socketOpen = true;
    this.service.setBotJids(getBotCanonicalJids(socket));
    this.poll();
  }

  async stop(): Promise<void> {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.socket = null;
    this.socketOpen = false;
    await this.inFlight?.catch(() => undefined);
  }

  async tick(now = new Date()): Promise<SeasonResetResult | null> {
    if (this.inFlight) return this.inFlight;
    const current = this.resetAndAnnounce(now);
    this.inFlight = current;
    try {
      return await current;
    } finally {
      this.inFlight = null;
    }
  }

  private poll(): void {
    void this.tick().catch((error: unknown) => {
      logger.error({ err: error }, "Scheduler Season gagal memeriksa jadwal reset");
    });
  }

  private async resetAndAnnounce(now: Date): Promise<SeasonResetResult | null> {
    const result = await this.service.runAutoResetIfDue(now);
    if (!result) return null;

    const endsAt = result.season.endsAt;
    const text = [
      `*${result.season.seasonName} telah dimulai!*`,
      endsAt ? `Season berakhir pada ${wibDate.format(endsAt)} WIB.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    for (const groupJid of result.activeGroupJids) {
      if (!this.socket || !this.socketOpen) break;
      try {
        await this.socket.sendMessage(groupJid, { text });
      } catch (error: unknown) {
        logger.warn({ err: error, groupJid }, "Gagal mengirim pengumuman Season baru");
      }
    }
    return result;
  }
}

export const seasonScheduler = new SeasonScheduler();
