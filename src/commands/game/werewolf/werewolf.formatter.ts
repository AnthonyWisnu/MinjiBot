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
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./werewolf.helpers";

function formatWerewolfPhaseLabel(phase: string): string {
  const map: Record<string, string> = {
    lobby: "Lobi",
    night: "Malam",
    day: "Siang",
    voting: "Voting",
    ended: "Selesai",
  };
  return map[phase.toLowerCase()] ?? phase;
}

export function formatWinnerBlock(
  winner: WerewolfWinnerSummary,
  session: WerewolfSession,
): string {
  const title =
    winner.winningTeam === "warga"
      ? uiHeader("WARGA DESA MENANG")
      : uiHeader("WEREWOLF MENANG");
  const winnerList = winner.winners.map((w) => tagOf(w.userJid)).join(", ");

  return [
    title,
    uiField("Pemenang", winnerList),
    uiField(
      "Hadiah",
      `${formatRupiah(winner.rewardMoneyBase)} + ${String(winner.rewardXp)} XP + ${String(winner.rewardPoints)} Poin`,
    ),
    "",
    uiSection("Identitas Asli Pemain"),
    formatRosterLines(session.players, true),
  ].join("\n");
}

export function formatNightResolutionMessage(res: WerewolfNightResolution): string {
  const lines: string[] = [uiHeader(`PAGI HARI KE-${String(res.dayNumber)}`)];

  if (res.killedPlayer) {
    lines.push(
      `Tragedi semalam! Pemain #${String(res.killedPlayer.slot)} (${tagOf(res.killedPlayer.userJid)}) ditemukan gugur diserang Werewolf.`,
    );
  } else if (res.savedByGuardian) {
    lines.push("Semalam Werewolf menyerang, namun *Guardian* berhasil menyelamatkan korbannya.");
  } else {
    lines.push("Malam berlalu dengan tenang. Tidak ada korban jiwa semalam.");
  }

  lines.push("");
  if (res.winner) {
    lines.push(formatWinnerBlock(res.winner, res.session));
  } else {
    lines.push(uiSection("Pemain Saat Ini"));
    lines.push(formatRosterLines(res.session.players));
    lines.push("");
    lines.push("Fase *Siang* dimulai. Diskusi lalu voting tersangka dengan *.ww vote <nomor>*.");
    lines.push("_Host atau Admin bisa paksa hitung suara dengan *.ww lanjut* jika ada yang AFK._");
  }

  return lines.join("\n");
}

export function formatDayResolutionMessage(res: WerewolfDayResolution): string {
  const lines: string[] = [uiHeader("HASIL VOTING SIANG")];

  if (res.wasTie) {
    lines.push("Hasil voting seri. Tidak ada warga yang dieksekusi hari ini.");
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
    lines.push(uiHeader(`MALAM KE-${String(res.session.dayNumber)} TIBA`));
    lines.push("Warga desa tertidur. Peran khusus silakan cek chat pribadi bot untuk beraksi.");
    lines.push("");
    lines.push(formatRosterLines(res.session.players));
  }

  return lines.join("\n");
}

export function buildGuideMessage(session: WerewolfSession | null): string {
  const lines = [
    uiHeader("WEREWOLF VILLAGE"),
    uiField("Pemain", `${String(WEREWOLF_MIN_PLAYERS)}-${String(WEREWOLF_MAX_PLAYERS)} orang (peran dikirim lewat chat pribadi)`),
    "",
    uiSection("Perintah di Grup"),
    uiBullet("*.ww buat* · Buka lobi baru"),
    uiBullet("*.ww join* · Gabung ke lobi"),
    uiBullet("*.ww keluar* · Keluar dari lobi"),
    uiBullet("*.ww mulai* · Mulai permainan (Host)"),
    uiBullet("*.ww vote <nomor>* · Voting siang"),
    uiBullet("*.ww lanjut* · Paksa lanjut fase (Host/Admin)"),
    uiBullet("*.ww status* · Cek status permainan"),
    uiBullet("*.ww stop* · Hentikan sesi (Host/Admin)"),
    "",
    uiSection("Perintah Malam di Chat Pribadi Bot"),
    uiBullet("*.ww bunuh <nomor>* · Werewolf"),
    uiBullet("*.ww terawang <nomor>* · Seer"),
    uiBullet("*.ww lindungi <nomor>* · Guardian"),
  ];

  if (session) {
    lines.push("");
    lines.push(
      uiBoldField(
        "Sesi Aktif",
        `Fase ${formatWerewolfPhaseLabel(session.phase)} (${String(session.players.length)} pemain)`,
      ),
    );
  }

  return lines.join("\n");
}

export function formatStatusMessage(session: WerewolfSession): string {
  const aliveCount = session.players.filter((p) => p.alive).length;
  const extraLine =
    session.phase === "day"
      ? uiField("Voting", `${String(session.dayVotes.size)}/${String(aliveCount)} suara masuk`)
      : session.phase === "night"
        ? uiField("Aksi", "Menunggu peran khusus di chat pribadi bot")
        : uiField("Status", "Menunggu peserta (*.ww join*)");

  return [
    uiHeader("STATUS WEREWOLF"),
    uiBoldField("Fase", `${formatWerewolfPhaseLabel(session.phase)} (Hari ke-${String(session.dayNumber)})`),
    uiField("Host", tagOf(session.hostJid)),
    extraLine,
    "",
    uiSection("Daftar Pemain"),
    formatRosterLines(session.players),
  ].join("\n");
}
