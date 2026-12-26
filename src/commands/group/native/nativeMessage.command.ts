import { proto } from "@whiskeysockets/baileys";

import {
  parseEventCommandInput,
  parsePinDurationSeconds,
} from "../../../services/group/baileysNative.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  buildQuotedMessageKey,
  ensureActiveGroup,
  ensureGroupAdminAndBotAdmin,
} from "./nativeContext";

async function handleBuatEvent(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const parsed = parseEventCommandInput(context.argsText);
    await context.socket.sendMessage(
      context.chatJid,
      {
        event: {
          name: parsed.title,
          description: parsed.description,
          startDate: parsed.startDate,
          endDate: parsed.endDate,
          ...(parsed.locationName
            ? { location: { name: parsed.locationName, address: parsed.locationName } }
            : {}),
          extraGuestsAllowed: true,
          isCancelled: false,
        },
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat Kartu Event WhatsApp."));
  }
}

async function handlePinPesan(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;
  const targetKey = buildQuotedMessageKey(context);
  if (!targetKey) {
    await context.reply(
      uiUsage("SEMATKAN PESAN", "Balas pesan dengan .pinpesan [24j|7h|30h]", [
        ".pinpesan 24j",
        ".pinpesan 7h",
      ]),
    );
    return;
  }

  try {
    const duration = parsePinDurationSeconds(context.args[0]);
    await context.socket.sendMessage(context.chatJid, {
      pin: targetKey,
      type: proto.PinInChat.Type.PIN_FOR_ALL,
      time: duration,
    });
    const label = duration === 86400 ? "24 jam" : duration === 604800 ? "7 hari" : "30 hari";
    await context.reply(`Pesan berhasil disematkan (Pin) di grup untuk *${label}*.`);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyematkan pesan di grup."));
  }
}

async function handleUnpinPesan(context: CommandContext): Promise<void> {
  if (!(await ensureGroupAdminAndBotAdmin(context))) return;
  const targetKey = buildQuotedMessageKey(context);
  if (!targetKey) {
    await context.reply(uiUsage("LEPAS PIN PESAN", "Balas pesan yang disematkan dengan .unpinpesan"));
    return;
  }

  try {
    await context.socket.sendMessage(context.chatJid, {
      pin: targetKey,
      type: proto.PinInChat.Type.UNPIN_FOR_ALL,
    });
    await context.reply("Pin pesan berhasil dilepas.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melepas pin pesan."));
  }
}

async function handleReact(context: CommandContext): Promise<void> {
  const rawEmoji = context.args[0]?.trim() ?? "";
  if (!rawEmoji) {
    await context.reply(
      uiUsage("REAKSI PESAN", "Balas pesan dengan .react <emoji>", [
        ".react <emoji>",
        ".react hapus",
      ]),
    );
    return;
  }

  const clear = rawEmoji.toLowerCase() === "hapus" || rawEmoji.toLowerCase() === "off";
  if (!clear && rawEmoji.length > 16) {
    await context.reply("Masukkan 1 emoji reaksi saja.");
    return;
  }

  const targetKey = buildQuotedMessageKey(context) ?? context.message.key;
  try {
    await context.socket.sendMessage(context.chatJid, {
      react: {
        text: clear ? "" : rawEmoji,
        key: targetKey,
      },
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengirim reaksi emoji."));
  }
}

export const nativeMessageCommands: CommandDefinition[] = [
  { name: "buatevent", aliases: ["eventgrup", "acara"], execute: handleBuatEvent },
  { name: "pinpesan", aliases: ["pinmsg"], execute: handlePinPesan },
  { name: "unpinpesan", aliases: ["unpinmsg"], execute: handleUnpinPesan },
  { name: "react", aliases: ["reaksi"], execute: handleReact },
];
