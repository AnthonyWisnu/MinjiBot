import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import { BMKG_POLL_INTERVAL_MS } from "./bmkg.constants";
import {
  bmkgBroadcastService,
  type BmkgBroadcastService,
  type BmkgPollResult,
} from "./bmkgBroadcast.service";

export class BmkgScheduler {
  private socket: WASocket | null = null;
  private socketOpen = false;
  private interval: NodeJS.Timeout | null = null;
  private inFlight: Promise<BmkgPollResult> | null = null;

  constructor(
    private readonly service: Pick<BmkgBroadcastService, "pollAndBroadcast"> = bmkgBroadcastService,
  ) {}

  start(socket: WASocket): void {
    if (this.socket === socket && this.interval) return;
    this.socket = socket;
    this.socketOpen = false;
    if (!this.interval) {
      this.interval = setInterval(() => {
        if (this.socketOpen) this.poll();
      }, BMKG_POLL_INTERVAL_MS);
      this.interval.unref();
    }
  }

  onSocketOpen(socket: WASocket): void {
    if (this.socket !== socket) return;
    this.socketOpen = true;
    this.poll();
  }

  async stop(): Promise<void> {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.socket = null;
    this.socketOpen = false;
    await this.inFlight?.catch(() => undefined);
  }

  private poll(): void {
    if (!this.socket || !this.socketOpen || this.inFlight) return;
    const activeSocket = this.socket;
    const current = this.service.pollAndBroadcast(activeSocket);
    this.inFlight = current;
    void current
      .catch((error: unknown) => {
        logger.error({ err: error }, "Scheduler Auto-BMKG gagal memeriksa pembaruan");
      })
      .finally(() => {
        this.inFlight = null;
      });
  }
}

export const bmkgScheduler = new BmkgScheduler();
