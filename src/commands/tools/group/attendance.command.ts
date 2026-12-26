import { groupToolsService } from "../../../services/group/groupTools.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  isAdminOrOwner,
  resolveCanonicalSender,
  tag,
} from "./groupToolsContext";

async function handleStartAttendance(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const session = await groupToolsService.startAttendancePersisted(
      context.chatJid,
      senderJid,
      context.argsText,
    );
    await context.reply(
      [
        uiHeader("ABSEN GRUP DIBUKA"),
        uiBoldField("Judul", session.title),
        uiField("Dibuka oleh", tag(session.createdBy)),
        "",
        "Ketik *.absen* untuk hadir, *.cekabsen* untuk daftar hadir, *.hapusabsen* untuk menutup.",
      ].join("\n"),
      { mentions: [session.createdBy] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memulai sesi absen."));
  }
}

async function handleMarkAttendance(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const { session, alreadyPresent } = await groupToolsService.markAttendancePersisted(
      context.chatJid,
      senderJid,
    );
    if (alreadyPresent) {
      await context.reply(`${tag(senderJid)}, kamu sudah tercatat hadir di absen "${session.title}".`, {
        mentions: [senderJid],
      });
      return;
    }

    const mentions = session.entries.map((e) => e.userJid);
    const listLines = session.entries.map(
      (e, idx) => `${String(idx + 1)}. ${tag(e.userJid)} (${e.timeWib})`,
    );
    await context.reply(
      [
        uiHeader(`ABSEN: ${session.title}`),
        ...listLines,
        "",
        uiBoldField("Total hadir", `${String(session.entries.length)} orang`),
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencatat kehadiran."));
  }
}

async function handleCheckAttendance(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const session = await groupToolsService.getAttendancePersisted(context.chatJid);
    const mentions = session.entries.map((e) => e.userJid);
    const listLines =
      session.entries.length > 0
        ? session.entries.map((e, idx) => `${String(idx + 1)}. ${tag(e.userJid)} (${e.timeWib})`)
        : ["Belum ada yang absen. Ketik *.absen* untuk mengisi daftar hadir."];

    await context.reply(
      [
        uiHeader(`DAFTAR ABSEN: ${session.title}`),
        ...listLines,
        "",
        uiBoldField("Total hadir", `${String(session.entries.length)} orang`),
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar absen."));
  }
}

async function handleDeleteAttendance(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const privileged = await isAdminOrOwner(context);
    const closed = await groupToolsService.deleteAttendancePersisted(
      context.chatJid,
      senderJid,
      privileged,
    );
    await context.reply(
      `Sesi absen *"${closed.title}"* telah ditutup dengan total *${String(closed.entries.length)}* peserta hadir.`,
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghapus sesi absen."));
  }
}

export const attendanceCommands: CommandDefinition[] = [
  { name: "mulaiabsen", execute: handleStartAttendance },
  { name: "absen", execute: handleMarkAttendance },
  { name: "cekabsen", execute: handleCheckAttendance },
  { name: "hapusabsen", execute: handleDeleteAttendance },
];
