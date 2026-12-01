import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

export async function handleMisi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const overview = await rpgExpansionService.getDailyQuests(context.chatJid, sender);
    const lines = overview.items.map((item, idx) => {
      const status = item.claimed ? "[DIKLAIM]" : item.completed ? "[SIAP]" : "[BELUM]";
      return [
        `• *${String(idx + 1)}. ${status} ${item.spec.title}*`,
        `  • Tugas: ${item.spec.description}`,
        `  • Hadiah: ${formatCompactRupiah(item.spec.rewardMoney)} + ${String(item.spec.rewardLimit)} Limit + ${String(item.spec.rewardXp)} XP`,
      ].join("\n");
    });

    const footer =
      overview.claimableCount > 0
        ? `Ada *${String(overview.claimableCount)} misi* siap diklaim. Ketik .klaimmisi.`
        : "Selesaikan misi lalu ketik .klaimmisi (reset 00:00 WIB).";

    await context.reply(
      [
        uiHeader("MISI HARIAN"),
        uiField("Pemain", tagOf(sender)),
        uiField("Tanggal", `${overview.dateKey} WIB`),
        uiBoldField("Siap", `${String(overview.claimableCount)} / ${String(overview.items.length)} misi`),
        uiDivider(),
        lines.join("\n\n"),
        uiDivider(),
        footer,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat misi harian."));
  }
}

export async function handleKlaimMisi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const result = await rpgExpansionService.claimDailyQuests(context.chatJid, sender);
    const titles = result.claimedQuests.map((q) => uiBullet(q.title));

    await context.reply(
      [
        uiHeader("KLAIM MISI BERHASIL"),
        uiField("Pemain", tagOf(sender)),
        "",
        uiSection("Misi Diklaim"),
        ...titles,
        "",
        uiSection("Total Hadiah"),
        uiBullet(`Uang: +${formatRupiah(result.totalMoney)}`),
        uiBullet(`Limit: +${String(result.totalLimit)}`),
        uiBullet(`XP: +${String(result.totalXp)}`),
        "",
        uiField("Dompet", formatRupiah(result.currentMoney)),
        uiField("Limit", String(result.currentLimit)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengklaim misi harian."));
  }
}

export async function handleAchievement(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.getAchievements(context.chatJid, sender);
    const total = res.unlocked.length + res.locked.length;

    const lines: string[] = [
      uiHeader("LENCANA & ACHIEVEMENT"),
      uiField("Pemain", tagOf(sender)),
      uiBoldField("Terbuka", `${String(res.unlocked.length)} / ${String(total)} lencana`),
    ];

    if (res.newlyUnlocked.length > 0) {
      lines.push(
        "",
        uiSection(`BARU TERBUKA (+${formatCompactRupiah(res.bonusMoney)} | +${String(res.bonusLimit)} Lmt | +${String(res.bonusXp)} XP)`),
        ...res.newlyUnlocked.map((a) => uiBullet(`${a.badge} *${a.title}*`)),
      );
    }

    if (res.unlocked.length > 0) {
      lines.push(
        "",
        uiSection("Sudah Dimiliki"),
        ...res.unlocked.map((a) => uiBullet(`${a.badge} ${a.title}`)),
      );
    }

    if (res.locked.length > 0) {
      const nextSlice = res.locked.slice(0, 5);
      lines.push(
        "",
        uiSection("Target Berikutnya"),
        ...nextSlice.map((a) => uiBullet(`*${a.title}*: ${a.requirement}`)),
      );
    }

    lines.push("", uiQuickNav([".misi", ".profile"]));
    await context.reply(lines.join("\n"), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat lencana."));
  }
}
