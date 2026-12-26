import type { Reminder } from "@prisma/client";

import { reminderService } from "../../services/reminder/reminder.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiBoldField, uiEmpty, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const reminderCommands: CommandDefinition[] = [
  {
    name: "remind",
    execute: handleRemind,
  },
  {
    name: "remindall",
    execute: handleRemindAll,
  },
  {
    name: "listreminder",
    execute: handleListReminder,
  },
  {
    name: "delreminder",
    execute: handleDeleteReminder,
  },
];

async function handleRemind(context: CommandContext): Promise<void> {
  try {
    const [timeText] = context.args;
    const message = getMessageAfterFirstArg(context);
    if (!timeText || message.length === 0) {
      await context.reply(
        uiUsage("PENGINGAT", ".remind <waktu> <pesan>", [
          ".remind 30m Rapat mulai",
          ".remind 20:00 Belajar bareng",
        ]),
      );
      return;
    }

    const result = await reminderService.createReminder(context, timeText, message, false);
    await context.reply(formatReminderCreated(result.reminder));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengingat gagal diproses."));
  }
}

async function handleRemindAll(context: CommandContext): Promise<void> {
  const [timeText] = context.args;
  const message = getMessageAfterFirstArg(context);
  if (!timeText || message.length === 0) {
    await context.reply(
      uiUsage("PENGINGAT SEMUA", ".remindall <waktu> <pesan>", [
        ".remindall 15m Kumpul di voice",
      ]),
    );
    return;
  }

  const result = await reminderService.createReminder(context, timeText, message, true);
  await context.reply(formatReminderCreated(result.reminder));
}

async function handleListReminder(context: CommandContext): Promise<void> {
  try {
    const reminders = await reminderService.listGroupReminders(context);
    if (reminders.length === 0) {
      await context.reply(
        uiEmpty("DAFTAR PENGINGAT", "Belum ada pengingat aktif di grup ini.", [
          "*.remind 30m <pesan>*",
        ]),
      );
      return;
    }

    await context.reply(formatReminderList(reminders));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Daftar pengingat gagal dibuka."));
  }
}

async function handleDeleteReminder(context: CommandContext): Promise<void> {
  const [listNumberText] = context.args;
  if (!listNumberText) {
    await context.reply(uiUsage("HAPUS PENGINGAT", ".delreminder <nomor>", [".delreminder 1"]));
    return;
  }

  const deletedReminder = await reminderService.deleteReminderByListNumber(context, listNumberText);
  await context.reply(
    [uiHeader("PENGINGAT DIHAPUS"), uiField("Pesan", deletedReminder.message)].join("\n"),
  );
}

function getMessageAfterFirstArg(context: CommandContext): string {
  const firstSpaceIndex = context.argsText.indexOf(" ");
  if (firstSpaceIndex < 0) {
    return "";
  }

  return context.argsText.slice(firstSpaceIndex + 1).trim();
}

function formatReminderCreated(reminder: Reminder): string {
  return [
    uiHeader("PENGINGAT DIBUAT"),
    uiBoldField("Waktu", formatReminderDate(reminder.remindAt)),
    uiField("Tag Semua", reminder.mentionAll ? "Ya" : "Tidak"),
    uiField("Pesan", reminder.message),
  ].join("\n");
}

function formatReminderList(reminders: Reminder[]): string {
  const lines = [uiHeader("DAFTAR PENGINGAT")];

  reminders.forEach((reminder, index) => {
    lines.push(`${String(index + 1)}. *${formatReminderDate(reminder.remindAt)}*`);
    lines.push(`   ${uiField("Tag Semua", reminder.mentionAll ? "Ya" : "Tidak")}`);
    lines.push(`   ${uiField("Pesan", reminder.message)}`);
    if (index < reminders.length - 1) {
      lines.push("");
    }
  });

  return lines.join("\n");
}

function formatReminderDate(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(date);
}
