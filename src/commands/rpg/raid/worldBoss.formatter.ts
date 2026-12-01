import type {
  ActiveWorldBoss,
  DefeatedBossRecord,
  WorldBossAttackResult,
  WorldBossInspectResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./raidContext";

export interface WorldBossStatusSnapshot {
  active: ActiveWorldBoss | null;
  topDamagers: { userJid: string; damage: number; sharePercent: number }[];
  remainingMs: number;
  respawnRemainingMs: number;
  lastDefeated: DefeatedBossRecord | null;
  history: DefeatedBossRecord[];
}

function renderHpBar(current: number, max: number): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const filled = Math.round(ratio * 10);
  return `[${"#".repeat(filled)}${"-".repeat(10 - filled)}] ${String(Math.round(ratio * 100))}%`;
}

export function formatWorldBossInspectMessage(
  res: WorldBossInspectResult,
): { text: string; mentions: string[] } {
  const topSlice = res.topDamagers.slice(0, 5);
  const topLines =
    topSlice.length > 0
      ? [
          "",
          "*Top Damage Sementara:*",
          ...topSlice.map((r, idx) => {
            const branch = idx === topSlice.length - 1 ? "└" : "├";
            return `  ${branch} ${String(idx + 1)}. ${tagOf(r.userJid)} — *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`;
          }),
        ]
      : ["", "_Belum ada serangan. Jadilah yang pertama memukul boss!_"];

  const mentions = topSlice.map((r) => r.userJid);
  const text = [
    res.spawned ? "╭─〔 WORLD BOSS MUNCUL! 〕─╮" : "╭─〔 WORLD BOSS AKTIF 〕─╮",
    `│ Boss  : *${res.boss.spec.name}*`,
    `│ Gelar : ${res.boss.spec.title}`,
    `│ HP    : ${res.boss.currentHp.toLocaleString("id-ID")} / ${res.boss.spec.maxHp.toLocaleString("id-ID")}`,
    `│ Bar   : ${renderHpBar(res.boss.currentHp, res.boss.spec.maxHp)}`,
    `│ Pool  : *${formatCompactRupiah(res.boss.spec.rewardPool)}* + ${res.boss.spec.crateDrop.toUpperCase()}`,
    `│ Sisa  : ${formatRemainingDuration(res.remainingMs)}`,
    res.spawned ? "╰─────────────────────────╯" : "╰───────────────────────╯",
    ...topLines,
    "",
    "*Perintah Cepat:*",
    "• `.serangboss` | `.statusboss` | `.topdamage`",
  ].join("\n");

  return { text, mentions };
}

export function formatWorldBossHitText(res: WorldBossAttackResult): string {
  return [
    res.autoSpawned
      ? "*── [ WORLD BOSS MUNCUL & DISERANG! ] ──*"
      : res.isCrit
        ? "*── [ SERANGAN CRITICAL BOSS! ] ──*"
        : "*── [ SERANGAN WORLD BOSS ] ──*",
    `Target   : *${res.bossName}*`,
    `Damage   : *-${res.damageDealt.toLocaleString("id-ID")} HP*${res.isCrit ? " (CRIT!)" : ""}`,
    `Sisa HP  : ${res.bossHpAfter.toLocaleString("id-ID")} / ${res.bossMaxHp.toLocaleString("id-ID")}`,
    `Bar HP   : ${renderHpBar(res.bossHpAfter, res.bossMaxHp)}`,
    `HP Kamu  : ${String(res.hpAfter)}/100 (-${String(res.hpLost)} serangan balik)`,
    `Bonus Hit: +${formatRupiah(res.hitMoneyGained)} & +${String(res.participationXp)} XP (dicatat ke All-Time Damage!)`,
    "",
    "Ajak teman grup ketik *.serangboss* | Cek rekor: *.topdamage [all|riwayat]*",
  ].join("\n");
}

export function formatWorldBossDefeatedMessage(
  senderJid: string,
  res: WorldBossAttackResult,
): { caption: string; mentions: string[]; mvpUserJid: string } {
  const mvp = res.distributions[0];
  const distLines = res.distributions.slice(0, 8).map((d, idx) => {
    const badge = d.isMvp ? " [MVP]" : d.isFinisher ? " [FINISHER]" : "";
    return `${String(idx + 1)}. ${tagOf(d.userJid)}${badge} (${String(d.sharePercent)}%) -> *+${formatCompactRupiah(d.moneyGained)}*, +${String(d.xpGained)} XP${d.crateGained ? `, +1 ${d.crateGained}` : ""}`;
  });
  const mentions = res.distributions.slice(0, 8).map((d) => d.userJid);

  const caption = [
    "*── [ WORLD BOSS TUMBANG!! ] ──*",
    `Boss     : *${res.bossName}* telah dikalahkan!`,
    `Finisher : ${tagOf(senderJid)} (-${res.damageDealt.toLocaleString("id-ID")} dmg)`,
    `Total    : *${formatRupiah(res.totalPoolPaid)}* dibagikan ke ${String(res.distributions.length)} pejuang!`,
    "",
    "*Pembagian Hadiah Raid:*",
    ...distLines,
  ].join("\n");

  return { caption, mentions, mvpUserJid: mvp?.userJid ?? senderJid };
}

export function formatWorldBossStatusMessage(
  status: WorldBossStatusSnapshot,
): { mode: "message"; text: string; mentions: string[] } | { mode: "reply"; text: string } {
  if (status.active) {
    const b = status.active;
    const top3 = status.topDamagers.slice(0, 3);
    const mentions = top3.map((r) => r.userJid);
    return {
      mode: "message",
      mentions,
      text: [
        "╭─〔 STATUS WORLD BOSS 〕─╮",
        `│ Boss : *${b.spec.name}*`,
        `│ HP   : ${b.currentHp.toLocaleString("id-ID")} / ${b.spec.maxHp.toLocaleString("id-ID")}`,
        `│ Bar  : ${renderHpBar(b.currentHp, b.spec.maxHp)}`,
        `│ Hit  : ${String(b.hitsCount)}x (${String(b.damageByUser.size)} pemain)`,
        `│ Pool : *${formatCompactRupiah(b.spec.rewardPool)}*`,
        `│ Sisa : ${formatRemainingDuration(status.remainingMs)}`,
        "╰────────────────────────╯",
        ...(top3.length > 0
          ? [
              "",
              "*Top 3 Damage:*",
              ...top3.map((r, i) => {
                const branch = i === top3.length - 1 ? "└" : "├";
                return `  ${branch} ${String(i + 1)}. ${tagOf(r.userJid)} — *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`;
              }),
            ]
          : []),
        "",
        "*Perintah Cepat:* `.serangboss` | `.topdamage`",
      ].join("\n"),
    };
  }

  if (status.respawnRemainingMs > 0) {
    return {
      mode: "reply",
      text: [
        "╭─〔 STATUS WORLD BOSS 〕─╮",
        "│ Status  : Sedang Respawn",
        ...(status.lastDefeated
          ? [
              `│ Terakhir: *${status.lastDefeated.bossName}* (${status.lastDefeated.outcome === "escaped" ? "Kabur" : "Tumbang"})`,
            ]
          : []),
        `│ Respawn : *${formatRemainingDuration(status.respawnRemainingMs)}*`,
        "╰────────────────────────╯",
        "",
        "*Cek Rekor:* `.topdamage` | `.topdamage all` | `.topdamage riwayat`",
      ].join("\n"),
    };
  }

  return {
    mode: "reply",
    text: "Belum ada World Boss yang aktif. Langsung ketik *.serangboss* (auto-spawn) atau *.worldboss*!",
  };
}
