import { roleGuard } from "../../../guards/roleGuard";
import {
  groupEconomyControlService,
  parseXpEventDurationMs,
  parseXpEventMultiplier,
  XP_EVENT_DEFAULT_DURATION_MS,
} from "../../../services/rpg/groupEconomyControl.service";
import type { CommandContext } from "../../../types/command";
import { formatRemainingDuration } from "../../../utils/currency";
import { getIdentityCandidateJids } from "../../../utils/jid";
import { uiBullet, uiField, uiHeader, uiSection, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./groupEconomyContext";

function isSuperOwnerContext(context: CommandContext): boolean {
  if (context.role === "SUPER_OWNER") return true;
  return getIdentityCandidateJids(context.senderUserJid, context.senderAltJids).some((jid) =>
    roleGuard.isSuperOwner(jid),
  );
}

export async function handleEventXp(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const arg0 = (context.args[0] ?? "").trim().toLowerCase();
  const arg1 = (context.args[1] ?? "").trim().toLowerCase();

  try {
    if (!arg0 || arg0 === "status" || arg0 === "cek" || arg0 === "info") {
      const active = await groupEconomyControlService.getXpEventStatus(context.chatJid);
      const statusLines = active
        ? [
            uiField("Status", `*AKTIF: ${active.label}*`),
            uiField("Pengali", `*${String(active.multiplier)}x XP* (Game, Kuis, Daily, RPG, Boss & Ekspedisi)`),
            uiField("Sisa", `*${formatRemainingDuration(Math.max(0, active.endsAt - Date.now()))}*`),
            uiField("Cakupan", "Serentak di seluruh grup"),
          ]
        : [uiField("Status", "Normal 1x XP (belum ada boost aktif saat ini)")];

      await context.reply(
        [
          uiHeader("EVENT XP GLOBAL"),
          ...statusLines,
          uiSection("Jadwal Otomatis Serentak (WIB)"),
          uiBullet("Happy Hour Harian: *1,5x XP* setiap hari pukul 19:00-21:00 WIB"),
          uiBullet("Festival Akhir Pekan: *1,25x XP* setiap Sabtu & Minggu WIB"),
        ].join("\n"),
      );
      return;
    }

    if (!isSuperOwnerContext(context)) {
      await context.reply(
        "Event XP berjalan otomatis serentak di seluruh grup (Happy Hour 19:00-21:00 WIB & Akhir Pekan) demi keadilan papan peringkat global. Pengaturan manual hanya untuk Pemilik Bot.",
      );
      return;
    }

    if (arg0 === "off" || arg0 === "stop" || arg0 === "mati" || arg0 === "hapus") {
      await groupEconomyControlService.stopXpEvent(context.chatJid);
      await context.reply("Event XP manual global dihentikan. Jadwal otomatis WIB tetap aktif.");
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
        uiUsage("EVENT XP", ".eventxp <durasi|off> [pengali]", [
          ".eventxp 1j (2x XP global, 1 jam)",
          ".eventxp 45m 2x",
          ".eventxp off",
        ]),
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
        uiHeader("EVENT XP GLOBAL DIMULAI"),
        uiField("Event", `*${started.label}*`),
        uiField("Pengali", `*${String(started.multiplier)}x XP* serentak di seluruh grup`),
        uiField("Durasi", `*${formatRemainingDuration(durationMs)}*`),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengatur Event XP global."));
  }
}
