import { kerangAjaibService } from "../../../services/fun/kerangAjaib.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";

async function handleTextTransform(
  context: CommandContext,
  usage: string,
  transform: (input: string) => string,
): Promise<void> {
  const input = context.argsText.trim();
  if (!input) {
    await context.reply(usage);
    return;
  }
  await context.reply(transform(input));
}

async function handleReadMore(context: CommandContext): Promise<void> {
  const raw = context.argsText.trim();
  const sep = raw.indexOf("|");
  if (!raw || sep < 0) {
    await context.reply(
      uiUsage("READMORE", ".readmore <teks atas>|<teks tersembunyi>", [
        ".readmore Ada rahasia penting|Eh ketipu wkwk!",
      ]),
    );
    return;
  }
  const top = raw.slice(0, sep).trim();
  const bottom = raw.slice(sep + 1).trim();
  if (!top || !bottom) {
    await context.reply("Kedua bagian teks sebelum dan sesudah '|' tidak boleh kosong.");
    return;
  }
  await context.reply(kerangAjaibService.buildReadMore(top, bottom));
}

export const textTransformCommands: CommandDefinition[] = [
  { name: "truth", execute: (ctx) => ctx.reply(kerangAjaibService.getRandomTruth()) },
  { name: "dare", execute: (ctx) => ctx.reply(kerangAjaibService.getRandomDare()) },
  {
    name: "alay",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("TEKS ALAY", ".alay <teks>", [".alay halo semua"]), (t) =>
        kerangAjaibService.toAlay(t),
      ),
  },
  {
    name: "halah",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("HALAH", ".halah <teks>", [".halah halo semua"]), (t) =>
        kerangAjaibService.replaceVowels(t, "a"),
      ),
  },
  {
    name: "hilih",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("HILIH", ".hilih <teks>", [".hilih halo semua"]), (t) =>
        kerangAjaibService.replaceVowels(t, "i"),
      ),
  },
  {
    name: "huluh",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("HULUH", ".huluh <teks>", [".huluh halo semua"]), (t) =>
        kerangAjaibService.replaceVowels(t, "u"),
      ),
  },
  {
    name: "heleh",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("HELEH", ".heleh <teks>", [".heleh halo semua"]), (t) =>
        kerangAjaibService.replaceVowels(t, "e"),
      ),
  },
  {
    name: "holoh",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("HOLOH", ".holoh <teks>", [".holoh halo semua"]), (t) =>
        kerangAjaibService.replaceVowels(t, "o"),
      ),
  },
  {
    name: "namaninja",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("NAMA NINJA", ".namaninja <nama>", [".namaninja Budi"]), (t) =>
        kerangAjaibService.toNinjaName(t),
      ),
  },
  { name: "readmore", execute: handleReadMore },
  {
    name: "artinama",
    execute: (ctx) =>
      handleTextTransform(ctx, uiUsage("ARTI NAMA", ".artinama <nama>", [".artinama Budi"]), (t) =>
        kerangAjaibService.analyzeName(t),
      ),
  },
];
