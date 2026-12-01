import { kerangAjaibService } from "../../../services/fun/kerangAjaib.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";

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
      "Format salah.\nGunakan: .readmore <teks atas>|<teks tersembunyi>\nContoh: .readmore Ada rahasia penting|Eh ketipu wkwk!",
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
      handleTextTransform(ctx, "Gunakan: .alay <teks>", (t) => kerangAjaibService.toAlay(t)),
  },
  {
    name: "halah",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .halah <teks>", (t) =>
        kerangAjaibService.replaceVowels(t, "a"),
      ),
  },
  {
    name: "hilih",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .hilih <teks>", (t) =>
        kerangAjaibService.replaceVowels(t, "i"),
      ),
  },
  {
    name: "huluh",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .huluh <teks>", (t) =>
        kerangAjaibService.replaceVowels(t, "u"),
      ),
  },
  {
    name: "heleh",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .heleh <teks>", (t) =>
        kerangAjaibService.replaceVowels(t, "e"),
      ),
  },
  {
    name: "holoh",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .holoh <teks>", (t) =>
        kerangAjaibService.replaceVowels(t, "o"),
      ),
  },
  {
    name: "namaninja",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .namaninja <nama>", (t) =>
        kerangAjaibService.toNinjaName(t),
      ),
  },
  { name: "readmore", execute: handleReadMore },
  {
    name: "artinama",
    execute: (ctx) =>
      handleTextTransform(ctx, "Gunakan: .artinama <nama>", (t) =>
        kerangAjaibService.analyzeName(t),
      ),
  },
];
