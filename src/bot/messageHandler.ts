import type { BaileysEventMap, WASocket } from "@whiskeysockets/baileys";

import { commandRouter } from "../commands";
import { logger } from "../config/logger";
import { featureGuard } from "../guards/featureGuard";
import { rateLimitGuard } from "../guards/rateLimitGuard";
import { roleGuard } from "../guards/roleGuard";
import { tenantGuard } from "../guards/tenantGuard";
import {
  customStickerCommandService,
  extractStickerFileSha256,
} from "../services/group/customStickerCommand.service";
import { classifyCommandUx } from "../services/group/baileysNative.service";
import { openRouterService } from "../services/ai/openRouter.service";
import { flashWeatherService } from "../services/group/flashWeather.service";
import { syncFlashWeatherFromTenantState } from "../services/group/groupFlashEvent.cache";
import { syncGroupXpEventFromTenantState } from "../services/group/groupXpEvent.cache";
import { formatRemainingDuration } from "../utils/currency";
import { isGroupJid } from "../utils/jid";
import { extractSoundStickerMetadata } from "../utils/mediaTarget";
import { formatUserSafeError } from "../utils/userSafeError";
import { parseCommandMessage, parseSyntheticCommandMessage } from "./messageParser";
import { defaultMessagePipeline } from "./pipeline";

type MessagesUpsertEvent = BaileysEventMap["messages.upsert"];

const UPSERT_CONCURRENCY = 5;

export async function handleMessagesUpsert(
  socket: WASocket,
  event: MessagesUpsertEvent,
): Promise<void> {
  if (event.type !== "notify" || !event.messages.length) {
    return;
  }

  // Kelompokkan pesan per sender (chatJid + senderJid) agar urutan pesan dari pengirim yang sama tidak tertukar
  const senderQueues = new Map<string, MessagesUpsertEvent["messages"]>();
  for (const message of event.messages) {
    const chatJid = message.key.remoteJid ?? "";
    const senderJid = message.key.participant ?? (message.key.fromMe ? "me" : chatJid);
    const queueKey = `${chatJid}:${senderJid}`;

    let queue = senderQueues.get(queueKey);
    if (!queue) {
      queue = [];
      senderQueues.set(queueKey, queue);
    }
    queue.push(message);
  }

  const allQueues = Array.from(senderQueues.values());
  let nextQueueIndex = 0;

  const processSenderQueue = async (messages: MessagesUpsertEvent["messages"]): Promise<void> => {
    for (const message of messages) {
      await handleIncomingMessage(socket, message);
    }
  };

  const workerCount = Math.min(UPSERT_CONCURRENCY, allQueues.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextQueueIndex < allQueues.length) {
      const queueIndex = nextQueueIndex++;
      const queue = allQueues[queueIndex];
      if (queue) {
        await processSenderQueue(queue);
      }
    }
  });

  await Promise.all(workers);
}

async function handleIncomingMessage(
  socket: WASocket,
  message: MessagesUpsertEvent["messages"][number],
): Promise<void> {
  const remoteJid = message.key.remoteJid;
  const isGroup = Boolean(remoteJid && isGroupJid(remoteJid));

  const soundStickerMeta = extractSoundStickerMetadata(message.message);
  if (soundStickerMeta) {
    logger.info(
      {
        chatJid: remoteJid,
        messageId: message.key.id,
        ...soundStickerMeta,
      },
      "Menerima pesan Sound Sticker (wire tag 134)",
    );
  }

  // 1. Eksekusi interceptor pipeline terurut (PendingTenant, AntiDelete, AFK, AntiLink, AntiSpam, InteractiveReply)
  const halted = await defaultMessagePipeline.execute({
    socket,
    message,
    remoteJid,
    isGroup,
  });

  // Jika pesan telah di-handle oleh interceptor (misal balasan game/kuis), hentikan alur
  if (halted) {
    return;
  }

  // 2. Parse apakah pesan merupakan command (atau Custom Sticker Command di grup)
  let context = parseCommandMessage(socket, message);
  if (!context && !message.key.fromMe && isGroup && remoteJid) {
    const stickerHash = extractStickerFileSha256(message.message);
    if (stickerHash) {
      try {
        const mappedCommand = await customStickerCommandService.resolveMappedCommand(
          remoteJid,
          stickerHash,
        );
        if (mappedCommand) {
          context = parseSyntheticCommandMessage(socket, message, mappedCommand);
        }
      } catch (error: unknown) {
        logger.warn({ err: error, chatJid: remoteJid }, "Gagal membaca mapping stiker command");
      }
    }
  }
  if (!context) {
    return;
  }

  // Check if command is registered before checking guards or replying
  if (!commandRouter.has(context.commandName)) {
    return;
  }

  // 3. Resolusi Guard dan Eksekusi Command
  try {
    context.role = await roleGuard.resolveRole({
      chatJid: context.chatJid,
      senderJid: context.senderJid,
      senderAltJids: context.senderAltJids,
      isGroup: context.isGroup,
    });

    const tenantAccess = await tenantGuard.checkGroupCommandAccess(context);
    if (!tenantAccess.allowed) {
      if (tenantAccess.message) {
        await context.reply(tenantAccess.message);
      }
      return;
    }

    const rateLimit = rateLimitGuard.check(context);
    if (!rateLimit.allowed) {
      if (rateLimit.warnUser && rateLimit.message) {
        await context.reply(rateLimit.message);
      }
      return;
    }

    if (tenantAccess.tenantGroup) {
      context.tenantGroup = tenantAccess.tenantGroup;
      syncGroupXpEventFromTenantState(
        tenantAccess.tenantGroup.groupJid,
        tenantAccess.tenantGroup.groupEventState,
      );
      syncFlashWeatherFromTenantState(
        tenantAccess.tenantGroup.groupJid,
        tenantAccess.tenantGroup.groupEventState,
      );
      openRouterService.syncDailyUsageFromTenantState(
        tenantAccess.tenantGroup.groupJid,
        tenantAccess.tenantGroup.groupEventState,
      );
    }

    const featureAccess = await featureGuard.checkCommandFeature(context);
    if (!featureAccess.allowed) {
      await context.reply(featureAccess.message);
      return;
    }

    const hasSocketSend = typeof (socket as { sendMessage?: unknown }).sendMessage === "function";
    if (
      tenantAccess.tenantGroup &&
      !message.key.fromMe &&
      context.commandName !== "flashevent" &&
      context.commandName !== "cuacagrup" &&
      context.commandName !== "cuacarpg" &&
      context.commandName !== "eventcuaca"
    ) {
      const targetTenant = tenantAccess.tenantGroup;
      void flashWeatherService
        .maybeAutoTrigger(targetTenant.groupJid, targetTenant.groupEventState)
        .then(async (triggered) => {
          if (triggered && hasSocketSend) {
            const durText = formatRemainingDuration(
              Math.max(60_000, triggered.endsAt - triggered.startedAt),
            );
            await socket.sendMessage(context.chatJid, {
              text: [
                `*── [ CUACA GRUP ACAK: ${triggered.emoji} ${triggered.label.toUpperCase()}! ] ──*`,
                `Efek   : *${triggered.effectDesc}*`,
                `Durasi : *${durText}* (Aktif otomatis untuk seluruh grup!)`,
                "",
                "Ketik *.cuaca* kapan saja untuk mengecek status bonus aktif.",
              ].join("\n"),
            });
          }
        })
        .catch((err: unknown) => {
          logger.warn({ err, chatJid: context.chatJid }, "Gagal memicu auto Flash Weather");
        });
    }

    const ux = classifyCommandUx(context.commandName);
    const hasPresence = typeof (socket as { sendPresenceUpdate?: unknown }).sendPresenceUpdate === "function";
    if (ux.autoReact && hasSocketSend && context.message.key.id) {
      void socket
        .sendMessage(context.chatJid, { react: { text: "⏳", key: context.message.key } })
        .catch(() => undefined);
    }
    if (ux.presence && hasPresence) {
      void socket.sendPresenceUpdate(ux.presence, context.chatJid).catch(() => undefined);
    }

    try {
      await commandRouter.handle(context);
      if (ux.autoReact && hasSocketSend && context.message.key.id) {
        void socket
          .sendMessage(context.chatJid, { react: { text: "✅", key: context.message.key } })
          .catch(() => undefined);
      }
    } catch (handleErr: unknown) {
      if (ux.autoReact && hasSocketSend && context.message.key.id) {
        void socket
          .sendMessage(context.chatJid, { react: { text: "❌", key: context.message.key } })
          .catch(() => undefined);
      }
      throw handleErr;
    } finally {
      if (ux.presence && hasPresence) {
        void socket.sendPresenceUpdate("paused", context.chatJid).catch(() => undefined);
      }
    }
  } catch (error: unknown) {
    logger.error(
      {
        err: error,
        commandName: context.commandName,
        chatJid: context.chatJid,
        senderJid: context.senderJid,
      },
      "Command gagal diproses",
    );

    await context.reply(formatUserSafeError(error, "Command gagal diproses. Silakan coba lagi."));
  }
}
