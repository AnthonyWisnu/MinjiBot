import type { CooldownEntry, CooldownSummary } from "../../../services/rpg/rpgEconomy.service";
import { formatRemainingDuration } from "../../../utils/currency";
import { uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";

export type CooldownViewMode = "default" | "locked" | "all";

function formatCooldownBadge(durationMs: number, durationLabel?: string): string {
  if (durationLabel) return durationLabel;
  return durationMs > 0 ? formatRemainingDuration(durationMs) : "Dinamis";
}

function formatReadyCategoryItems(items: CooldownEntry[], summarizeBosses: boolean): string {
  if (!summarizeBosses) {
    return items
      .map((e) => `\`${e.label}\` (${formatCooldownBadge(e.durationMs, e.durationLabel)})`)
      .join(" · ");
  }
  const bossItems = items.filter((e) => e.key.startsWith("fight_"));
  const regularItems = items.filter((e) => !e.key.startsWith("fight_"));
  const parts = regularItems.map(
    (e) => `\`${e.label}\` (${formatCooldownBadge(e.durationMs, e.durationLabel)})`,
  );
  if (bossItems.length > 0) {
    parts.push(`*Solo Boss* (${String(bossItems.length)} siap via .fight)`);
  }
  return parts.join(" · ");
}

/** Memformat ringkasan status cooldown RPG member yang ramah layar HP 360dp. */
export function formatCooldownSummaryMessage(
  targetJid: string,
  summary: CooldownSummary,
  mode: CooldownViewMode = "default",
): string {
  const isVisible = (e: CooldownEntry) =>
    mode === "all" || e.remainingMs > 0 || (e.unlocked !== false && e.relevant !== false);
  const visibleEntries = summary.entries.filter(isVisible);
  const lockedEntries = summary.entries.filter((e) => e.unlocked === false || e.relevant === false);
  const targetTag = `@${targetJid.split("@")[0] ?? targetJid}`;

  if (mode === "locked") {
    const lines = [
      uiHeader("FITUR BELUM TERBUKA / BELUM DIMILIKI"),
      uiField("Member", targetTag),
      uiField("Level", `Lv.${String(summary.playerLevel ?? 1)}`),
      "",
      ...(lockedEntries.length > 0
        ? lockedEntries.map((e) => uiBullet(`\`${e.label}\` (${e.lockReason ?? "Terkunci"})`))
        : [uiBullet("Semua fitur RPG di akun ini sudah terbuka atau aktif.")]),
      "",
      uiQuickNav([".cd", ".cd all", ".menu rpg"]),
    ];
    return lines.join("\n");
  }

  const activeCds = visibleEntries.filter((e) => e.remainingMs > 0);
  const readyCds = visibleEntries.filter((e) => e.remainingMs <= 0);
  const totalBossesUnlocked = visibleEntries.filter((e) => e.key.startsWith("fight_")).length;
  const readyBossCount = readyCds.filter((e) => e.key.startsWith("fight_")).length;

  const lines: string[] = [
    uiHeader("STATUS COOLDOWN LENGKAP"),
    `${uiField("Member", targetTag)} · Lv.${String(summary.playerLevel ?? 1)}`,
    `Terbuka: *${String(visibleEntries.length)}* · Siap: *${String(readyCds.length)}* · CD: *${String(activeCds.length)}* · Terkunci: *${String(lockedEntries.length)}*`,
  ];

  const conditionLines: string[] = [];
  if (summary.jailedRemainingMs > 0) {
    conditionLines.push(uiBullet(uiField("Penjara", `*${formatRemainingDuration(summary.jailedRemainingMs)}* (.bebaspenjara)`)));
  }
  if (summary.ugdRemainingMs > 0) {
    conditionLines.push(uiBullet(uiField("UGD", `*${formatRemainingDuration(summary.ugdRemainingMs)}* (.bebasugd)`)));
  }
  if (summary.expedition) {
    const expText = summary.expedition.ready
      ? `*${summary.expedition.petLabel}* siap .ekspedisipet klaim`
      : `${summary.expedition.petLabel} (${formatRemainingDuration(summary.expedition.remainingMs)})`;
    conditionLines.push(uiBullet(uiField("Ekspedisi", expText)));
  }
  if (summary.farmSummary) {
    const farmText =
      summary.farmSummary.readyCount > 0
        ? `*${String(summary.farmSummary.readyCount)}/${String(summary.farmSummary.plantedCount)}* petak siap panen`
        : `Panen dalam *${formatRemainingDuration(summary.farmSummary.nextReadyRemainingMs)}*`;
    conditionLines.push(uiBullet(uiField("Ladang", farmText)));
  }
  if (totalBossesUnlocked > 0) {
    conditionLines.push(uiBullet(uiField("Solo Boss", `${String(readyBossCount)}/${String(totalBossesUnlocked)} siap (.fight)`)));
  }
  if (conditionLines.length > 0) {
    lines.push(uiDivider(), ...conditionLines);
  }

  if (activeCds.length > 0) {
    lines.push(uiDivider(), uiSection(`Sedang Cooldown (${String(activeCds.length)})`));
    for (const entry of activeCds) {
      const cdBadge = formatCooldownBadge(entry.durationMs, entry.durationLabel);
      lines.push(
        uiBullet(`\`${entry.label}\`: *${formatRemainingDuration(entry.remainingMs)}* _(CD ${cdBadge})_`),
      );
    }
  }

  if (readyCds.length > 0) {
    const categoryDefs: [CooldownEntry["category"], string][] = [
      ["kerja", "Kerja & Bisnis"],
      ["klaim", "Klaim Berkala"],
      ["petualangan", "Petualangan & RPG"],
      ["kriminal", "Kriminal & PvP"],
      ["arena", "Arena, Sosial & AI"],
    ];

    lines.push(uiDivider(), uiSection(`Siap Dipakai (${String(readyCds.length)})`));
    const catBlocks: string[] = [];
    for (const [catKey, catTitle] of categoryDefs) {
      const items = readyCds.filter((e) => e.category === catKey);
      if (items.length === 0) continue;
      catBlocks.push(`${uiBullet(`*${catTitle}*`)}\n  ${formatReadyCategoryItems(items, mode === "default")}`);
    }
    lines.push(catBlocks.join("\n\n"));
  }

  lines.push(uiQuickNav([".cd terkunci", ".cd all", ".cd @member"]));
  return lines.join("\n");
}
