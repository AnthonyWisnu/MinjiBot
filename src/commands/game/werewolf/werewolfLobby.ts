import {
  formatRosterLines,
  WEREWOLF_MAX_PLAYERS,
  WEREWOLF_MIN_PLAYERS,
  werewolfService,
} from "../../../services/game/werewolf.service";
import { memberEconomyService } from "../../../services/member/memberEconomy.service";
import { assertAccountMinAge } from "../../../services/rpg/economy/p2pSecurity.guard";
import type { CommandContext } from "../../../types/command";
import { uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { collectPlayerJids, sendDmPayloads, tagOf } from "./werewolf.helpers";

export async function handleCreateLobby(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const profile = await memberEconomyService.findOrCreateProfile(groupJid, sender);
  assertAccountMinAge(profile);
  werewolfService.createLobby(groupJid, sender);
  await context.reply(
    [
      uiHeader("LOBI WEREWOLF DIBUKA"),
      uiField("Host", tagOf(sender)),
      uiField("Pemain", `1/${String(WEREWOLF_MAX_PLAYERS)} (Min ${String(WEREWOLF_MIN_PLAYERS)} pemain)`),
      "",
      "Ketik *.ww join* untuk bergabung.",
      "Host ketik *.ww mulai* setelah peserta cukup.",
    ].join("\n"),
    { mentions: [sender] },
  );
}

export async function handleJoinLobby(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const profile = await memberEconomyService.findOrCreateProfile(groupJid, sender);
  assertAccountMinAge(profile);
  const session = werewolfService.joinLobby(groupJid, sender);
  await context.reply(
    [
      uiHeader("LOBI WEREWOLF"),
      `${tagOf(sender)} bergabung ke desa (${String(session.players.length)}/${String(WEREWOLF_MAX_PLAYERS)}).`,
      "",
      formatRosterLines(session.players),
      "",
      session.players.length >= WEREWOLF_MIN_PLAYERS
        ? "Pemain sudah cukup. Host bisa ketik *.ww mulai*."
        : `Butuh minimal ${String(WEREWOLF_MIN_PLAYERS - session.players.length)} pemain lagi.`,
    ].join("\n"),
    { mentions: collectPlayerJids(session) },
  );
}

export async function handleLeaveLobby(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const res = werewolfService.leaveLobby(groupJid, sender);
  if (res.cancelled) {
    await context.reply("Semua pemain keluar. Lobi Werewolf dibubarkan.");
    return;
  }
  await context.reply(
    `${tagOf(sender)} keluar dari lobi. Sisa pemain: ${String(res.session.players.length)}.`,
    { mentions: [sender] },
  );
}

export async function handleStartGame(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const started = werewolfService.startGame(groupJid, sender);
  const failedDms = await sendDmPayloads(context, started.dmPayloads);

  const warningLine =
    failedDms.length > 0
      ? `_Catatan: Gagal kirim pesan pribadi ke ${failedDms.map(tagOf).join(", ")}. Pastikan pernah chat bot terlebih dahulu._`
      : null;

  await context.reply(
    [
      uiHeader("WEREWOLF DIMULAI"),
      "Peran rahasia sudah dikirim ke chat pribadi masing-masing pemain.",
      "",
      uiSection("Malam Ke-1 Tiba"),
      "Werewolf, Seer, dan Guardian silakan lakukan aksi lewat chat pribadi bot.",
      "",
      uiSection("Daftar Pemain"),
      formatRosterLines(started.session.players),
      ...(warningLine ? ["", warningLine] : []),
    ].join("\n"),
    { mentions: collectPlayerJids(started.session) },
  );
}
