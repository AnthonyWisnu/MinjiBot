import {
  flashWeatherService,
  FLASH_WEATHER_MANUAL_COST,
} from "../../../services/group/flashWeather.service";
import {
  FLASH_WEATHER_SPECS,
  normalizeFlashWeatherType,
} from "../../../services/group/groupFlashEvent.cache";
import { politicsClanAnalyticsService } from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  resolveSender,
  tagOf,
  canManageGroupEconomyControl,
} from "./groupEconomyContext";

export async function handleFlashEvent(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg0 = (context.args[0] ?? "").trim().toLowerCase();
  const rawArg1 = (context.args[1] ?? "").trim().toLowerCase();

  try {
    if (
      !rawArg0 ||
      rawArg0 === "status" ||
      rawArg0 === "cek" ||
      rawArg0 === "info" ||
      rawArg0 === "list"
    ) {
      const nowMs = Date.now();
      const st = await flashWeatherService.getStatus(context.chatJid, nowMs);
      const activeBlock = st.active
        ? [
            `Status  : *AKTIF* *${st.active.label}*`,
            `Efek    : ${st.active.effectDesc}`,
            `Sumber  : ${st.active.triggeredBy === "manual" ? "Pemicu Kas Negara" : "Cuaca Acak Otomatis (1-2 Hari)"}`,
            `Sisa    : *${formatRemainingDuration(Math.max(0, st.active.endsAt - nowMs))}*`,
          ]
        : [
            "Status  : Cerah Normal (belum ada cuaca spesial aktif).",
            `Auto    : Cuaca muncul otomatis setiap *1-2 hari sekali* saat grup aktif.`,
          ];

      const manualLine =
        st.manualCooldownRemainingMs > 0
          ? `Cooldown Pemicu Kas Negara: *${formatRemainingDuration(st.manualCooldownRemainingMs)}*`
          : `Siap dipicu Presiden/Admin (*${formatCompactRupiah(st.manualCost)}* Kas Negara, 1x/24 jam)`;

      const listLines = FLASH_WEATHER_SPECS.map(
        (w) => `• *${w.label}* (\`${w.id}\`), ${w.effectDesc}`,
      );

      await context.reply(
        [
          "╭─〔 FLASH EVENT / CUACA GRUP 〕─╮",
          ...activeBlock.map((line) => `│ ${line}`),
          "╰──────────────────────────────╯",
          "",
          "*Daftar 5 Cuaca Event Grup:*",
          ...listLines,
          "",
          `*Pemicu Manual Kas Negara:*`,
          `• Biaya  : ${formatRupiah(FLASH_WEATHER_MANUAL_COST)} (Kas saat ini ${formatCompactRupiah(st.treasuryBalance)})`,
          `• Status : ${manualLine}`,
          `• Pakai  : \`.cuacagrup picu [jenis]\`(contoh: \`.cuacagrup picu demam_emas\`)`,
        ].join("\n"),
      );
      return;
    }

    const sender = await resolveSender(context);
    const isAdminOrOwner = await canManageGroupEconomyControl(context);
    const presSnap = await politicsClanAnalyticsService.getPresidentStatus(context.chatJid);
    const isPresident = presSnap.president?.presidentJid === sender;
    if (!isAdminOrOwner && !isPresident) {
      await context.reply(
        "Hanya *Presiden Grup*, Admin Grup, Tenant Admin, atau Owner yang bisa memicu *.cuacagrup picu* memakai Kas Negara!",
      );
      return;
    }

    const isPicuKeyword =
      rawArg0 === "picu" ||
      rawArg0 === "trigger" ||
      rawArg0 === "mulai" ||
      rawArg0 === "on" ||
      rawArg0 === "nyalakan";
    const typeToken = isPicuKeyword ? rawArg1 : rawArg0;
    const requestedType = typeToken ? normalizeFlashWeatherType(typeToken) : null;
    if (typeToken && !requestedType) {
      const validIds = FLASH_WEATHER_SPECS.map((w) => w.id).join(", ");
      await context.reply(
        `Jenis cuaca "${typeToken}" tidak dikenal.\nPilihan: ${validIds} (atau kosongkan untuk acak: *.cuacagrup picu*).`,
      );
      return;
    }

    const res = await flashWeatherService.triggerManual(context.chatJid, sender, requestedType);
    const durRem = Math.max(0, res.event.endsAt - res.event.startedAt);
    await context.reply(
      [
        `*── [ CUACA GRUP DIPICU: ${res.event.label.toUpperCase()}! ] ──*`,
        `${tagOf(sender)} mencairkan Kas Negara untuk mengaktifkan cuaca grup!`,
        `• Efek         : *${res.event.effectDesc}*`,
        `• Durasi       : *${formatRemainingDuration(durRem)}*`,
        `• Biaya Kas    : -${formatRupiah(res.costPaid)}`,
        `• Sisa Kas     : ${formatCompactRupiah(res.treasuryAfter)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses cuaca Flash Event grup."));
  }
}
