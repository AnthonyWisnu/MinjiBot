import {
  UNDERCOVER_MAX_PLAYERS,
  UNDERCOVER_MIN_PLAYERS,
  undercoverService,
} from "../../../services/game/undercover.service";
import { memberEconomyService } from "../../../services/member/memberEconomy.service";
import { assertAccountMinAge } from "../../../services/rpg/economy/p2pSecurity.guard";
import type { CommandContext } from "../../../types/command";
import { uiField, uiHeader } from "../../../utils/mobileUi";
import { sendUndercoverDms, tagOf } from "./sambungUndercover.helpers";
import { formatUndercoverRoster } from "./undercover.formatter";

export async function handleUndercoverCreate(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const profile = await memberEconomyService.findOrCreateProfile(groupJid, sender);
  assertAccountMinAge(profile);
  undercoverService.createLobby(groupJid, sender);
  await context.reply(
    [
      uiHeader("LOBI UNDERCOVER DIBUKA"),
      uiField("Host", tagOf(sender)),
      uiField("Peserta", `1/${String(UNDERCOVER_MAX_PLAYERS)} (Min ${String(UNDERCOVER_MIN_PLAYERS)})`),
      "",
      "Ketik *.uc join* untuk ikut bermain.",
    ].join("\n"),
    { mentions: [sender] },
  );
}

export async function handleUndercoverJoin(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const profile = await memberEconomyService.findOrCreateProfile(groupJid, sender);
  assertAccountMinAge(profile);
  const session = undercoverService.joinLobby(groupJid, sender);
  await context.reply(
    [
      uiHeader("LOBI UNDERCOVER"),
      `${tagOf(sender)} bergabung (${String(session.players.length)}/${String(UNDERCOVER_MAX_PLAYERS)}).`,
      "",
      formatUndercoverRoster(session),
    ].join("\n"),
    { mentions: session.players.map((p) => p.userJid) },
  );
}

export async function handleUndercoverLeave(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const res = undercoverService.leaveLobby(groupJid, sender);
  await context.reply(
    res.cancelled
      ? "Semua pemain keluar. Lobi Undercover dibubarkan."
      : `${tagOf(sender)} keluar dari lobi Undercover.`,
    { mentions: [sender] },
  );
}

export async function handleUndercoverStart(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const started = undercoverService.startGame(groupJid, sender);
  const failedDms = await sendUndercoverDms(context, started.dmPayloads);

  const warnLine =
    failedDms.length > 0
      ? `_Catatan: Gagal kirim pesan pribadi ke ${failedDms.map(tagOf).join(", ")}._`
      : null;

  await context.reply(
    [
      uiHeader("UNDERCOVER DIMULAI"),
      "Kata rahasia sudah dikirim ke chat pribadi masing-masing pemain.",
      "Setiap pemain beri 1 petunjuk di grup, lalu voting tersangka dengan *.uc vote <nomor>*.",
      "",
      formatUndercoverRoster(started.session),
      ...(warnLine ? ["", warnLine] : []),
    ].join("\n"),
    { mentions: started.session.players.map((p) => p.userJid) },
  );
}
