import { geekNetworkService } from "../../../services/info/geekNetwork.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { sendMediaOrText } from "./geekContext";

async function handleAnime(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    await context.reply("Format: .anime <judul>\nContoh: .anime Frieren");
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListMedia(query, "ANIME");
    const caption = [
      `*── [ ANIME: ${res.titleRomaji} ] ──*`,
      ...(res.titleEnglish && res.titleEnglish !== res.titleRomaji
        ? [`English : ${res.titleEnglish}`]
        : []),
      `Format  : ${res.format} | ${res.episodesOrChapters}`,
      `Status  : ${res.status} | Skor: ${res.score}`,
      `Genre   : ${res.genres.join(", ") || "-"}`,
      "",
      res.description,
      ...(res.siteUrl ? ["", res.siteUrl] : []),
    ].join("\n");
    await sendMediaOrText(context, res.imageBuffer, caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari anime."));
  }
}

async function handleManga(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    await context.reply("Format: .manga <judul>\nContoh: .manga One Piece");
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListMedia(query, "MANGA");
    const caption = [
      `*── [ MANGA: ${res.titleRomaji} ] ──*`,
      ...(res.titleEnglish && res.titleEnglish !== res.titleRomaji
        ? [`English : ${res.titleEnglish}`]
        : []),
      `Format  : ${res.format} | ${res.episodesOrChapters}`,
      `Status  : ${res.status} | Skor: ${res.score}`,
      `Genre   : ${res.genres.join(", ") || "-"}`,
      "",
      res.description,
      ...(res.siteUrl ? ["", res.siteUrl] : []),
    ].join("\n");
    await sendMediaOrText(context, res.imageBuffer, caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari manga."));
  }
}

async function handleKarakter(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    await context.reply("Format: .karakter <nama>\nContoh: .karakter Gojo Satoru");
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListCharacter(query);
    const caption = [
      `*── [ KARAKTER ANIME ] ──*`,
      `Nama    : *${res.nameFull}*${res.nameNative ? ` (${res.nameNative})` : ""}`,
      `Favorit : ${res.favourites.toLocaleString("id-ID")}`,
      ...(res.appearances.length > 0 ? [`Seri    : ${res.appearances.join(", ")}`] : []),
      "",
      res.description,
      ...(res.siteUrl ? ["", res.siteUrl] : []),
    ].join("\n");
    await sendMediaOrText(context, res.imageBuffer, caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari karakter anime."));
  }
}

export const aniListCommands: CommandDefinition[] = [
  { name: "anime", execute: handleAnime },
  { name: "manga", execute: handleManga },
  { name: "karakter", aliases: ["character"], execute: handleKarakter },
];
