import type {
  ActiveWorldBoss,
  DefeatedBossRecord,
  WorldBossAttackResult,
  WorldBossInspectResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { uiBar, uiBoldField, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./raidContext";

export interface WorldBossStatusSnapshot {
  active: ActiveWorldBoss | null;
  topDamagers: { userJid: string; damage: number; sharePercent: number }[];
  remainingMs: number;
  respawnRemainingMs: number;
  lastDefeated: DefeatedBossRecord | null;
  history: DefeatedBossRecord[];
}

export function formatWorldBossInspectMessage(
  res: WorldBossInspectResult,
): { text: string; mentions: string[] } {
  const topSlice = res.topDamagers.slice(0, 5);
  const topLines =
    topSlice.length > 0
      ? [
          "",
          uiSection("Top Damage Sementara"),
          ...topSlice.map(
            (r, idx) =>
              `${String(idx + 1)}. ${tagOf(r.userJid)}: *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`,
          ),
        ]
      : ["", "_Belum ada serangan. Jadilah yang pertama memukul boss._"];

  const durationLine =
    res.remainingMs > 0 ? formatRemainingDuration(res.remainingMs) : "Aktif hingga tumbang (maks 10 hit/hari WIB)";
  const mentions = topSlice.map((r) => r.userJid);
  const text = [
    uiHeader(res.spawned ? "WORLD BOSS MUNCUL" : "WORLD BOSS AKTIF"),
    uiBoldField("Boss", res.boss.spec.name),
    uiField("Gelar", res.boss.spec.title),
    uiField("HP", `${res.boss.currentHp.toLocaleString("id-ID")} / ${res.boss.spec.maxHp.toLocaleString("id-ID")}`),
    uiField("Bar", uiBar(res.boss.currentHp, res.boss.spec.maxHp)),
    uiField("Pool", `*${formatCompactRupiah(res.boss.spec.rewardPool)}* + ${res.boss.spec.crateDrop.toUpperCase()}`),
    uiField("Batas Waktu", durationLine),
    ...topLines,
    "",
    uiQuickNav([".serangboss", ".statusboss", ".topdamage"]),
  ].join("\n");

  return { text, mentions };
}

export function formatWorldBossHitText(res: WorldBossAttackResult): string {
  const title = res.autoSpawned
    ? "WORLD BOSS MUNCUL & DISERANG"
    : res.isCrit
      ? "SERANGAN CRITICAL BOSS"
      : "SERANGAN WORLD BOSS";
  return [
    uiHeader(title),
    uiBoldField("Target", res.bossName),
    uiBoldField("Damage", `-${res.damageDealt.toLocaleString("id-ID")} HP${res.isCrit ? " (CRIT)" : ""}`),
    uiField("Sisa HP", `${res.bossHpAfter.toLocaleString("id-ID")} / ${res.bossMaxHp.toLocaleString("id-ID")}`),
    uiField("Bar HP", uiBar(res.bossHpAfter, res.bossMaxHp)),
    uiField("HP Kamu", `${String(res.hpAfter)}/100 (-${String(res.hpLost)} serangan balik)`),
    uiField("Bonus Hit", `+${formatRupiah(res.hitMoneyGained)} & +${String(res.participationXp)} XP`),
    "",
    uiQuickNav([".serangboss", ".statusboss", ".topdamage [all|riwayat]"]),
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
    uiHeader("WORLD BOSS TUMBANG"),
    uiBoldField("Boss", `${res.bossName} berhasil dikalahkan`),
    uiField("Finisher", `${tagOf(senderJid)} (-${res.damageDealt.toLocaleString("id-ID")} dmg)`),
    uiField("Total Pool", `*${formatRupiah(res.totalPoolPaid)}* (${String(res.distributions.length)} pejuang)`),
    "",
    uiSection("Pembagian Hadiah Raid"),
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
    const durationLine =
      status.remainingMs > 0 ? formatRemainingDuration(status.remainingMs) : "Aktif hingga tumbang";
    return {
      mode: "message",
      mentions,
      text: [
        uiHeader("STATUS WORLD BOSS"),
        uiBoldField("Boss", b.spec.name),
        uiField("HP", `${b.currentHp.toLocaleString("id-ID")} / ${b.spec.maxHp.toLocaleString("id-ID")}`),
        uiField("Bar", uiBar(b.currentHp, b.spec.maxHp)),
        uiField("Hit", `${String(b.hitsCount)}x (${String(b.damageByUser.size)} pemain)`),
        uiBoldField("Pool", formatCompactRupiah(b.spec.rewardPool)),
        uiField("Status", durationLine),
        ...(top3.length > 0
          ? [
              "",
              uiSection("Top 3 Damage"),
              ...top3.map(
                (r, i) =>
                  `${String(i + 1)}. ${tagOf(r.userJid)}: *${r.damage.toLocaleString("id-ID")}* (${String(r.sharePercent)}%)`,
              ),
            ]
          : []),
        "",
        uiQuickNav([".serangboss", ".topdamage"]),
      ].join("\n"),
    };
  }

  if (status.respawnRemainingMs > 0) {
    return {
      mode: "reply",
      text: [
        uiHeader("STATUS WORLD BOSS"),
        uiField("Status", "Sedang Respawn"),
        ...(status.lastDefeated
          ? [
              uiField(
                "Terakhir",
                `*${status.lastDefeated.bossName}* (${status.lastDefeated.outcome === "escaped" ? "Kabur" : "Tumbang"})`,
              ),
            ]
          : []),
        uiBoldField("Respawn", formatRemainingDuration(status.respawnRemainingMs)),
        "",
        uiQuickNav([".topdamage", ".topdamage all", ".topdamage riwayat"]),
      ].join("\n"),
    };
  }

  return {
    mode: "reply",
    text: "Belum ada World Boss yang aktif. Ketik .serangboss (auto-spawn) atau .worldboss.",
  };
}
