/**
 * Helper UI Mobile-First (aman layar 360dp WhatsApp):
 * - Bebas emoji, bebas emdash/endash, bebas bingkai ASCII, bebas spasi alignment titik dua.
 * - Menggunakan titik tengah (bullet) dan pembatas tipis agar tiap poin mudah dibaca.
 */

import { formatRupiah } from "./currency";

export const UI_DIVIDER = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";

const FAILURE_TEXT_PREFIXES: readonly RegExp[] = [
  /^\*\[\s*(?:GAGAL|FORMAT SALAH|CARA PAKAI|DITOLAK|AKSES DITOLAK|PERINGATAN|ERROR|SALDO BELUM CUKUP|LAYANAN SEDANG SIBUK|TUNGGU SEBENTAR)\b/i,
  /^\[(?:ERROR|WARNING)\]/i,
  /^Format(?: command)? salah\b/i,
  /^(?:Perintah|Fitur|Permainan|Game) ini hanya (?:bisa|dapat) digunakan\b/i,
  /^Kamu tidak (?:punya|memiliki) izin\b/i,
];

export function uiDivider(): string {
  return UI_DIVIDER;
}

export function uiHeader(title: string, subtitle?: string): string {
  const cleanTitle = title.trim().toUpperCase();
  const heading = subtitle ? `*[ ${cleanTitle} ]* (${subtitle.trim()})` : `*[ ${cleanTitle} ]*`;
  return `${heading}\n${UI_DIVIDER}`;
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
  return `• ${text}`;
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
  return `${UI_DIVIDER}\nPerintah: ${commands.join(" · ")}`;
}

export function uiError(reason: string, hint?: string, title = "GAGAL"): string {
  const lines = [uiHeader(title), reason.trim()];
  if (hint && hint.trim().length > 0) {
    lines.push(`Saran: ${hint.trim()}`);
  }
  return lines.join("\n");
}

export function uiUsage(
  title: string,
  format: string,
  examples: readonly string[] = [],
  note?: string,
): string {
  const lines = [uiHeader(`CARA PAKAI ${title}`), uiBoldField("Format", format.trim())];
  if (examples.length === 1 && examples[0]) {
    lines.push(uiField("Contoh", examples[0].trim()));
  } else if (examples.length > 1) {
    lines.push(uiSection("Contoh"));
    for (const example of examples) {
      if (example.trim().length > 0) {
        lines.push(uiBullet(example.trim()));
      }
    }
  }
  if (note && note.trim().length > 0) {
    lines.push(uiField("Catatan", note.trim()));
  }
  return lines.join("\n");
}

export function uiEmpty(
  title: string,
  message: string,
  nextCommands: readonly string[] = [],
): string {
  const lines = [uiHeader(title), message.trim()];
  if (nextCommands.length > 0) {
    lines.push(uiQuickNav(nextCommands));
  }
  return lines.join("\n");
}

export function uiNotice(title: string, message: string, hint?: string): string {
  const lines = [uiHeader(title), message.trim()];
  if (hint && hint.trim().length > 0) {
    lines.push(hint.trim());
  }
  return lines.join("\n");
}

export function uiMoneyShortfall(
  label: string,
  required: bigint,
  current: bigint,
  hint = "Tarik saldo bank lewat *.tarik <jumlah>* atau cari uang lewat *.kerja*.",
): string {
  const deficit = required > current ? required - current : 0n;
  const lines = [
    uiHeader("SALDO BELUM CUKUP"),
    `${label.trim()} tidak mencukupi.`,
    uiBoldField("Kebutuhan", formatRupiah(required)),
    uiField("Saldo Saat Ini", formatRupiah(current)),
    uiBoldField("Kurang", formatRupiah(deficit)),
  ];
  if (hint.trim().length > 0) {
    lines.push("", `Saran: ${hint.trim()}`);
  }
  return lines.join("\n");
}

export function uiCooldown(
  actionLabel: string,
  remainingText: string,
  hint?: string,
): string {
  const lines = [
    uiHeader("TUNGGU SEBENTAR"),
    `${actionLabel.trim()} masih dalam masa tunggu.`,
    uiBoldField("Sisa Waktu", remainingText.trim()),
  ];
  if (hint && hint.trim().length > 0) {
    lines.push("", hint.trim());
  }
  return lines.join("\n");
}

export function uiBalanceBlock(
  items: readonly { label: string; value: string }[],
  sectionTitle = "Saldo Saat Ini",
): string {
  const lines = [uiSection(sectionTitle)];
  for (const item of items) {
    lines.push(uiBullet(uiBoldField(item.label, item.value)));
  }
  return lines.join("\n");
}

export function uiLimitSafeNotice(reason?: string, hint?: string): string {
  if (!reason || reason.trim().length === 0) {
    return "Limit kamu tidak terpotong.";
  }
  const lines = [
    uiHeader("PROSES BELUM BERHASIL"),
    reason.trim(),
    "Limit kamu tidak terpotong.",
  ];
  if (hint && hint.trim().length > 0) {
    lines.push("", hint.trim());
  }
  return lines.join("\n");
}

export function isFailureReplyText(text: string): boolean {
  const trimmed = text.trim();
  return FAILURE_TEXT_PREFIXES.some((pattern) => pattern.test(trimmed));
}
