import type {
  AllTimeBossDamageEntry,
  DefeatedBossRecord,
  TopBossDamageResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./raidContext";

function formatWibDateTime(timestampMs: number): string {
  if (timestampMs <= 0) return "-";
  const parts = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(timestampMs));
  const pick = (t: string): string => parts.find((p) => p.type === t)?.value ?? "00";
  return `${pick("day")}/${pick("month")} ${pick("hour")}:${pick("minute")} WIB`;
}

export function formatAllTimeTopDamageMessage(
  allTime: AllTimeBossDamageEntry[],
): { text: string; mentions: string[] } {
  const mentions = allTime.map((r) => r.userJid);
  const text = [
    uiHeader("TOP DAMAGE ALL-TIME"),
    "Akumulasi permanen raid grup",
    "",
    ...allTime.map((r, idx) =>
      `${String(idx + 1)}. ${tagOf(r.userJid)}: *${r.totalDamage.toLocaleString("id-ID")} dmg* (${String(r.bossKills)} kill | ${String(r.bossMvpCount)} MVP)`,
    ),
    "",
    uiQuickNav([".topdamage riwayat", ".worldboss"]),
  ].join("\n");
  return { text, mentions };
}

export function formatWorldBossHistoryMessage(
  history: DefeatedBossRecord[],
): { text: string; mentions: string[] } {
  const mentionSet = new Set<string>();
  const lines = history.map((h, idx) => {
    const mvp = h.rankings[0];
    if (mvp) mentionSet.add(mvp.userJid);
    if (h.finisherJid) mentionSet.add(h.finisherJid);
    const statusLabel = h.outcome === "escaped" ? "KABUR" : "TUMBANG";
    const mvpText = mvp ? `${tagOf(mvp.userJid)} (${mvp.damage.toLocaleString("id-ID")})` : "Tanpa damage";
    const finisherText = h.finisherJid ? tagOf(h.finisherJid) : "-";
    return [
      `*${String(idx + 1)}. ${h.bossName}* [${statusLabel}]`,
      uiBullet(`Waktu: ${formatWibDateTime(h.defeatedAt)}`),
      uiBullet(`MVP: ${mvpText} | Finisher: ${finisherText}`),
    ].join("\n");
  });

  const text = [
    uiHeader("RIWAYAT WORLD BOSS", `${String(history.length)} terakhir`),
    "",
    ...lines,
    "",
    uiQuickNav([".topdamage all", ".worldboss"]),
  ].join("\n");

  return { text, mentions: Array.from(mentionSet) };
}

export function formatTopDamageLogMessage(
  log: TopBossDamageResult,
): { text: string; mentions: string[] } {
  const mentionSet = new Set<string>();
  const lines: string[] = [uiHeader("TOP DAMAGE WORLD BOSS")];

  if (log.source === "active" || log.source === "last") {
    const statusText =
      log.source === "active"
        ? "AKTIF"
        : log.outcome === "escaped"
          ? "TERAKHIR (KABUR)"
          : "TERAKHIR (TUMBANG)";
    lines.push(uiField("Boss", `*${log.bossName}*`));
    lines.push(uiField("Status", statusText));
    lines.push(uiField("HP", `${log.currentHp.toLocaleString("id-ID")} / ${log.maxHp.toLocaleString("id-ID")}`));
    if (log.activeBossPendingName) {
      lines.push(uiField("Baru", `*${log.activeBossPendingName}* (belum dipukul)`));
    }
    lines.push("", uiSection("Damage Raid Ini"));
    const rankSlice = log.rankings.slice(0, 10);
    for (const [idx, r] of rankSlice.entries()) {
      mentionSet.add(r.userJid);
      lines.push(
        uiBullet(`${String(idx + 1)}. ${tagOf(r.userJid)}: *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`),
      );
    }
  }

  if (log.allTimeTop.length > 0) {
    lines.push("", uiSection("Top All-Time Damage Grup"));
    const allSlice = log.allTimeTop.slice(0, 5);
    for (const [idx, r] of allSlice.entries()) {
      mentionSet.add(r.userJid);
      lines.push(
        uiBullet(`${String(idx + 1)}. ${tagOf(r.userJid)}: *${r.totalDamage.toLocaleString("id-ID")}* (${String(r.bossKills)}K/${String(r.bossMvpCount)}M)`),
      );
    }
  }

  lines.push("", uiQuickNav([".topdamage all", ".topdamage riwayat"]));
  return { text: lines.join("\n"), mentions: Array.from(mentionSet) };
}
