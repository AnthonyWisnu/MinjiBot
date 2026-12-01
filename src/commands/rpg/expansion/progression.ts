import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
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
        `*${String(idx + 1)}. ${status} ${item.spec.title}*`,
        `  ├ Tugas  : ${item.spec.description}`,
        `  └ Hadiah : ${formatCompactRupiah(item.spec.rewardMoney)} + ${String(item.spec.rewardLimit)} Limit + ${String(item.spec.rewardXp)} XP`,
      ].join("\n");
    });

    const footer =
      overview.claimableCount > 0
        ? `Ada *${String(overview.claimableCount)} misi* siap diklaim! Ketik \`.klaimmisi\`.`
        : "Selesaikan misi lalu ketik `.klaimmisi`(reset 00:00 WIB).";

    await context.reply(
      [
        "╭─〔 MISI HARIAN 〕─╮",
        `│ Pemain : ${tagOf(sender)}`,
        `│ Tanggal: ${overview.dateKey} WIB`,
        `│ Siap   : *${String(overview.claimableCount)}* / ${String(overview.items.length)} misi`,
        "╰──────────────────╯",
        "",
        ...lines,
        "",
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
    const titles = result.claimedQuests.map((q) => `- ${q.title}`);

    await context.reply(
      [
        "*── [ KLAIM MISI BERHASIL ] ──*",
        `Pemain : ${tagOf(sender)}`,
        "",
        "*Misi Diklaim:*",
        ...titles,
        "",
        `*Total Hadiah:*`,
        `- Uang  : +${formatRupiah(result.totalMoney)}`,
        `- Limit : +${String(result.totalLimit)}`,
        `- XP    : +${String(result.totalXp)}`,
        "",
        `Dompet : ${formatRupiah(result.currentMoney)}`,
        `Limit  : ${String(result.currentLimit)}`,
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
      "╭─〔 LENCANA & ACHIEVEMENT 〕─╮",
      `│ Pemain  : ${tagOf(sender)}`,
      `│ Terbuka : *${String(res.unlocked.length)} / ${String(total)}* lencana`,
      "╰────────────────────────────╯",
    ];

    if (res.newlyUnlocked.length > 0) {
      lines.push(
        "",
        `*BARU TERBUKA (+${formatCompactRupiah(res.bonusMoney)} | +${String(res.bonusLimit)} Lmt | +${String(res.bonusXp)} XP):*`,
        ...res.newlyUnlocked.map((a, idx) => {
          const branch = idx === res.newlyUnlocked.length - 1 ? "└" : "├";
          return `  ${branch} ${a.badge} *${a.title}*`;
        }),
      );
    }

    if (res.unlocked.length > 0) {
      lines.push(
        "",
        "*Sudah Dimiliki:*",
        ...res.unlocked.map((a, idx) => {
          const branch = idx === res.unlocked.length - 1 ? "└" : "├";
          return `  ${branch} ${a.badge} ${a.title}`;
        }),
      );
    }

    if (res.locked.length > 0) {
      const nextSlice = res.locked.slice(0, 5);
      lines.push(
        "",
        "*Target Berikutnya:*",
        ...nextSlice.map((a, idx) => {
          const branch = idx === nextSlice.length - 1 ? "└" : "├";
          return `  ${branch} *${a.title}*, ${a.requirement}`;
        }),
      );
    }

    await context.reply(lines.join("\n"), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat lencana."));
  }
}
