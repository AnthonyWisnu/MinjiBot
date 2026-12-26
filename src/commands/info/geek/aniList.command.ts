import { geekNetworkService } from "../../../services/info/geekNetwork.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { sendMediaOrText } from "./geekContext";

async function handleAnime(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    await context.reply(uiUsage("CARI ANIME", ".anime <judul>", [".anime Frieren"]));
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListMedia(query, "ANIME");
    const caption = [
      uiHeader(`ANIME: ${res.titleRomaji}`),
      ...(res.titleEnglish && res.titleEnglish !== res.titleRomaji
        ? [uiField("Inggris", res.titleEnglish)]
        : []),
      uiField("Format", `${res.format} · ${res.episodesOrChapters}`),
      uiField("Status", `${res.status} · Skor: *${res.score}*`),
      uiField("Genre", res.genres.join(", ") || "-"),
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
    await context.reply(uiUsage("CARI MANGA", ".manga <judul>", [".manga One Piece"]));
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListMedia(query, "MANGA");
    const caption = [
      uiHeader(`MANGA: ${res.titleRomaji}`),
      ...(res.titleEnglish && res.titleEnglish !== res.titleRomaji
        ? [uiField("Inggris", res.titleEnglish)]
        : []),
      uiField("Format", `${res.format} · ${res.episodesOrChapters}`),
      uiField("Status", `${res.status} · Skor: *${res.score}*`),
      uiField("Genre", res.genres.join(", ") || "-"),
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
    await context.reply(uiUsage("CARI KARAKTER", ".karakter <nama>", [".karakter Gojo Satoru"]));
    return;
  }
  try {
    const res = await geekNetworkService.searchAniListCharacter(query);
    const caption = [
      uiHeader("KARAKTER ANIME"),
      uiBoldField("Nama", `${res.nameFull}${res.nameNative ? ` (${res.nameNative})` : ""}`),
      uiField("Favorit", res.favourites.toLocaleString("id-ID")),
      ...(res.appearances.length > 0 ? [uiField("Seri", res.appearances.join(", "))] : []),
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
