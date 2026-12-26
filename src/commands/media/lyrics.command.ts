import { HeavyFeatureType } from "@prisma/client";

import {
  lyricsService,
  type LyricsResult,
  type LyricsService,
} from "../../services/media/lyrics.service";
import { lastPlayedService, type LastPlayedService } from "../../services/media/lastPlayed.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiBoldField, uiField, uiHeader, uiLimitSafeNotice, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  resolveFeatureAccess,
  reserveFeatureLimit,
  consumeFeatureLimit,
  refundFeatureLimit,
} from "./heavyFeatureHelper";

const MAX_TEXT_LYRICS_LENGTH = 3500;
const LYRICS_TEXT_MIMETYPE = "text/plain";

export function createLyricsCommands(deps: {
  lyricsService: LyricsService;
  lastPlayedService: LastPlayedService;
}): CommandDefinition[] {
  return [
    {
      name: "lirik",
      execute: (context) => handleLyrics(context, deps),
    },
  ];
}

export const lyricsCommands = createLyricsCommands({
  lyricsService,
  lastPlayedService,
});

async function handleLyrics(
  context: CommandContext,
  deps: {
    lyricsService: LyricsService;
    lastPlayedService: LastPlayedService;
  },
): Promise<void> {
  const refundState = { refunded: false };
  try {
    const { documentMode, query } = resolveLyricsRequest(context, deps.lastPlayedService);
    if (!query) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage("LIRIK LAGU", ".lirik <judul lagu>", [".lirik rumah ke rumah hindia"]),
      );
      return;
    }

    const access = await resolveFeatureAccess(context, HeavyFeatureType.SONG_LYRICS);
    if (access === null) return;

    const reservation = access.skip ? null : access.reservation;
    let reserved = false;

    try {
      if (reservation !== null) {
        const ok = await reserveFeatureLimit(context, reservation);
        if (!ok) return;
        reserved = true;
      }

      const lyrics = await deps.lyricsService.searchLyrics(query);
      if (!lyrics) {
        context.markFailed?.("rejected");
        let safeNote = "";
        if (reserved && reservation !== null) {
          await refundFeatureLimit(reservation);
          safeNote = `\n${uiLimitSafeNotice()}`;
        }
        await context.reply(
          `Lirik tidak ditemukan. Coba gunakan format: *.lirik <judul> - <artis>*${safeNote}`,
        );
        return;
      }

      const text = formatLyricsText(lyrics);
      if (documentMode || text.length > MAX_TEXT_LYRICS_LENGTH) {
        await sendLyricsDocument(context, lyrics, text, query);
      } else {
        await context.reply(text);
      }

      if (reserved && reservation !== null) {
        await consumeFeatureLimit(reservation);
      }
    } catch (error: unknown) {
      if (reserved && reservation !== null) {
        await refundFeatureLimit(reservation);
        refundState.refunded = true;
      }
      throw error;
    }
  } catch (error: unknown) {
    context.markFailed?.("error");
    const errText = formatUserSafeError(error, "Lirik gagal diproses. Silakan coba lagi.");
    await context.reply(refundState.refunded ? `${errText}\n${uiLimitSafeNotice()}` : errText);
  }
}

function resolveLyricsRequest(
  context: CommandContext,
  lastPlayed: LastPlayedService,
): { documentMode: boolean; query: string | null } {
  const [firstArg, ...restArgs] = context.args;
  const documentMode = firstArg?.toLowerCase() === "doc";
  const query = (documentMode ? restArgs.join(" ") : context.argsText).trim();
  if (query) {
    return { documentMode, query };
  }

  const song = lastPlayed.getLastPlayed(context.chatJid);
  if (!song) {
    return { documentMode, query: null };
  }

  const lastPlayedQuery = [song.title, song.artist].filter(Boolean).join(" - ");

  return { documentMode, query: lastPlayedQuery };
}

function formatLyricsText(lyrics: LyricsResult): string {
  return [
    uiHeader("LIRIK LAGU"),
    uiBoldField("Judul", lyrics.title),
    uiField("Artis", lyrics.artistName),
    "",
    lyrics.plainLyrics,
  ].join("\n");
}

async function sendLyricsDocument(
  context: CommandContext,
  lyrics: LyricsResult,
  text: string,
  query: string,
): Promise<void> {
  const fileName = createLyricsFileName(`${lyrics.title} ${lyrics.artistName}`.trim() || query);
  await context.socket.sendMessage(
    context.chatJid,
    {
      document: Buffer.from(text, "utf8"),
      mimetype: LYRICS_TEXT_MIMETYPE,
      fileName,
    },
    { quoted: context.message },
  );
}

function createLyricsFileName(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);

  return `lirik-${slug || "lagu"}.txt`;
}
