import { roleGuard } from "../../../guards/roleGuard";
import { flashWeatherService } from "../../../services/group/flashWeather.service";
import {
  FLASH_WEATHER_SPECS,
  normalizeFlashWeatherType,
} from "../../../services/group/groupFlashEvent.cache";
import { parseXpEventDurationMs } from "../../../services/rpg/groupEconomyControl.service";
import type { CommandContext } from "../../../types/command";
import { formatRemainingDuration } from "../../../utils/currency";
import { getIdentityCandidateJids } from "../../../utils/jid";
import { uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./groupEconomyContext";

function isSuperOwnerContext(context: CommandContext): boolean {
  if (context.role === "SUPER_OWNER") return true;
  return getIdentityCandidateJids(context.senderUserJid, context.senderAltJids).some((jid) =>
    roleGuard.isSuperOwner(jid),
  );
}

export async function handleFlashEvent(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg0 = (context.args[0] ?? "").trim().toLowerCase();
  const rawArg1 = (context.args[1] ?? "").trim().toLowerCase();
  const rawArg2 = (context.args[2] ?? "").trim().toLowerCase();

  try {
    if (!rawArg0 || rawArg0 === "status" || rawArg0 === "cek" || rawArg0 === "info" || rawArg0 === "list") {
      const nowMs = Date.now();
      const st = await flashWeatherService.getStatus(context.chatJid, nowMs);
      const nextRem = formatRemainingDuration(Math.max(60_000, st.nextScheduled.startsAt - nowMs));
      const statusLines = st.active
        ? [
            uiField("Status", `*AKTIF: ${st.active.label}*`),
            uiField("Efek", st.active.effectDesc),
            uiField("Sumber", st.active.triggeredBy === "manual" ? "Event Resmi MinjiBot" : "Jadwal Global Otomatis (WIB)"),
            uiField("Sisa", `*${formatRemainingDuration(Math.max(0, st.active.endsAt - nowMs))}*`),
          ]
        : [
            uiField("Status", "Cerah Normal (belum ada cuaca aktif)"),
            uiField("Berikutnya", `*${st.nextScheduled.label}* pukul ${String(st.nextScheduled.hourWib).padStart(2, "0")}:00 WIB (${nextRem} lagi)`),
          ];

      await context.reply(
        [
          uiHeader("CUACA EVENT GLOBAL"),
          ...statusLines,
          uiField("Jadwal", "Otomatis serentak 2x/hari: 12:00-12:45 & 20:00-20:45 WIB"),
          uiSection("Daftar 5 Cuaca Global"),
          ...FLASH_WEATHER_SPECS.map((w) => uiBullet(`*${w.label}* (${w.id}): ${w.effectDesc}`)),
        ].join("\n"),
      );
      return;
    }

    if (!isSuperOwnerContext(context)) {
      await context.reply(
        "Cuaca event berjalan otomatis serentak di seluruh grup (12:00 & 20:00 WIB) demi keadilan papan peringkat global. Pengaturan manual hanya untuk Pemilik Bot.",
      );
      return;
    }

    if (rawArg0 === "off" || rawArg0 === "stop" || rawArg0 === "mati" || rawArg0 === "hapus") {
      await flashWeatherService.stopGlobalManual();
      await context.reply("Cuaca manual global dihentikan. Jadwal otomatis 12:00 & 20:00 WIB tetap berjalan normal.");
      return;
    }

    const isPicuKeyword = rawArg0 === "picu" || rawArg0 === "trigger" || rawArg0 === "mulai" || rawArg0 === "on";
    const typeToken = isPicuKeyword ? rawArg1 : rawArg0;
    const durationToken = isPicuKeyword ? rawArg2 : rawArg1;
    const requestedType = typeToken ? normalizeFlashWeatherType(typeToken) : null;
    if (typeToken && !requestedType) {
      const validIds = FLASH_WEATHER_SPECS.map((w) => w.id).join(", ");
      await context.reply(`Jenis cuaca "${typeToken}" tidak dikenal.\nPilihan: ${validIds}`);
      return;
    }
    const durationMs = durationToken ? parseXpEventDurationMs(durationToken) : undefined;
    if (durationToken && durationMs === null) {
      await context.reply("Format durasi salah. Contoh: .cuacagrup picu demam_emas 45m atau 1j");
      return;
    }

    const sender = await resolveSender(context);
    const res = await flashWeatherService.triggerGlobalManual(sender, requestedType, durationMs ?? undefined);
    const durRem = Math.max(0, res.event.endsAt - res.event.startedAt);
    await context.reply(
      [
        uiHeader(`CUACA GLOBAL AKTIF: ${res.event.label}`),
        uiField("Efek", `*${res.event.effectDesc}*`),
        uiField("Durasi", `*${formatRemainingDuration(durRem)}*`),
        uiField("Cakupan", "Serentak di seluruh grup aktif"),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses cuaca event global."));
  }
}
