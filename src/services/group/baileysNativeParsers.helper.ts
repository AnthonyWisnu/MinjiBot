import { env } from "../../config/env";
import { AppUserError } from "../../errors/appUserError";
import type { CommandContext } from "../../types/command";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export type PinDurationSeconds = 86400 | 604800 | 2592000;
export type EphemeralDurationSeconds = 0 | 86400 | 604800 | 7776000;

export interface ParsedEventInput {
  title: string;
  startDate: Date;
  endDate: Date;
  locationName?: string;
  description: string;
}

export interface GeocodedLocation {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface VCardPayload {
  displayName: string;
  phoneDigits: string;
  vcard: string;
}

export interface CommandUxProfile {
  autoReact: boolean;
  presence: "composing" | "recording" | null;
}

const AI_PRESENCE_COMMANDS = new Set<string>([
  "ai",
  "tanya",
  "gpt",
  "minji",
  "simi",
  "simsimi",
  "ringkas",
  "tldr",
  "tanyachat",
  "ocr",
  "baca",
  "jelaskanfoto",
  "roast",
  "puji",
  "pantunai",
  "cerpen",
  "curhat",
  "debat",
  "koding",
  "perbaiki",
  "summarize",
  "ide",
]);

const AUDIO_PRESENCE_COMMANDS = new Set<string>([
  "play",
  "ytmp3",
  "yta",
  "tovn",
  "vn",
  "bass",
  "chipmunk",
  "slowed",
  "nightcore",
  "robot",
  "reverse",
  "fast",
  "deep",
  "earrape",
  "smooth",
  "tomp3",
  "toaudio",
]);

const HEAVY_MEDIA_COMMANDS = new Set<string>([
  "tt",
  "tiktok",
  "ig",
  "instagram",
  "yt",
  "ytmp4",
  "ytv",
  "youtube",
  "x",
  "twt",
  "pin",
  "pinterest",
  "fb",
  "facebook",
  "threads",
  "gitclone",
  "hd",
  "lirik",
  "ptv",
  "videonote",
  "s",
  "sticker",
  "stiker",
  "brat",
  "smeme",
  "sa",
  "stickeraudio",
  "stickersound",
  "toimg",
  "gambar",
  "tovideo",
  "tovid",
  "togif",
  "quote",
  "q",
  "quotasi",
  "tweet",
  "twit",
  "twitter",
  "sw",
  "swgc",
  "tagsw",
  "upsw",
  "setppgrup",
  "setgrouppp",
  "gantippgrup",
  "wanted",
  "jail",
  "rip",
  "triggered",
  "trash",
  "clown",
  "blur",
  "grayscale",
  "bw",
  "invert",
  "sepia",
  "pixelate",
  "mirror",
  "flip",
  "rotate",
  "circle",
  "polaroid",
  "wm",
  "take",
  "steal",
  "swm",
  "resize",
  "toframe",
  "ssvid",
  "emojimix",
  "emix",
  "tahta",
  "qr",
  "qrcode",
  "ttp",
]);

const NETWORK_AND_CARD_COMMANDS = new Set<string>([
  "bmkg",
  "infogempa",
  "gempa",
  "cuaca",
  "infocuaca",
  "cuacabesok",
  "pm25",
  "satelit",
  "hotspot",
  "wiki",
  "wikipedia",
  "githubstalk",
  "ghstalk",
  "npm",
  "npmsearch",
  "whois",
  "shortlink",
  "tr",
  "translate",
  "kbbi",
  "jarak",
  "anime",
  "manga",
  "character",
  "pokemon",
  "freegame",
  "anjing",
  "dog",
  "httpcat",
  "ipinfo",
  "alquran",
  "quran",
  "surat",
  "jadwalshalat",
  "sholat",
  "shalat",
  "kurs",
  "news",
  "kamusen",
  "dict",
  "lokasi",
  "maps",
  "peta",
  "loc",
  "bc",
  "broadcast",
  "profile",
  "profil",
  "me",
  "flex",
  "sultancard",
  "temaprofil",
  "gachakartu",
  "bukunikah",
  "terimanikah",
  "crypto",
  "hargakripto",
  "korupsi",
  "megakorupsi",
  "worldboss",
  "serangboss",
]);

export function classifyCommandUx(commandName: string): CommandUxProfile {
  const lower = commandName.trim().toLowerCase();
  if (AI_PRESENCE_COMMANDS.has(lower)) return { autoReact: true, presence: "composing" };
  if (AUDIO_PRESENCE_COMMANDS.has(lower)) return { autoReact: true, presence: "recording" };
  if (HEAVY_MEDIA_COMMANDS.has(lower)) return { autoReact: true, presence: "composing" };
  if (NETWORK_AND_CARD_COMMANDS.has(lower)) return { autoReact: true, presence: "composing" };
  return { autoReact: false, presence: null };
}

export function parsePinDurationSeconds(raw?: string): PinDurationSeconds {
  const val = (raw ?? "7h").trim().toLowerCase();
  if (val === "24j" || val === "24h" || val === "1h" || val === "1d" || val === "1hari")
    return 86400;
  if (val === "7h" || val === "7d" || val === "7hari" || val === "1m") return 604800;
  if (val === "30h" || val === "30d" || val === "30hari" || val === "1b") return 2592000;
  throw new AppUserError(
    "Durasi pin tidak valid. Pilih: *24j* (24 jam), *7h* (7 hari), atau *30h* (30 hari).",
  );
}

export function parseEphemeralDurationSeconds(raw?: string): EphemeralDurationSeconds {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "off" || val === "0" || val === "mati" || val === "nonaktif") return 0;
  if (val === "24j" || val === "24h" || val === "1h" || val === "1d") return 86400;
  if (val === "7h" || val === "7d" || val === "7hari") return 604800;
  if (val === "90h" || val === "90d" || val === "90hari") return 7776000;
  throw new AppUserError(
    "Durasi pesan sementara tidak valid. Pilih: *off*, *24j*, *7h*, atau *90h*.",
  );
}

function getWibComponents(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function buildDateFromWib(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date | null {
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const candidate = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0) - WIB_OFFSET_MS);
  const check = getWibComponents(candidate);
  return check.year === year && check.month === month && check.day === day ? candidate : null;
}

export function parseEventDateTimeWib(raw: string, now: Date = new Date()): Date | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  const relMatch = /^\+(\d{1,3})\s*(m|mnt|menit|j|jam|h|hari|d)$/.exec(text);
  if (relMatch) {
    const qty = Number.parseInt(relMatch[1] ?? "0", 10);
    const unit = relMatch[2] ?? "";
    if (qty <= 0) return null;
    if (unit === "m" || unit === "mnt" || unit === "menit")
      return new Date(now.getTime() + qty * 60_000);
    if (unit === "j" || unit === "jam") return new Date(now.getTime() + qty * 3_600_000);
    return new Date(now.getTime() + qty * 86_400_000);
  }

  const natMatch = /^(hari ini|besok|lusa)\s+(\d{1,2})[:.](\d{2})$/.exec(text);
  if (natMatch) {
    const keyword = natMatch[1] ?? "";
    const addDays = keyword === "besok" ? 1 : keyword === "lusa" ? 2 : 0;
    const base = getWibComponents(new Date(now.getTime() + addDays * 86_400_000));
    return buildDateFromWib(
      base.year,
      base.month,
      base.day,
      Number.parseInt(natMatch[2] ?? "0", 10),
      Number.parseInt(natMatch[3] ?? "0", 10),
    );
  }

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2})[:.](\d{2})$/.exec(text);
  if (isoMatch) {
    return buildDateFromWib(
      Number.parseInt(isoMatch[1] ?? "0", 10),
      Number.parseInt(isoMatch[2] ?? "0", 10),
      Number.parseInt(isoMatch[3] ?? "0", 10),
      Number.parseInt(isoMatch[4] ?? "0", 10),
      Number.parseInt(isoMatch[5] ?? "0", 10),
    );
  }

  const idMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s+(\d{1,2})[:.](\d{2})$/.exec(text);
  if (idMatch) {
    return buildDateFromWib(
      Number.parseInt(idMatch[3] ?? "0", 10),
      Number.parseInt(idMatch[2] ?? "0", 10),
      Number.parseInt(idMatch[1] ?? "0", 10),
      Number.parseInt(idMatch[4] ?? "0", 10),
      Number.parseInt(idMatch[5] ?? "0", 10),
    );
  }

  return null;
}

export function parseEventCommandInput(argsText: string, now: Date = new Date()): ParsedEventInput {
  const parts = argsText.split("|").map((p) => p.trim());
  const title = (parts[0] ?? "").slice(0, 100);
  const rawTime = parts[1] ?? "";
  const locationName = parts[2] ? parts[2].slice(0, 120) : undefined;
  const customDesc = parts[3] ? parts[3].slice(0, 300) : undefined;

  if (!title || !rawTime) {
    throw new AppUserError(
      [
        "Format: *.buatevent <judul> | <tgl jam WIB> | [lokasi]*",
        "Contoh:",
        "• *.buatevent Mabar Ranked | besok 20:00 | Discord Grup*",
        "• *.buatevent Bukber | 20/03/2027 17:30 | Cafe Pusat*",
        "• *.buatevent Rapat Cepat | +2j | Voice Chat*",
      ].join("\n"),
    );
  }

  const startDate = parseEventDateTimeWib(rawTime, now);
  if (!startDate) {
    throw new AppUserError(
      "Format tanggal/jam tidak dikenali. Gunakan *DD/MM/YYYY HH:mm*, *YYYY-MM-DD HH:mm*, *besok HH:mm*, atau *+2j*.",
    );
  }
  if (startDate.getTime() < now.getTime() - 60_000) {
    throw new AppUserError(
      "Waktu event tidak boleh di masa lalu! Masukkan jadwal mendatang (WIB).",
    );
  }
  if (startDate.getTime() > now.getTime() + 365 * 86_400_000) {
    throw new AppUserError("Jadwal event maksimal 1 tahun ke depan.");
  }

  const endDate = new Date(startDate.getTime() + 2 * 3_600_000);
  const description =
    customDesc ?? `Event resmi grup dibuat via MinjiBot${locationName ? ` (${locationName})` : ""}`;
  return { title, startDate, endDate, locationName, description };
}

export function normalizeContactPhone(rawPhone: string): string {
  const digitsOnly = rawPhone.replace(/\D/g, "");
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    throw new AppUserError("Nomor telepon harus terdiri dari 8 sampai 15 digit angka.");
  }
  return digitsOnly.startsWith("0") ? `62${digitsOnly.slice(1)}` : digitsOnly;
}

export function buildVCard(rawName: string, rawPhone: string): VCardPayload {
  const displayName = rawName
    .replace(/[\r\n:;\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (!displayName) throw new AppUserError("Nama kontak tidak boleh kosong.");
  const phoneDigits = normalizeContactPhone(rawPhone);
  const vcard = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${displayName}`,
    `N:;${displayName};;;`,
    `TEL;type=CELL;type=VOICE;waid=${phoneDigits}:+${phoneDigits}`,
    "END:VCARD",
  ].join("\n");
  return { displayName, phoneDigits, vcard };
}

export function buildOwnerVCard(): VCardPayload {
  const phoneOwnerJid =
    env.SUPER_OWNER_JIDS.find((jid) => jid.toLowerCase().endsWith("@s.whatsapp.net")) ??
    env.SUPER_OWNER_JIDS.find((jid) => !jid.toLowerCase().endsWith("@lid")) ??
    "";
  const phonePart = phoneOwnerJid.split("@")[0]?.split(":")[0] ?? "";
  if (!/^\d{8,15}$/.test(phonePart)) {
    throw new AppUserError(
      "Nomor kontak Super Owner belum dikonfigurasi dengan format nomor telepon.",
    );
  }
  return buildVCard("Owner MinjiBot", phonePart);
}

function isAutomatedTestRuntime(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.execArgv.some((arg) => arg.includes("test")) ||
    process.argv.some((arg) => arg.includes("--test"))
  );
}

export async function sendLiveEditedText(
  context: CommandContext,
  frames: readonly string[],
  finalText: string,
  delayMs = 550,
  mentions?: string[],
): Promise<void> {
  const rawSocket = (context as { socket?: unknown }).socket as
    | {
        sendMessage?: (
          chatJid: string,
          content: Record<string, unknown>,
          opts?: Record<string, unknown>,
        ) => Promise<{ key?: Record<string, unknown> } | undefined>;
      }
    | undefined;

  if (
    !rawSocket ||
    typeof rawSocket.sendMessage !== "function" ||
    frames.length === 0 ||
    isAutomatedTestRuntime()
  ) {
    await context.reply(finalText, mentions && mentions.length > 0 ? { mentions } : undefined);
    return;
  }

  try {
    const sent = await rawSocket.sendMessage(
      context.chatJid,
      { text: frames[0] ?? finalText },
      { quoted: context.message },
    );
    const editKey = sent?.key;
    if (!editKey) {
      await context.reply(finalText, mentions && mentions.length > 0 ? { mentions } : undefined);
      return;
    }

    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    for (let i = 1; i < frames.length; i += 1) {
      await sleep(delayMs);
      if (frames[i])
        await rawSocket.sendMessage(context.chatJid, { text: frames[i], edit: editKey });
    }
    await sleep(delayMs);
    await rawSocket.sendMessage(context.chatJid, {
      text: finalText,
      edit: editKey,
      ...(mentions && mentions.length > 0 ? { mentions } : {}),
    });
  } catch {
    await context.reply(finalText, mentions && mentions.length > 0 ? { mentions } : undefined);
  }
}
