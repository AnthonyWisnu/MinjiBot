import { XP_EVENT_DEFAULT_DURATION_MS } from "./groupEconomy.constants";

export function parseXpEventDurationMs(raw: string | undefined): number | null {
  if (!raw) return XP_EVENT_DEFAULT_DURATION_MS;
  const cleaned = raw.trim().toLowerCase();
  const match = /^(\d+)(m|menit|min|j|jam|h|hr)?$/.exec(cleaned);
  if (!match) return null;
  const num = Number.parseInt(match[1] ?? "0", 10);
  if (!Number.isInteger(num) || num <= 0) return null;
  const unit = match[2] ?? "m";
  const ms =
    unit === "j" || unit === "jam" || unit === "h" || unit === "hr"
      ? num * 60 * 60 * 1000
      : num * 60 * 1000;
  return ms;
}

export function parseXpEventMultiplier(raw: string | undefined): number | null {
  if (!raw) return 2;
  const cleaned = raw.trim().toLowerCase().replace(/x$/i, "");
  if (cleaned === "2") return 2;
  return null;
}
