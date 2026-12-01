import type { CommandContext, CommandDefinition } from "../../../types/command";
import { resolveTextOrQuoted } from "./dailyContext";

async function handleHitungKata(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .hitungkata <teks> (atau reply pesan)");
    return;
  }
  const words = text.split(/\s+/).filter((w) => w.length > 0).length;
  const chars = text.length;
  const charsNoSpace = text.replace(/\s+/g, "").length;
  const lines = text.split(/\r?\n/).length;
  const readSec = Math.max(1, Math.ceil((words / 200) * 60));
  await context.reply(
    [
      "*── [ STATISTIK TEKS ] ──*",
      `- Kata            : ${String(words)}`,
      `- Karakter        : ${String(chars)}`,
      `- Tanpa Spasi     : ${String(charsNoSpace)}`,
      `- Jumlah Baris    : ${String(lines)}`,
      `- Est. Waktu Baca : ~${String(readSec)} detik`,
    ].join("\n"),
  );
}

async function handleBalik(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .balik <teks> (atau reply pesan)");
    return;
  }
  await context.reply(Array.from(text).reverse().join(""));
}

async function handleKapital(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .kapital <teks> (atau reply pesan)");
    return;
  }
  await context.reply(text.toUpperCase());
}

async function handleKecil(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .kecil <teks> (atau reply pesan)");
    return;
  }
  await context.reply(text.toLowerCase());
}

async function handleMock(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .mock <teks> (atau reply pesan)");
    return;
  }
  let toggle = true;
  const mocked = Array.from(text)
    .map((ch) => {
      if (/[a-zA-Z]/.test(ch)) {
        toggle = !toggle;
        return toggle ? ch.toUpperCase() : ch.toLowerCase();
      }
      return ch;
    })
    .join("");
  await context.reply(mocked);
}

export const textTransformCommands: CommandDefinition[] = [
  { name: "hitungkata", execute: handleHitungKata },
  { name: "balik", execute: handleBalik },
  { name: "kapital", execute: handleKapital },
  { name: "kecil", execute: handleKecil },
  { name: "mock", execute: handleMock },
];
