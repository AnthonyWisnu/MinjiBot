import { logger } from "../config/logger";
import { AppUserError } from "../errors/appUserError";

export { AppUserError };

const MAX_SAFE_MESSAGE_LENGTH = 500;

const BLOCKED_RUNTIME_ERROR_NAMES = new Set([
  "TypeError",
  "ReferenceError",
  "SyntaxError",
  "RangeError",
  "URIError",
  "EvalError",
  "AggregateError",
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
  "PrismaClientRustPanicError",
  "PrismaClientInitializationError",
  "PrismaClientValidationError",
  "AbortError",
  "TimeoutError",
]);

const TECHNICAL_PATTERNS: readonly RegExp[] = [
  /(?:^|[\s"'`(])\.env(?=$|[\s"'`).,:;])/i,
  /\b(?:api[-_ ]?key|bigint|cookie|cookies|database|dependency|directpath|ffmpeg|gallery-dl|jid|librsvg|libvips|mediaurl|postgres|postgresql|prisma|sharp|sql|token|vps|yt-dlp|yt_dlp|baileys|openrouter|indodax|coingecko|open-meteo|nominatim|anilist|kitsu|pokeapi|freetogame|ipwho|wiktionary|rdap|equran|myquran|frankfurter|tikwm|lrclib|innertube|payload|socket|upstream|boom|cdn)\b/i,
  /\b(?:api|path|port|server)\b/i,
  /\bno valid media\b/i,
  /\bNaN\b/,
  /@(?:s\.whatsapp\.net|lid|g\.us)\b/i,
  /\b(?:enoent|eacces|eperm|eexist|eisdir|enotdir|emfile|enospc|econnrefused|econnreset|etimedout|ehostunreach|enotfound|epipe|esrch)\b/i,
  /\b(?:typeerror|referenceerror|syntaxerror|rangeerror|urierror|prisma\w*error)\b/i,
  /\b(?:cannot read properties|unexpected token|fetch failed|timed out|connection closed|stream errored|not-authorized|bad-request|http\s+[45]\d{2}|status\s+[45]\d{2})\b/i,
  /\bp[12]\d{3}\b/i,
  /\b(?:127\.0\.0\.1|localhost|0\.0\.0\.0|169\.254\.169\.254)\b/i,
  /\/(?:home|var|tmp|etc|usr|opt|root|proc)\//i,
  /\b[a-z]:\\/i,
  /\n\s+at\s+/,
];

// Sanitasi lapis kedua khusus untuk AppUserError / domain error agar tidak pernah membocorkan
// stack trace, JID mentah, credential, atau nama provider/mesin internal.
const HARD_SECRET_OR_INTERNAL_LEAK_PATTERNS: readonly RegExp[] = [
  /(?:^|[\s"'`(])\.env(?=$|[\s"'`).,:;])/i,
  /@(?:s\.whatsapp\.net|lid|g\.us)\b/i,
  /\b(?:prisma|postgresql|postgres|baileys|openrouter|yt_dlp|yt-dlp|ffmpeg|gallery-dl|librsvg|libvips|lrclib|tikwm|innertube|api[-_ ]?key|enoent|econnrefused|etimedout)\b/i,
  /\b(?:127\.0\.0\.1|localhost|0\.0\.0\.0|169\.254\.169\.254)\b/i,
  /\/(?:home|var|tmp|etc|usr|opt|root|proc)\//i,
  /\b[a-z]:\\/i,
  /\n\s+at\s+/,
];

const USER_SAFE_DOMAIN_ERROR_NAMES = new Set([
  "AppUserError",
  "InsufficientBalanceError",
  "InsufficientMoneyError",
  "InsufficientBankError",
  "InsufficientPointsError",
  "InsufficientLimitError",
  "InvalidAmountError",
  "PeriodicCooldownError",
  "DuplicateOperationError",
]);

export function isUserSafeErrorMessage(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > MAX_SAFE_MESSAGE_LENGTH) {
    return false;
  }

  return !TECHNICAL_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function hasHardInternalLeak(message: string): boolean {
  return HARD_SECRET_OR_INTERNAL_LEAK_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Strict default-deny error formatter:
 * Hanya meneruskan pesan dari AppUserError, domain error yang terdaftar, atau Error yang
 * secara eksplisit ditandai `isUserSafe = true`. Semua Error runtime, Node, Baileys, Prisma,
 * dan library pihak ketiga otomatis ditahan ke log internal dan diganti pesan ramah fallback.
 */
export function formatUserSafeError(error: unknown, fallback: string): string {
  if (error instanceof AppUserError) {
    if (!hasHardInternalLeak(error.message)) {
      return error.message;
    }
    logger.warn({ err: error }, "AppUserError mengandung pola teknis internal dan disanitasi");
    return fallback;
  }

  if (error instanceof Error) {
    if (BLOCKED_RUNTIME_ERROR_NAMES.has(error.name)) {
      logger.warn({ err: error }, "Runtime/database error disanitasi oleh formatUserSafeError");
      return fallback;
    }

    const maybeFlagged = error as Error & { isUserSafe?: unknown };
    if (maybeFlagged.isUserSafe === true || USER_SAFE_DOMAIN_ERROR_NAMES.has(error.name)) {
      if (!hasHardInternalLeak(error.message)) {
        return error.message;
      }
      logger.warn({ err: error }, "Domain error mengandung pola teknis internal dan disanitasi");
      return fallback;
    }

    logger.warn({ err: error }, "Pesan error non-domain disanitasi oleh formatUserSafeError");
  }

  return fallback;
}
