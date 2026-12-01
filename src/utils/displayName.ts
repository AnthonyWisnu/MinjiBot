const MAX_DISPLAY_NAME_LEN = 24;
const PLACEHOLDER_DISPLAY_NAMES = new Set([
  "no name",
  "noname",
  "unnamed",
  "unknown",
  "user",
  "pengguna",
  "tanpa nama",
  "anonim",
  "anonymous",
]);

/**
 * Membersihkan pushName WhatsApp agar aman ditampilkan di pesan teks & leaderboard.
 */
export function sanitizeDisplayName(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[@*_~`[\]<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /^[-._+\s]+$/.test(cleaned)) return null;
  if (PLACEHOLDER_DISPLAY_NAMES.has(cleaned.toLowerCase())) {
    return null;
  }
  if (/^\+?\d{6,}$/.test(cleaned.replace(/[\s-]/g, ""))) {
    return null;
  }
  return cleaned.slice(0, MAX_DISPLAY_NAME_LEN).trim() || null;
}

export function extractMaskedPhoneTail(userJid: string): string {
  const raw = userJid.split("@")[0] ?? userJid;
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 4) {
    return `...${digits.slice(-4)}`;
  }
  if (raw.length >= 4) {
    return `...${raw.slice(-4)}`;
  }
  return "...";
}

/**
 * Format identitas pemain lintas grup yang ramah dibaca tanpa membocorkan nomor HP penuh.
 */
export function formatMaskedGlobalIdentity(
  userJid: string,
  displayName?: string | null,
): string {
  const cleanName = sanitizeDisplayName(displayName);
  const tail = extractMaskedPhoneTail(userJid);
  if (cleanName) {
    return `*${cleanName}* (${tail})`;
  }
  return `Warga (${tail})`;
}

export function truncateMobileLabel(text: string, maxLen = 22): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}
