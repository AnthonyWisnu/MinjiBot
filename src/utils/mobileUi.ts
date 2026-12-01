/**
 * Helper UI Mobile-First (aman layar 360dp WhatsApp):
 * - Bebas emoji, bebas emdash/endash, bebas bingkai ASCII, bebas spasi alignment titik dua.
 */

export function uiHeader(title: string, subtitle?: string): string {
  const cleanTitle = title.trim().toUpperCase();
  return subtitle ? `*[ ${cleanTitle} ]* (${subtitle.trim()})` : `*[ ${cleanTitle} ]*`;
}

export function uiSection(title: string): string {
  return `*${title.trim()}:*`;
}

export function uiField(label: string, value: string): string {
  return `${label.trim()}: ${value}`;
}

export function uiBoldField(label: string, value: string): string {
  return `${label.trim()}: *${value}*`;
}

export function uiBullet(text: string): string {
  return `- ${text}`;
}

export function uiBar(current: number, max: number, width = 10): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const filled = Math.round(ratio * width);
  const pct = Math.round(ratio * 100);
  return `[${"#".repeat(filled)}${"-".repeat(Math.max(0, width - filled))}] ${String(pct)}%`;
}

export function uiLockBadge(unlocked: boolean, requirementLabel: string): string {
  return unlocked ? "[TERBUKA]" : `[KUNCI: ${requirementLabel}]`;
}

export function uiQuickNav(commands: readonly string[]): string {
  return `Perintah: ${commands.join(" | ")}`;
}
