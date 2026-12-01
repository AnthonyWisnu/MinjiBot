import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";

export function pickRandomMatch(memberJids: string[]): {
  firstJid: string;
  secondJid: string;
  compatibility: number;
  comment: string;
} {
  const unique = [...new Set(memberJids.map((j) => normalizeUserJid(j)).filter(Boolean))];
  if (unique.length < 2) {
    throw new AppUserError("Minimal butuh 2 anggota di grup untuk mencari pasangan acak.");
  }

  const idx1 = Math.floor(Math.random() * unique.length);
  let idx2 = Math.floor(Math.random() * (unique.length - 1));
  if (idx2 >= idx1) idx2 += 1;

  const firstJid = unique[idx1] ?? unique[0] ?? "";
  const secondJid = unique[idx2] ?? unique[1] ?? "";
  const compatibility = Math.floor(Math.random() * 51) + 50; // 50% - 100% biar seru!
  const comment =
    compatibility >= 90
      ? "JODOH SEJATI! Langsung sebar undangan grup!"
      : compatibility >= 75
        ? "Cocok banget nih, tinggal tunggu siapa yang .tembak duluan!"
        : "Lumayan serasi, butuh traktiran es teh bareng biar makin akrab!";

  return { firstJid, secondJid, compatibility, comment };
}
