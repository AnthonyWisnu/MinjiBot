import { AppUserError } from "../errors/appUserError";

const DURATION_PATTERN = /^(\d+)(d|day|days|hari|w|week|weeks|minggu)$/i;
const REMINDER_DURATION_PATTERN =
  /^(\d+)(s|sec|second|seconds|detik|m|min|minute|minutes|menit|h|hour|hours|jam|d|day|days|hari|w|week|weeks|minggu)$/i;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const SECOND_MS = 1000;
const WIB_OFFSET_MS = 7 * HOUR_MS;

export function formatDurationLimitLabel(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes === 60) {
    return "1 jam";
  }
  if (totalMinutes > 60 && totalMinutes % 60 === 0) {
    return `${String(totalMinutes)} menit (${String(totalMinutes / 60)} jam)`;
  }
  if (totalMinutes > 60) {
    const hours = Math.floor(totalMinutes / 60);
    const remMinutes = totalMinutes % 60;
    return `${String(totalMinutes)} menit (${String(hours)} jam ${String(remMinutes)} menit)`;
  }
  return `${String(totalMinutes)} menit`;
}

export function addDuration(baseDate: Date, durationText: string): Date {
  const durationMs = parseDurationMs(durationText);

  return new Date(baseDate.getTime() + durationMs);
}

export function addDays(baseDate: Date, days: number): Date {
  return new Date(baseDate.getTime() + days * DAY_MS);
}

export function parseDurationMs(durationText: string): number {
  const match = DURATION_PATTERN.exec(durationText.trim());
  if (!match) {
    throw new AppUserError("Format durasi tidak valid. Gunakan contoh 30d atau 2w.");
  }

  const value = Number(match[1]);
  const unit = match[2]?.toLowerCase();

  if (!Number.isInteger(value) || value <= 0 || !unit) {
    throw new AppUserError("Durasi harus berupa angka positif.");
  }

  if (unit === "w" || unit === "week" || unit === "weeks" || unit === "minggu") {
    return value * 7 * DAY_MS;
  }

  return value * DAY_MS;
}

export function parseReminderTime(baseDate: Date, timeText: string): Date {
  const trimmedTimeText = timeText.trim();
  let targetDate: Date | null = parseClockTime(baseDate, trimmedTimeText);
  targetDate ??= parseDateTime(trimmedTimeText);

  if (!targetDate) {
    const match = REMINDER_DURATION_PATTERN.exec(trimmedTimeText);
    if (!match) {
      throw new AppUserError(
        "Format waktu belum tepat. Contoh: 21:00, 10m, 2h, 1d, atau 2026-12-31 20:00.",
      );
    }

    const value = Number(match[1]);
    const unit = match[2]?.toLowerCase();
    if (!Number.isInteger(value) || value <= 0 || !unit) {
      throw new AppUserError("Waktu pengingat harus berupa angka positif.");
    }

    if (
      unit === "s" ||
      unit === "sec" ||
      unit === "second" ||
      unit === "seconds" ||
      unit === "detik"
    ) {
      targetDate = new Date(baseDate.getTime() + value * SECOND_MS);
    } else if (
      unit === "m" ||
      unit === "min" ||
      unit === "minute" ||
      unit === "minutes" ||
      unit === "menit"
    ) {
      targetDate = new Date(baseDate.getTime() + value * MINUTE_MS);
    } else if (unit === "h" || unit === "hour" || unit === "hours" || unit === "jam") {
      targetDate = new Date(baseDate.getTime() + value * HOUR_MS);
    } else if (unit === "w" || unit === "week" || unit === "weeks" || unit === "minggu") {
      targetDate = new Date(baseDate.getTime() + value * 7 * DAY_MS);
    } else {
      targetDate = new Date(baseDate.getTime() + value * DAY_MS);
    }
  }

  if (Number.isNaN(targetDate.getTime())) {
    throw new AppUserError("Waktu pengingat tidak valid.");
  }

  const maxFutureMs = 365 * DAY_MS;
  if (targetDate.getTime() - baseDate.getTime() > maxFutureMs) {
    throw new AppUserError("Waktu pengingat maksimal 365 hari ke depan.");
  }

  return targetDate;
}

function parseClockTime(baseDate: Date, clockText: string): Date | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clockText);
  if (!match) {
    return null;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const baseWib = getWibDateParts(baseDate);
  let date = createWibDate(baseWib.year, baseWib.month, baseWib.day, hour, minute);
  const targetWib = getWibDateParts(date);

  if (targetWib.hour !== hour || targetWib.minute !== minute) {
    throw new AppUserError("Jam pengingat tidak valid. Gunakan format 24 jam, contoh 21:30.");
  }

  if (date.getTime() <= baseDate.getTime()) {
    const tomorrowWib = getWibDateParts(new Date(date.getTime() + DAY_MS));
    date = createWibDate(tomorrowWib.year, tomorrowWib.month, tomorrowWib.day, hour, minute);
  }

  return date;
}

export function parseDateOnly(dateText: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText.trim());
  if (!match) {
    throw new AppUserError("Format tanggal tidak valid. Gunakan YYYY-MM-DD, contoh 2026-12-31.");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = createWibDate(year, month, day, 23, 59, 59, 999);
  const wibParts = getWibDateParts(date);

  if (wibParts.year !== year || wibParts.month !== month || wibParts.day !== day) {
    throw new AppUserError("Tanggal tidak valid.");
  }

  return date;
}

function parseDateTime(dateTimeText: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(dateTimeText);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] ? Number(match[4]) : 0;
  const minute = match[5] ? Number(match[5]) : 0;
  const date = createWibDate(year, month, day, hour, minute);
  const wibDate = getWibDateParts(date);

  if (
    wibDate.year !== year ||
    wibDate.month !== month ||
    wibDate.day !== day ||
    wibDate.hour !== hour ||
    wibDate.minute !== minute
  ) {
    throw new AppUserError("Tanggal atau jam pengingat tidak valid.");
  }

  return date;
}

interface WibDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function getWibDateParts(date: Date): WibDateParts {
  const wibDate = new Date(date.getTime() + WIB_OFFSET_MS);

  return {
    year: wibDate.getUTCFullYear(),
    month: wibDate.getUTCMonth() + 1,
    day: wibDate.getUTCDate(),
    hour: wibDate.getUTCHours(),
    minute: wibDate.getUTCMinutes(),
  };
}

function createWibDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
  ms = 0,
): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms) - WIB_OFFSET_MS);
}
