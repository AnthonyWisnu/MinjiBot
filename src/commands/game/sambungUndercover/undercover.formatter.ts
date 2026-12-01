import {
  UNDERCOVER_MAX_PLAYERS,
  UNDERCOVER_MIN_PLAYERS,
  type UndercoverSession,
  type UndercoverVoteResolution,
} from "../../../services/game/undercover.service";
import { formatRupiah } from "../../../utils/currency";
import { tagOf } from "./sambungUndercover.helpers";

export function formatUndercoverRoster(session: UndercoverSession, reveal = false): string {
  return session.players
    .map((p) => {
      const st = p.alive ? "Aktif" : "Tersingkir";
      const extra = reveal ? ` [${p.role.toUpperCase()} - "${p.word}"]` : "";
      return `${String(p.slot)}. ${tagOf(p.userJid)} (${st})${extra}`;
    })
    .join("\n");
}

export function formatUndercoverResolution(res: UndercoverVoteResolution): string {
  const lines = ["*── [ HASIL VOTING UNDERCOVER ] ──*"];
  if (res.wasTie) {
    lines.push("Suara seri! Tidak ada pemain yang tersingkir ronde ini.");
  } else if (res.eliminatedPlayer) {
    const roleLabel =
      res.eliminatedPlayer.role === "undercover" ? "PENYUSUP (UNDERCOVER)!" : "Warga Biasa";
    lines.push(
      `Pemain #${String(res.eliminatedPlayer.slot)} (${tagOf(res.eliminatedPlayer.userJid)}) tersingkir -> Peran: *${roleLabel}*`,
    );
  } else {
    lines.push("Belum ada suara masuk.");
  }

  lines.push("");
  if (res.winner) {
    const teamTitle =
      res.winner.winningTeam === "warga"
        ? "*── [ TIM WARGA MENANG! ] ──*"
        : "*── [ UNDERCOVER MENANG! ] ──*";
    lines.push(teamTitle);
    lines.push(
      `Kata Warga : *${res.session.citizenWord}* | Kata Undercover: *${res.session.undercoverWord}*`,
    );
    lines.push(`Pemenang   : ${res.winner.winners.map((w) => tagOf(w.userJid)).join(", ")}`);
    lines.push(
      `Hadiah: ${formatRupiah(res.winner.rewardMoneyBase)} + ${String(res.winner.rewardXp)} XP + ${String(res.winner.rewardPoints)} Poin`,
    );
    lines.push("");
    lines.push("*Daftar Peran:*");
    lines.push(formatUndercoverRoster(res.session, true));
  } else {
    lines.push(`*Lanjut Ronde #${String(res.session.roundNumber)}!*`);
    lines.push(formatUndercoverRoster(res.session));
    lines.push("");
    lines.push("Diskusi lalu voting dengan *.uc vote <nomor>* (atau *.uc lanjut* untuk hitung).");
  }

  return lines.join("\n");
}

export function buildUndercoverGuide(): string {
  return [
    "*── [ UNDERCOVER GRUP ] ──*",
    `Pemain: ${String(UNDERCOVER_MIN_PLAYERS)}-${String(UNDERCOVER_MAX_PLAYERS)} orang (Kata rahasia lewat DM)`,
    "",
    "• *.uc buat*      : Buka lobby baru",
    "• *.uc join*      : Gabung ke lobby",
    "• *.uc keluar*    : Keluar dari lobby",
    "• *.uc mulai*     : Bagikan kata rahasia & mulai (Host)",
    "• *.uc vote <n>*  : Voting siapa penyusupnya",
    "• *.uc lanjut*    : Hitung suara paksa (Host/Admin)",
    "• *.uc status*    : Cek pemain aktif",
    "• *.uc stop*      : Hentikan sesi (Host/Admin)",
  ].join("\n");
}
