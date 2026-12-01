import type {
  AllTimeBossDamageEntry,
  DefeatedBossRecord,
  TopBossDamageResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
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
    "╭─〔 TOP DAMAGE ALL-TIME 〕─╮",
    "│ Akumulasi permanen raid grup",
    "╰──────────────────────────╯",
    "",
    ...allTime.map((r, idx) =>
      [
        `*${String(idx + 1)}.* ${tagOf(r.userJid)}`,
        `  └ *${r.totalDamage.toLocaleString("id-ID")} dmg* (${String(r.bossKills)} kill | ${String(r.bossMvpCount)} MVP)`,
      ].join("\n"),
    ),
    "",
    "*Lihat 5 Boss Terakhir:* `.topdamage riwayat`",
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
    const mvpText = mvp
      ? `${tagOf(mvp.userJid)} (${mvp.damage.toLocaleString("id-ID")})`
      : "Tanpa damage";
    return [
      `*${String(idx + 1)}. ${h.bossName}* [${statusLabel}]`,
      `  ├ Waktu : ${formatWibDateTime(h.defeatedAt)}`,
      `  ├ MVP   : ${mvpText}`,
      ...(h.finisherJid ? [`  └ Finish: ${tagOf(h.finisherJid)}`] : ["  └ Finish: -"]),
    ].join("\n");
  });

  const text = [
    "╭─〔 RIWAYAT 5 WORLD BOSS 〕─╮",
    `│ Tercatat ${String(history.length)} raid terakhir`,
    "╰───────────────────────────╯",
    "",
    ...lines,
    "",
    "*Peringkat Kumulatif:* `.topdamage all`",
  ].join("\n");

  return { text, mentions: Array.from(mentionSet) };
}

export function formatTopDamageLogMessage(
  log: TopBossDamageResult,
): { text: string; mentions: string[] } {
  const mentionSet = new Set<string>();
  const lines: string[] = ["╭─〔 TOP DAMAGE WORLD BOSS 〕─╮"];

  if (log.source === "active" || log.source === "last") {
    const statusText =
      log.source === "active"
        ? "AKTIF"
        : log.outcome === "escaped"
          ? "TERAKHIR - KABUR"
          : "TERAKHIR - TUMBANG";
    lines.push(`│ Boss   : *${log.bossName}*`);
    lines.push(`│ Status : ${statusText}`);
    lines.push(`│ HP     : ${log.currentHp.toLocaleString("id-ID")} / ${log.maxHp.toLocaleString("id-ID")}`);
    if (log.activeBossPendingName) {
      lines.push(`│ Baru   : *${log.activeBossPendingName}* (belum dipukul)`);
    }
    lines.push("╰────────────────────────────╯", "", "*Damage Raid Ini:*");
    const rankSlice = log.rankings.slice(0, 10);
    for (const [idx, r] of rankSlice.entries()) {
      mentionSet.add(r.userJid);
      const branch = idx === rankSlice.length - 1 ? "└" : "├";
      lines.push(
        `  ${branch} ${String(idx + 1)}. ${tagOf(r.userJid)} — *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`,
      );
    }
  } else {
    lines.push("╰────────────────────────────╯");
  }

  if (log.allTimeTop.length > 0) {
    lines.push("", "*Top All-Time Damage Grup:*");
    const allSlice = log.allTimeTop.slice(0, 5);
    for (const [idx, r] of allSlice.entries()) {
      mentionSet.add(r.userJid);
      const branch = idx === allSlice.length - 1 ? "└" : "├";
      lines.push(
        `  ${branch} ${String(idx + 1)}. ${tagOf(r.userJid)} — *${r.totalDamage.toLocaleString("id-ID")}* (${String(r.bossKills)}K/${String(r.bossMvpCount)}M)`,
      );
    }
  }

  lines.push("", "*Perintah Cepat:* `.topdamage all` | `.topdamage riwayat`");
  return { text: lines.join("\n"), mentions: Array.from(mentionSet) };
}
