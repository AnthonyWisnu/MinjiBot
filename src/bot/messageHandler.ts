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
import { syncGlobalEventStateIfStale } from "../services/group/globalEventState.store";
import { identityResolverService } from "../services/identity/identityResolver.service";
import { levelService } from "../services/member/level.service";
import { activityBufferService } from "../services/stats/activityBuffer.service";
import { formatCompactRupiah } from "../utils/currency";
import { isGroupJid, normalizeUserJid } from "../utils/jid";
import { extractSoundStickerMetadata, extractSoundStickerPayloads } from "../utils/mediaTarget";
import { uiHeader } from "../utils/mobileUi";
import { rememberIncomingAudioSticker } from "../services/media/sticker/soundStickerStore";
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

  const soundStickerPayloads = extractSoundStickerPayloads(message.message);
  if (soundStickerPayloads?.audioMessage && remoteJid && message.key.id) {
    rememberIncomingAudioSticker(remoteJid, message.key.id, {
      stickerMessage: soundStickerPayloads.stickerMessage,
      audioMessage: soundStickerPayloads.audioMessage,
    });
  }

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
    const resolvedSender = context.isGroup
      ? await identityResolverService.resolveCanonicalUserJid(
          socket,
          context.chatJid,
          context.senderUserJid,
          context.senderAltJids,
        )
      : normalizeUserJid(context.senderUserJid);
    if (resolvedSender && resolvedSender !== context.senderUserJid) {
      context.senderAltJids = [...new Set([context.senderUserJid, ...context.senderAltJids])];
      context.senderUserJid = resolvedSender;
    }

    const roleAltJids = [...new Set([context.senderJid, ...context.senderAltJids])];
    context.role = await roleGuard.resolveRole({
      chatJid: context.chatJid,
      senderJid: context.senderUserJid,
      senderAltJids: roleAltJids,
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
      if (!message.key.fromMe && message.pushName) {
        activityBufferService.recordDisplayName(
          tenantAccess.tenantGroup.groupJid,
          context.senderUserJid,
          message.pushName,
        );
      }
      syncGlobalEventStateIfStale();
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

    const ux = classifyCommandUx(context.commandName);
    const hasPresence =
      typeof (socket as { sendPresenceUpdate?: unknown }).sendPresenceUpdate === "function";
    if (ux.autoReact && hasSocketSend && context.message.key.id) {
      void socket
        .sendMessage(context.chatJid, { react: { text: "⏳", key: context.message.key } })
        .catch(() => undefined);
    }
    if (ux.presence && hasPresence) {
      void socket.sendPresenceUpdate(ux.presence, context.chatJid).catch(() => undefined);
    }

    try {
      const outcome = await commandRouter.handle(context);
      if (ux.autoReact && hasSocketSend && context.message.key.id) {
        const reactionEmoji = outcome === "ok" ? "✅" : "❌";
        void socket
          .sendMessage(context.chatJid, { react: { text: reactionEmoji, key: context.message.key } })
          .catch(() => undefined);
      }
      if (
        outcome === "ok" &&
        tenantAccess.tenantGroup &&
        !message.key.fromMe &&
        hasSocketSend &&
        context.commandName !== "levelup" &&
        context.commandName !== "naiklevel" &&
        context.commandName !== "lvlup"
      ) {
        const targetUser = context.senderUserJid;
        const targetGroup = context.chatJid;
        void levelService
          .syncLevelIfEligible(targetGroup, targetUser)
          .then(async (lvl) => {
            if (!lvl?.leveledUp) return;
            const userTag = `@${targetUser.split("@")[0] ?? targetUser}`;
            const rewards = [
              `+${formatCompactRupiah(lvl.moneyGained)}`,
              `+${String(lvl.pointsGained)} Poin`,
              ...(lvl.limitGained > 0 ? [`+${String(lvl.limitGained)} Limit`] : []),
            ].join(" · ");
            await socket.sendMessage(targetGroup, {
              text: `${uiHeader("LEVEL UP")}\n${userTag} naik ke *Lv.${String(lvl.newLevel)}*\nHadiah: ${rewards}`,
              mentions: [targetUser],
            });
          })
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
