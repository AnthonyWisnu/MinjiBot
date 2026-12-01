import {
  formatRosterLines,
  WEREWOLF_MAX_PLAYERS,
  WEREWOLF_MIN_PLAYERS,
  type WerewolfDayResolution,
  type WerewolfNightResolution,
  type WerewolfSession,
  type WerewolfWinnerSummary,
} from "../../../services/game/werewolf.service";
import { formatRupiah } from "../../../utils/currency";
import { tagOf } from "./werewolf.helpers";

export function formatWinnerBlock(
  winner: WerewolfWinnerSummary,
  session: WerewolfSession,
): string {
  const title =
    winner.winningTeam === "warga"
      ? "*── [ WARGA DESA MENANG! ] ──*"
      : "*── [ WEREWOLF MENANG! ] ──*";
  const winnerList = winner.winners.map((w) => tagOf(w.userJid)).join(", ");

  return [
    title,
    `Pemenang : ${winnerList}`,
    `Hadiah: ${formatRupiah(winner.rewardMoneyBase)} + ${String(winner.rewardXp)} XP + ${String(winner.rewardPoints)} Poin`,
    "",
    "*Identitas Asli Semua Pemain:*",
    formatRosterLines(session.players, true),
  ].join("\n");
}

export function formatNightResolutionMessage(res: WerewolfNightResolution): string {
  const lines: string[] = [`*── [ PAGI HARI KE-${String(res.dayNumber)} ] ──*`];

  if (res.killedPlayer) {
    lines.push(
      `Tragedi semalam! Pemain #${String(res.killedPlayer.slot)} (${tagOf(res.killedPlayer.userJid)}) ditemukan gugur diserang Werewolf.`,
    );
  } else if (res.savedByGuardian) {
    lines.push("Semalam Werewolf menyerang, namun *Guardian* berhasil menyelamatkan korbannya!");
  } else {
    lines.push("Malam berlalu dengan tenang. Tidak ada korban jiwa semalam.");
  }

  lines.push("");
  if (res.winner) {
    lines.push(formatWinnerBlock(res.winner, res.session));
  } else {
    lines.push("*Pemain Saat Ini:*");
    lines.push(formatRosterLines(res.session.players));
    lines.push("");
    lines.push("Fase *SIANG* dimulai! Diskusi lalu voting tersangka dengan *.ww vote <nomor>*");
    lines.push("_Host/Admin bisa paksa hitung suara dengan *.ww lanjut* jika ada yang AFK._");
  }

  return lines.join("\n");
}

export function formatDayResolutionMessage(res: WerewolfDayResolution): string {
  const lines: string[] = ["*── [ HASIL VOTING SIANG ] ──*"];

  if (res.wasTie) {
    lines.push("Hasil voting seri! Tidak ada warga yang dieksekusi hari ini.");
  } else if (res.eliminatedPlayer) {
    lines.push(
      `Desa sepakat mengeksekusi #${String(res.eliminatedPlayer.slot)} (${tagOf(res.eliminatedPlayer.userJid)}).`,
    );
  } else {
    lines.push("Tidak ada suara masuk. Tidak ada warga yang dieksekusi hari ini.");
  }

  lines.push("");
  if (res.winner) {
    lines.push(formatWinnerBlock(res.winner, res.session));
  } else {
    lines.push(`*── [ MALAM KE-${String(res.session.dayNumber)} TIBA ] ──*`);
    lines.push("Warga desa tertidur... Peran khusus silakan cek DM bot untuk beraksi!");
    lines.push("");
    lines.push(formatRosterLines(res.session.players));
  }

  return lines.join("\n");
}

export function buildGuideMessage(session: WerewolfSession | null): string {
  const lines = [
    "*── [ WEREWOLF VILLAGE ] ──*",
    `Pemain : ${String(WEREWOLF_MIN_PLAYERS)}-${String(WEREWOLF_MAX_PLAYERS)} orang (Role dikirim via DM)`,
    "",
    "*Perintah di Grup:*",
    "• .ww buat     : Buka lobby baru",
    "• .ww join     : Gabung ke lobby",
    "• .ww keluar   : Keluar dari lobby",
    "• .ww mulai    : Mulai game (Host)",
    "• .ww vote <n> : Voting siang",
    "• .ww lanjut   : Paksa lanjut fase (Host/Admin)",
    "• .ww status   : Cek status permainan",
    "• .ww stop     : Hentikan sesi (Host/Admin)",
    "",
    "*Perintah Rahasia di DM Bot (Saat Malam):*",
    "• .ww bunuh <nomor>    (Werewolf)",
    "• .ww terawang <nomor> (Seer)",
    "• .ww lindungi <nomor> (Guardian)",
  ];

  if (session) {
    lines.push("");
    lines.push(
      `*Sesi Aktif:* Fase ${session.phase.toUpperCase()} (${String(session.players.length)} pemain)`,
    );
  }

  return lines.join("\n");
}

export function formatStatusMessage(session: WerewolfSession): string {
  const aliveCount = session.players.filter((p) => p.alive).length;
  const extraLine =
    session.phase === "day"
      ? `Voting : ${String(session.dayVotes.size)}/${String(aliveCount)} suara masuk`
      : session.phase === "night"
        ? "Aksi   : Menunggu peran khusus di DM bot"
        : "Status : Menunggu peserta (*.ww join*)";

  return [
    "*── [ STATUS WEREWOLF ] ──*",
    `Fase   : *${session.phase.toUpperCase()}* (Hari ke-${String(session.dayNumber)})`,
    `Host   : ${tagOf(session.hostJid)}`,
    extraLine,
    "",
    "*Daftar Pemain:*",
    formatRosterLines(session.players),
  ].join("\n");
}
