import { groupToolsService } from "../../../services/group/groupTools.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiEmpty, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  isAdminOrOwner,
  resolveCanonicalSender,
} from "./groupToolsContext";

async function handleSaveNote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const raw = context.argsText.trim();
  const sep = raw.indexOf("|");
  if (!raw || sep < 0) {
    await context.reply(
      uiUsage("BUAT CATATAN GRUP", ".buatcatatan <judul>|<isi catatan>", [
        ".buatcatatan aturan|Dilarang spam dan tetap santai!",
      ]),
    );
    return;
  }

  const title = raw.slice(0, sep);
  const content = raw.slice(sep + 1);

  try {
    const senderJid = await resolveCanonicalSender(context);
    const privileged = await isAdminOrOwner(context);
    const saved = await groupToolsService.saveNote(
      context.chatJid,
      title,
      content,
      senderJid,
      privileged,
    );
    await context.reply(
      `Catatan grup *"${saved.title}"* berhasil disimpan.\nKetik *.lihatcatatan ${saved.title}* untuk membacanya.`,
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyimpan catatan grup."));
  }
}

async function handleGetNote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const title = context.argsText.trim();
  if (!title) {
    await context.reply(
      uiUsage("LIHAT CATATAN", ".lihatcatatan <judul>", [".lihatcatatan aturan", ".listcatatan"]),
    );
    return;
  }

  try {
    const note = await groupToolsService.getNote(context.chatJid, title);
    await context.reply(
      [uiHeader(`CATATAN: ${note.title.toUpperCase()}`), note.content].join("\n"),
      { mentions: [] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka catatan."));
  }
}

async function handleListNotes(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const notes = await groupToolsService.listNotes(context.chatJid);
    if (notes.length === 0) {
      await context.reply(
        uiEmpty(
          "DAFTAR CATATAN GRUP",
          "Belum ada catatan tersimpan di grup ini.",
          ["*.buatcatatan <judul>|<isi>*"],
        ),
      );
      return;
    }

    const lines = [
      uiHeader("DAFTAR CATATAN GRUP"),
      ...notes.map((n, idx) => `${String(idx + 1)}. ${n.title}`),
      "",
      "_Ketik *.lihatcatatan <judul>* untuk membaca._",
    ];
    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar catatan."));
  }
}

async function handleDeleteNote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const title = context.argsText.trim();
  if (!title) {
    await context.reply(uiUsage("HAPUS CATATAN", ".hapuscatatan <judul>", [".hapuscatatan aturan"]));
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const privileged = await isAdminOrOwner(context);
    await groupToolsService.deleteNote(context.chatJid, title, senderJid, privileged);
    await context.reply(`Catatan *"${title.toLowerCase()}"* berhasil dihapus.`);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghapus catatan."));
  }
}

export const notesCommands: CommandDefinition[] = [
  { name: "buatcatatan", aliases: ["setnote", "addnote"], execute: handleSaveNote },
  { name: "lihatcatatan", aliases: ["note", "catatan"], execute: handleGetNote },
  { name: "listcatatan", aliases: ["listnote"], execute: handleListNotes },
  { name: "hapuscatatan", aliases: ["delnote"], execute: handleDeleteNote },
];
