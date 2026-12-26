import { uiBoldField, uiField, uiHeader, uiSection } from "../../utils/mobileUi";

const WIB_TIMEZONE = "Asia/Jakarta";

export function formatDateTimeWib(date: Date): string {
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: WIB_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted} WIB`;
}

export function formatWarnThresholdMessage(params: {
  outcome: "kicked" | "kick_failed" | "bot_not_admin";
  targetMention: string;
  activeCount: number;
  threshold: number;
  reason: string;
}): string {
  const footer =
    params.outcome === "kicked"
      ? "*Anggota telah otomatis dikeluarkan dari grup.* Riwayat peringatan telah direset."
      : params.outcome === "kick_failed"
        ? "Gagal mengeluarkan anggota secara otomatis. Mohon admin mengeluarkan secara manual."
        : "*Bot bukan admin grup*, sehingga tidak dapat mengeluarkan anggota secara otomatis. Silakan admin grup menindaklanjuti.";

  return [
    uiHeader("PERINGATAN MAKSIMAL"),
    `Anggota ${params.targetMention} telah mencapai batas *${String(params.activeCount)} / ${String(params.threshold)}* peringatan.`,
    uiField("Alasan Terakhir", params.reason),
    "",
    footer,
  ].join("\n");
}

export function formatWarnIssuedMessage(params: {
  targetMention: string;
  reason: string;
  activeCount: number;
  threshold: number;
}): string {
  return [
    uiHeader("PERINGATAN PELANGGARAN"),
    uiField("Anggota", params.targetMention),
    uiField("Alasan", params.reason),
    uiBoldField("Status", `${String(params.activeCount)} / ${String(params.threshold)} peringatan`),
    "",
    `_Mencapai ${String(params.threshold)} peringatan akan otomatis dikeluarkan dari grup._`,
  ].join("\n");
}

export function formatWarnsHistoryResult(params: {
  targetJid: string;
  targetMention: string;
  warnings: { issuerJid: string; createdAt: Date; reason: string }[];
  threshold: number;
}): { message: string; mentions: string[] } {
  const mentions = [params.targetJid];
  const lines = [
    uiHeader("RIWAYAT PERINGATAN"),
    uiField("Anggota", params.targetMention),
    uiBoldField("Total", `${String(params.warnings.length)} / ${String(params.threshold)} peringatan`),
    "",
    uiSection("Daftar Pelanggaran"),
  ];

  params.warnings.forEach((warn, index) => {
    const issuerMention = `@${warn.issuerJid.split("@")[0] ?? ""}`;
    mentions.push(warn.issuerJid);
    lines.push(`${String(index + 1)}. ${formatDateTimeWib(warn.createdAt)}`);
    lines.push(`   Alasan: ${warn.reason}`);
    lines.push(`   Oleh: ${issuerMention}`);
  });

  return { message: lines.join("\n"), mentions: [...new Set(mentions)] };
}
