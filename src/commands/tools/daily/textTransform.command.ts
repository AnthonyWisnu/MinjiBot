import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBullet, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { resolveTextOrQuoted } from "./dailyContext";

async function handleHitungKata(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("STATISTIK TEKS", ".hitungkata <teks> (atau balas pesan)", [".hitungkata Halo semua warga grup"]));
    return;
  }
  const words = text.split(/\s+/).filter((w) => w.length > 0).length;
  const chars = text.length;
  const charsNoSpace = text.replace(/\s+/g, "").length;
  const lines = text.split(/\r?\n/).length;
  const readSec = Math.max(1, Math.ceil((words / 200) * 60));
  await context.reply(
    [
      uiHeader("STATISTIK TEKS"),
      uiBullet(`Kata: *${String(words)}*`),
      uiBullet(`Karakter: *${String(chars)}*`),
      uiBullet(`Tanpa Spasi: ${String(charsNoSpace)}`),
      uiBullet(`Jumlah Baris: ${String(lines)}`),
      uiBullet(`Est. Waktu Baca: ~${String(readSec)} detik`),
    ].join("\n"),
  );
}

async function handleBalik(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("BALIK TEKS", ".balik <teks> (atau balas pesan)", [".balik Halo"]));
    return;
  }
  await context.reply(Array.from(text).reverse().join(""));
}

async function handleKapital(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("HURUF KAPITAL", ".kapital <teks> (atau balas pesan)", [".kapital halo semua"]));
    return;
  }
  await context.reply(text.toUpperCase());
}

async function handleKecil(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("HURUF KECIL", ".kecil <teks> (atau balas pesan)", [".kecil HALO SEMUA"]));
    return;
  }
  await context.reply(text.toLowerCase());
}

async function handleMock(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("TEKS MOCKING", ".mock <teks> (atau balas pesan)", [".mock halo semua"]));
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
