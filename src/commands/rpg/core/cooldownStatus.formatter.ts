import type { CooldownSummary } from "../../../services/rpg/rpgEconomy.service";
import { formatRemainingDuration } from "../../../utils/currency";

function formatCooldownBadge(durationMs: number, durationLabel?: string): string {
  if (durationLabel) {
    return durationLabel;
  }
  return durationMs > 0 ? formatRemainingDuration(durationMs) : "Dinamis";
}

/** Memformat ringkasan status cooldown lengkap seluruh kategori RPG member. */
export function formatCooldownSummaryMessage(
  targetJid: string,
  summary: CooldownSummary,
): string {
  const activeCds = summary.entries.filter((e) => e.remainingMs > 0);
  const readyCds = summary.entries.filter((e) => e.remainingMs <= 0);
  const targetTag = `@${targetJid.split("@")[0] ?? targetJid}`;

  const headerLines = [
    "╭─〔 STATUS COOLDOWN LENGKAP 〕─╮",
    `│ Member   : ${targetTag}`,
    `│ Total    : *${String(summary.entries.length)}* fitur`,
    `│ Siap     : *${String(readyCds.length)}* fitur`,
    `│ Cooldown : *${String(activeCds.length)}* fitur`,
  ];

  if (summary.jailedRemainingMs > 0) {
    headerLines.push(
      `│ Penjara  : *${formatRemainingDuration(summary.jailedRemainingMs)}* (\`.bebaspenjara\`)`,
    );
  }
  if (summary.ugdRemainingMs > 0) {
    headerLines.push(
      `│ UGD      : *${formatRemainingDuration(summary.ugdRemainingMs)}* (\`.bebasugd\`)`,
    );
  }
  if (summary.expedition) {
    const expText = summary.expedition.ready
      ? `*${summary.expedition.petLabel}* siap \`.ekspedisipet klaim\`!`
      : `${summary.expedition.petLabel} (${formatRemainingDuration(summary.expedition.remainingMs)})`;
    headerLines.push(`│ Ekspedisi: ${expText}`);
  }
  if (summary.farmSummary) {
    const farmText =
      summary.farmSummary.readyCount > 0
        ? `*${String(summary.farmSummary.readyCount)}/${String(summary.farmSummary.plantedCount)}* petak siap panen!`
        : `Panen dalam *${formatRemainingDuration(summary.farmSummary.nextReadyRemainingMs)}*`;
    headerLines.push(`│ Ladang   : ${farmText}`);
  }
  headerLines.push("╰──────────────────────────────╯");

  const lines: string[] = [...headerLines];

  if (activeCds.length > 0) {
    lines.push("", `⏳ *Sedang Cooldown (${String(activeCds.length)}):*`);
    activeCds.forEach((entry, idx) => {
      const branch = idx === activeCds.length - 1 ? "└" : "├";
      const cdBadge = formatCooldownBadge(entry.durationMs, entry.durationLabel);
      lines.push(
        `  ${branch} \`${entry.label}\` : *${formatRemainingDuration(entry.remainingMs)}* _(CD ${cdBadge})_`,
      );
    });
  }

  if (readyCds.length > 0) {
    const categoryDefs: [CooldownSummary["entries"][number]["category"], string][] = [
      ["kerja", "Kerja & Bisnis"],
      ["klaim", "Klaim Berkala"],
      ["petualangan", "Petualangan & RPG"],
      ["kriminal", "Kriminal & PvP"],
      ["arena", "Arena, Sosial & AI"],
    ];

    lines.push("", `✅ *Siap Dipakai (${String(readyCds.length)}):*`);
    for (const [catKey, catTitle] of categoryDefs) {
      const items = readyCds.filter((e) => e.category === catKey);
      if (items.length === 0) continue;
      const formatted = items
        .map((e) => `\`${e.label}\` (${formatCooldownBadge(e.durationMs, e.durationLabel)})`)
        .join(", ");
      lines.push(`• *${catTitle}:* ${formatted}`);
    }
  }

  lines.push("", "_Tips: Ketik `.cooldown @member` untuk cek CD member lain._");
  return lines.join("\n");
}
