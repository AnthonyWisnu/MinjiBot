import { env } from "../../../config/env";
import { AppUserError } from "../../../errors/appUserError";
import { formatDurationLimitLabel } from "../../../utils/time";

function getLowerErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.toLowerCase() : "";
}

function isMaxSizeError(message: string): boolean {
  return message.includes("max-filesize") || message.includes("maksimal");
}

function isDurationError(message: string): boolean {
  return (
    message.includes("durasi") ||
    message.includes("duration") ||
    message.includes("match-filter")
  );
}

export function formatTikTokError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isMaxSizeError(message)) {
    return `Media TikTok terlalu besar untuk dikirim (maks. ${String(env.MAX_DOWNLOAD_FILE_MB)} MB).`;
  }
  if (isDurationError(message)) {
    return `Video TikTok melebihi batas durasi ${formatDurationLimitLabel(env.MAX_TIKTOK_DURATION_SEC)}.`;
  }
  if (message.includes("gagal mengambil foto") || message.includes("tidak ada media")) {
    return "Konten foto slide TikTok gagal diambil. Pastikan link valid dan publik.";
  }
  return "Konten TikTok gagal diambil. Pastikan link masih aktif dan dapat dibuka.";
}

export function formatInstagramError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (
    message.includes("login") ||
    message.includes("cookies") ||
    message.includes("private") ||
    message.includes("not available")
  ) {
    return "Media gagal diambil. Pastikan link masih aktif dan dapat diakses.";
  }
  if (isMaxSizeError(message)) {
    return `Media terlalu besar untuk dikirim (maks. ${String(env.MAX_DOWNLOAD_FILE_MB)} MB).`;
  }
  if (isDurationError(message)) {
    return `Video Instagram melebihi batas durasi ${formatDurationLimitLabel(env.MAX_INSTAGRAM_DURATION_SEC)}.`;
  }
  if (message.includes("tidak ada media")) {
    return "Tidak ada media yang berhasil diunduh. Pastikan link valid.";
  }
  return "Media gagal diambil. Pastikan link masih aktif dan dapat dibuka.";
}

export function formatYoutubeError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isDurationError(message)) {
    return `Video melebihi batas durasi ${formatDurationLimitLabel(env.MAX_YOUTUBE_DURATION_SEC)}.`;
  }
  if (isMaxSizeError(message)) {
    return `Video terlalu besar untuk dikirim (maks. ${String(env.MAX_DOWNLOAD_FILE_MB)} MB).`;
  }
  return "Video YouTube gagal diambil. Pastikan link masih aktif dan dapat dibuka.";
}

export function formatTwitterError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isDurationError(message)) {
    return `Video X (Twitter) melebihi batas durasi ${formatDurationLimitLabel(env.MAX_TWITTER_DURATION_SEC)}.`;
  }
  if (isMaxSizeError(message)) {
    return `Media X (Twitter) terlalu besar untuk dikirim (maks. ${String(env.MAX_DOWNLOAD_FILE_MB)} MB).`;
  }
  if (message.includes("hanya menerima link resmi")) {
    return "Format command salah.\nGunakan: .x <link tweet / x.com> atau .twt <link>";
  }
  return "Media X (Twitter) gagal diambil. Pastikan tweet bersifat publik dan berisi media.";
}

export function formatPinterestError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isMaxSizeError(message)) {
    return `Media Pinterest terlalu besar untuk dikirim (maks. ${String(env.MAX_DOWNLOAD_FILE_MB)} MB).`;
  }
  if (message.includes("kata kunci") && message.includes("tidak ditemukan")) {
    return "Gambar Pinterest untuk kata kunci tersebut tidak ditemukan. Coba kata kunci lain.";
  }
  if (message.includes("tidak ditemukan") || message.includes("tidak ada media")) {
    return "Media Pinterest tidak ditemukan. Pastikan kata kunci atau link valid.";
  }
  return "Media Pinterest gagal diambil. Pastikan kata kunci atau link masih aktif.";
}

export function formatFacebookError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isMaxSizeError(message)) {
    return `Maaf, ukuran video Facebook ini terlalu besar (lebih dari ${String(env.MAX_DOWNLOAD_FILE_MB)} MB), jadi belum bisa dikirim lewat WhatsApp. Coba pilih video yang lebih pendek ya!`;
  }
  return "Video Facebook gagal diambil. Pastikan postingan bersifat publik dan link masih aktif.";
}

export function formatThreadsError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  const message = getLowerErrorMessage(error);
  if (isMaxSizeError(message)) {
    return `Maaf, ukuran media Threads ini terlalu besar (lebih dari ${String(env.MAX_DOWNLOAD_FILE_MB)} MB), jadi belum bisa dikirim lewat WhatsApp. Coba pilih postingan yang lebih ringan ya!`;
  }
  return "Media Threads gagal diambil. Pastikan link valid dan postingan bersifat publik.";
}

export function formatGitCloneError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }
  return "Repository GitHub gagal diunduh. Pastikan link valid dan repository bersifat publik.";
}
