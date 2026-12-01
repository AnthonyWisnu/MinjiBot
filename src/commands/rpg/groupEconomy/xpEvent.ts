import {
  groupEconomyControlService,
  parseXpEventDurationMs,
  parseXpEventMultiplier,
  XP_EVENT_DEFAULT_DURATION_MS,
} from "../../../services/rpg/groupEconomyControl.service";
import type { CommandContext } from "../../../types/command";
import { formatRemainingDuration } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf, canManageGroupEconomyControl } from "./groupEconomyContext";

// ==================== 3. HAPPY HOUR DOUBLE XP (.eventxp) ====================

export async function handleEventXp(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const arg0 = (context.args[0] ?? "").trim().toLowerCase();
  const arg1 = (context.args[1] ?? "").trim().toLowerCase();

  try {
    if (!arg0 || arg0 === "status" || arg0 === "cek" || arg0 === "info") {
      const active = await groupEconomyControlService.getXpEventStatus(context.chatJid);
      if (!active) {
        await context.reply(
          [
            "*── [ EVENT XP GRUP ] ──*",
            "Status : Tidak ada Event XP yang aktif saat ini.",
            "",
            "Admin Grup / Owner dapat memulai Happy Hour XP:",
            "• *.eventxp 1j*       (2x XP selama 1 jam)",
            "• *.eventxp 30m 2x*   (2x XP selama 30 menit)",
            "• *.eventxp off*      (hentikan event lebih awal)",
          ].join("\n"),
        );
        return;
      }

      const remaining = Math.max(0, active.endsAt - Date.now());
      await context.reply(
        [
          "*── [ HAPPY HOUR XP AKTIF! ] ──*",
          `Event   : *${active.label}*`,
          `Pengali : *${String(active.multiplier)}x XP* (Game, Kuis, Daily, RPG, Boss & Ekspedisi!)`,
          `Sisa    : *${formatRemainingDuration(remaining)}*`,
          ...(active.startedByJid ? [`Host    : ${tagOf(active.startedByJid)}`] : []),
          "",
          "Ayo main game, kerja RPG, & serang World Boss mumpung XP berlipat!",
        ].join("\n"),
        { mentions: active.startedByJid ? [active.startedByJid] : [] },
      );
      return;
    }

    const allowed = await canManageGroupEconomyControl(context);
    if (!allowed) {
      await context.reply(
        "Hanya Admin Grup, Tenant Admin, atau Owner yang dapat menyalakan atau mematikan *.eventxp*.",
      );
      return;
    }

    if (arg0 === "off" || arg0 === "stop" || arg0 === "mati" || arg0 === "hapus") {
      await groupEconomyControlService.stopXpEvent(context.chatJid);
      await context.reply("Event XP manual dihentikan. Festival akhir pekan tetap mengikuti jadwal WIB.");
      return;
    }

    const sender = await resolveSender(context);
    let durationMs: number | null = XP_EVENT_DEFAULT_DURATION_MS;
    let multiplier: number | null = 2;

    if (arg0 === "on" || arg0 === "mulai" || arg0 === "start") {
      durationMs = arg1 ? parseXpEventDurationMs(arg1) : XP_EVENT_DEFAULT_DURATION_MS;
      multiplier = context.args[2] ? parseXpEventMultiplier(context.args[2]) : 2;
    } else if (/^[23]x?$/i.test(arg0)) {
      multiplier = parseXpEventMultiplier(arg0);
      durationMs = arg1 ? parseXpEventDurationMs(arg1) : XP_EVENT_DEFAULT_DURATION_MS;
    } else {
      durationMs = parseXpEventDurationMs(arg0);
      multiplier = arg1 ? parseXpEventMultiplier(arg1) : 2;
    }

    if (durationMs === null || multiplier === null) {
      await context.reply(
        "Format salah.\nContoh:\n• *.eventxp 1j* (2x XP, 1 jam)\n• *.eventxp 45m 2x*\n• *.eventxp off*",
      );
      return;
    }

    const started = await groupEconomyControlService.startXpEvent(
      context.chatJid,
      sender,
      durationMs,
      multiplier,
    );
    await context.reply(
      [
        "*── [ HAPPY HOUR XP DIMULAI!! ] ──*",
        `Event   : *${started.label}*`,
        `Pengali : *${String(started.multiplier)}x XP* aktif otomatis di seluruh grup!`,
        "Biaya kas grup Rp 5.000.000. Aktivasi berikutnya tersedia setelah 24 jam.",
        `Durasi  : *${formatRemainingDuration(durationMs)}*`,
        `Host    : ${tagOf(sender)}`,
        "",
        "Berlaku pada Kuis, Game, Daily, Slot, RPG Kerja, Boss Raid, & Ekspedisi Pet!",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengatur Event XP grup."));
  }
}
