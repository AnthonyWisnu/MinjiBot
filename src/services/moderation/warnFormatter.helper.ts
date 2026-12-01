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
      ? "🚪 *Member telah otomatis dikeluarkan dari grup.* Riwayat peringatan telah direset."
      : params.outcome === "kick_failed"
        ? "⚠️ Gagal mengeluarkan member secara otomatis. Mohon admin mengeluarkan secara manual."
        : "⚠️ *Bot bukan admin grup*, sehingga tidak dapat mengeluarkan member secara otomatis. Silakan admin grup menindaklanjuti.";

  return [
    "🚨 *[ PERINGATAN MAKSIMAL ]* 🚨",
    "",
    `Member ${params.targetMention} telah mencapai batas *${String(params.activeCount)} / ${String(params.threshold)}* peringatan!`,
    `• Alasan terakhir: ${params.reason}`,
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
    "⚠️ *[ PERINGATAN PELANGGARAN ]* ⚠️",
    "",
    `Member: ${params.targetMention}`,
    `Alasan: ${params.reason}`,
    `Status: *${String(params.activeCount)} / ${String(params.threshold)}* peringatan`,
    "",
    `_Hati-hati! Mencapai ${String(params.threshold)} peringatan akan otomatis dikeluarkan dari grup._`,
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
    "📋 *[ RIWAYAT PERINGATAN ]*",
    "",
    `Member: ${params.targetMention}`,
    `Total: *${String(params.warnings.length)} / ${String(params.threshold)}* peringatan`,
    "",
    "Daftar Pelanggaran:",
  ];

  params.warnings.forEach((warn, index) => {
    const issuerMention = `@${warn.issuerJid.split("@")[0] ?? ""}`;
    mentions.push(warn.issuerJid);
    lines.push(`${String(index + 1)}. ${formatDateTimeWib(warn.createdAt)}`);
    lines.push(`   • Alasan: ${warn.reason}`);
    lines.push(`   • Oleh: ${issuerMention}`);
  });

  return { message: lines.join("\n"), mentions: [...new Set(mentions)] };
}
