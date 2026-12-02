import { CURATED_GAME_CHARACTERS } from "../../../services/fun/npcCharacterCatalog";
import {
  formatNpcRelationLabel,
  npcRomanceService,
} from "../../../services/fun/npcRomance.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, tagOf } from "./npcRomanceContext";

export async function handleWaifuGrup(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const claims = await npcRomanceService.listGroupClaims(context.chatJid);
    if (claims.length === 0) {
      await context.reply(
        "Belum ada karakter anime/game yang diklaim di grup ini! Jadilah yang pertama lewat *.cocoknpc <nama karakter>*.",
      );
      return;
    }

    const top = claims.slice(0, 20);
    const mentions = Array.from(new Set(top.map((c) => c.ownerJid)));
    const lines = top.map(
      (c, idx) =>
        `${String(idx + 1)}. *${c.name}* (${c.sourceTitle})\n   - ${formatNpcRelationLabel(c.relation)} ${tagOf(c.ownerJid)}`,
    );

    await context.reply(
      [
        "*KLAIM WAIFU/HUSBANDO GRUP*",
        `Total Klaim: *${String(claims.length)} karakter* (Eksklusif)`,
        "",
        ...lines,
        ...(claims.length > 20 ? ["", `_...dan ${String(claims.length - 20)} karakter lainnya._`] : []),
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat daftar klaim karakter grup."));
  }
}

export async function handleKatalogGame(context: CommandContext): Promise<void> {
  const filter = context.argsText.trim().toLowerCase();
  const byGame = new Map<string, string[]>();
  for (const c of CURATED_GAME_CHARACTERS) {
    if (
      filter &&
      !c.sourceTitle.toLowerCase().includes(filter) &&
      !c.name.toLowerCase().includes(filter)
    ) {
      continue;
    }
    const arr = byGame.get(c.sourceTitle) ?? [];
    arr.push(c.name);
    byGame.set(c.sourceTitle, arr);
  }

  if (byGame.size === 0) {
    await context.reply(
      `Tidak ditemukan karakter game dengan filter *"${context.argsText.trim()}"*.\nCoba *.kataloggame* tanpa filter untuk melihat semua franchise.`,
    );
    return;
  }

  const lines: string[] = [];
  for (const [game, names] of byGame.entries()) {
    lines.push(`*${game} (${String(names.length)}):*\n  ${names.join(", ")}`);
  }

  await context.reply(
    [
      "*KATALOG KARAKTER GAME & ANIME*",
      `${String(CURATED_GAME_CHARACTERS.length)} Karakter Game + Ribuan Anime/Manga`,
      "",
      ...lines,
      "",
      "*Tips Pencarian:*",
      "- Bisa ketik huruf besar/kecil, tanpa strip, atau urutan terbalik",
      "- Contoh: `.cocoknpc Frieren`, `.cocoknpc Sung Jinwoo`, `.cocoknpc Hu Tao`, `.kataloggame genshin`",
    ].join("\n"),
  );
}
