import type { BinaryNode, ConnectionState, WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { bmkgScheduler } from "../../services/info/bmkg/bmkgScheduler";
import { reminderScheduler } from "../../services/reminder/reminderScheduler";
import { levelUpNotifierService } from "../../services/member/levelUpNotifier.service";
import { seasonScheduler } from "../../services/member/season/seasonScheduler";
import { groupMetadataCacheManager } from "../connection";
import { handleMessagesUpsert } from "../messageHandler";
import { cacheMessageForRetry } from "../messageRetryStore";
import { handleGroupParticipantsUpdate } from "./groupParticipants.subscriber";
import { handleMessagesUpdate } from "./messageRevoke.subscriber";

export * from "./groupParticipants.subscriber";
export * from "./messageRevoke.subscriber";

export interface EventSubscriberOptions {
  saveCreds: () => Promise<void>;
  onConnectionUpdate: (update: Partial<ConnectionState>) => void;
}

// Coalescing mutex queue untuk serialisasi pemanggilan saveCreds
let isWritingCreds = false;
let hasPendingCredsWrite = false;
let pendingCredsResolves: (() => void)[] = [];
let pendingCredsRejects: ((err: unknown) => void)[] = [];

export async function queueSaveCreds(saveCredsFn: () => Promise<void>): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    pendingCredsResolves.push(resolve);
    pendingCredsRejects.push(reject);

    if (isWritingCreds) {
      hasPendingCredsWrite = true;
      return;
    }

    void processCredsQueue(saveCredsFn);
  });
}

async function processCredsQueue(saveCredsFn: () => Promise<void>): Promise<void> {
  isWritingCreds = true;
  while (pendingCredsResolves.length > 0 || hasPendingCredsWrite) {
    hasPendingCredsWrite = false;
    const currentResolves = pendingCredsResolves;
    const currentRejects = pendingCredsRejects;
    pendingCredsResolves = [];
    pendingCredsRejects = [];

    try {
      await saveCredsFn();
      for (const resolve of currentResolves) resolve();
    } catch (err: unknown) {
      for (const reject of currentRejects) reject(err);
    }
  }
  isWritingCreds = false;
}

/**
 * Tunggu hingga seluruh antrean saveCreds selesai ditulis ke disk.
 * Dipanggil saat graceful shutdown.
 */
export async function flushCredsQueue(): Promise<void> {
  while (isWritingCreds || hasPendingCredsWrite || pendingCredsResolves.length > 0) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export function registerEventSubscribers(socket: WASocket, options: EventSubscriberOptions): void {
  socket.ev.on("creds.update", () => {
    queueSaveCreds(options.saveCreds).catch((error: unknown) => {
      logger.error({ err: error }, "Gagal menyimpan auth state WhatsApp");
    });
  });

  socket.ev.on("connection.update", (update) => {
    if (update.connection === "open") {
      seasonScheduler.onSocketOpen(socket);
      bmkgScheduler.onSocketOpen(socket);
    }
    options.onConnectionUpdate(update);
  });

  socket.ev.on("messages.upsert", (event) => {
    logger.debug(
      {
        messageCount: event.messages.length,
        type: event.type,
      },
      "Pesan WhatsApp diterima",
    );

    // Simpan pesan masuk & keluar ke retry store untuk Baileys decryption retry
    for (const msg of event.messages) {
      if (msg.key.id && msg.message) {
        cacheMessageForRetry(msg.key.id, msg.message);
      }
    }

    handleMessagesUpsert(socket, event).catch((error: unknown) => {
      logger.error({ err: error }, "Batch pesan WhatsApp gagal diproses");
    });
  });

  socket.ev.on("groups.update", (updates) => {
    for (const update of updates) {
      if (update.id) {
        groupMetadataCacheManager.invalidate(update.id);
        identityResolverService.invalidateGroup(update.id);
      }
    }
  });

  socket.ev.on("group-participants.update", (event) => {
    if (event.id) {
      groupMetadataCacheManager.invalidate(event.id);
      identityResolverService.invalidateGroup(event.id);
    }
    handleGroupParticipantsUpdate(socket, event).catch((error: unknown) => {
      logger.error({ err: error }, "Update peserta grup gagal diproses");
    });
  });

  socket.ev.on("messages.update", (updates) => {
    handleMessagesUpdate(socket, updates).catch((error: unknown) => {
      logger.error({ err: error }, "Update pesan WhatsApp gagal diproses");
    });
  });

  registerStatusAckSubscriber(socket);

  reminderScheduler.start(socket);
  seasonScheduler.start(socket);
  bmkgScheduler.start(socket);
  levelUpNotifierService.setSocket(socket);
}

/**
 * Registers an ACK handler for incoming WhatsApp `CB:status` stanzas
 * (group status updates and status reactions) which Baileys does not ACK natively.
 */
export function registerStatusAckSubscriber(socket: WASocket): void {
  const ws = socket.ws as
    | { on?: (event: string, listener: (node: BinaryNode) => void) => void }
    | undefined;
  const sendAck = socket.sendMessageAck as
    | ((node: BinaryNode, errorCode?: number) => Promise<void>)
    | undefined;

  if (typeof ws?.on !== "function" || typeof sendAck !== "function") {
    return;
  }

  ws.on("CB:status", (node: BinaryNode) => {
    const attrs = node.attrs as Record<string, string | undefined> | undefined;
    if (!attrs?.id || !attrs.from) {
      return;
    }

    sendAck.call(socket, node).catch((error: unknown) => {
      logger.warn(
        { err: error, statusId: attrs.id, from: attrs.from, type: attrs.type },
        "ACK stanza status WhatsApp gagal dikirim",
      );
    });
  });
}
