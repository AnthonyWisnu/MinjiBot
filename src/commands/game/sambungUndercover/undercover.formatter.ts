import {
  UNDERCOVER_MAX_PLAYERS,
  UNDERCOVER_MIN_PLAYERS,
  type UndercoverSession,
  type UndercoverVoteResolution,
} from "../../../services/game/undercover.service";
import { formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./sambungUndercover.helpers";

export function formatUndercoverPhaseLabel(phase: string): string {
  const map: Record<string, string> = {
    lobby: "Lobi",
    playing: "Berlangsung",
    voting: "Voting",
    ended: "Selesai",
  };
  return map[phase.toLowerCase()] ?? phase;
}

export function formatUndercoverRoster(session: UndercoverSession, reveal = false): string {
  return session.players
    .map((p) => {
      const st = p.alive ? "Aktif" : "Tersingkir";
      const extra = reveal ? ` [${p.role === "undercover" ? "Undercover" : "Warga"} - "${p.word}"]` : "";
      return `${String(p.slot)}. ${tagOf(p.userJid)} (${st})${extra}`;
    })
    .join("\n");
}

export function formatUndercoverResolution(res: UndercoverVoteResolution): string {
  const lines = [uiHeader("HASIL VOTING UNDERCOVER")];
  if (res.wasTie) {
    lines.push("Suara seri. Tidak ada pemain yang tersingkir ronde ini.");
  } else if (res.eliminatedPlayer) {
    const roleLabel =
      res.eliminatedPlayer.role === "undercover" ? "Penyusup (Undercover)" : "Warga Biasa";
    lines.push(
      `Pemain #${String(res.eliminatedPlayer.slot)} (${tagOf(res.eliminatedPlayer.userJid)}) tersingkir.`,
      uiBoldField("Peran", roleLabel),
    );
  } else {
    lines.push("Belum ada suara masuk.");
  }

  lines.push("");
  if (res.winner) {
    const teamTitle =
      res.winner.winningTeam === "warga"
        ? uiHeader("TIM WARGA MENANG")
        : uiHeader("UNDERCOVER MENANG");
    lines.push(teamTitle);
    lines.push(uiBoldField("Kata Warga", res.session.citizenWord));
    lines.push(uiBoldField("Kata Undercover", res.session.undercoverWord));
    lines.push(uiField("Pemenang", res.winner.winners.map((w) => tagOf(w.userJid)).join(", ")));
    lines.push(
      uiField(
        "Hadiah",
        `${formatRupiah(res.winner.rewardMoneyBase)} + ${String(res.winner.rewardXp)} XP + ${String(res.winner.rewardPoints)} Poin`,
      ),
    );
    lines.push("");
    lines.push(uiSection("Daftar Peran"));
    lines.push(formatUndercoverRoster(res.session, true));
  } else {
    lines.push(uiSection(`Lanjut Ronde #${String(res.session.roundNumber)}`));
    lines.push(formatUndercoverRoster(res.session));
    lines.push("");
    lines.push("Diskusi lalu voting dengan *.uc vote <nomor>* (atau *.uc lanjut* untuk hitung suara).");
  }

  return lines.join("\n");
}

export function buildUndercoverGuide(): string {
  return [
    uiHeader("UNDERCOVER GRUP"),
    uiField("Pemain", `${String(UNDERCOVER_MIN_PLAYERS)}-${String(UNDERCOVER_MAX_PLAYERS)} orang (kata rahasia lewat chat pribadi)`),
    "",
    uiSection("Perintah"),
    uiBullet("*.uc buat* · Buka lobi baru"),
    uiBullet("*.uc join* · Gabung ke lobi"),
    uiBullet("*.uc keluar* · Keluar dari lobi"),
    uiBullet("*.uc mulai* · Bagikan kata rahasia & mulai (Host)"),
    uiBullet("*.uc vote <nomor>* · Voting penyusup"),
    uiBullet("*.uc lanjut* · Hitung suara paksa (Host/Admin)"),
    uiBullet("*.uc status* · Cek pemain aktif"),
    uiBullet("*.uc stop* · Hentikan sesi (Host/Admin)"),
  ].join("\n");
}
