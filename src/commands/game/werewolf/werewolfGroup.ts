import { werewolfService } from "../../../services/game/werewolf.service";
import type { CommandContext } from "../../../types/command";
import { buildGuideMessage } from "./werewolf.formatter";
import { resolveSender } from "./werewolf.helpers";
import {
  handleAdvancePhase,
  handleStatus,
  handleStopSession,
  handleVote,
} from "./werewolfActions";
import {
  handleCreateLobby,
  handleJoinLobby,
  handleLeaveLobby,
  handleStartGame,
} from "./werewolfLobby";

export async function handleGroupWerewolf(context: CommandContext): Promise<void> {
  if (!context.tenantGroup) {
    await context.reply("Game Werewolf hanya bisa dimainkan di grup aktif.");
    return;
  }

  const sub = (context.args[0] ?? "").trim().toLowerCase();
  const groupJid = context.chatJid;

  if (!sub || sub === "help" || sub === "bantuan") {
    const session = werewolfService.getSession(groupJid);
    await context.reply(buildGuideMessage(session));
    return;
  }

  const sender = await resolveSender(context);

  if (sub === "buat" || sub === "create" || sub === "new") {
    await handleCreateLobby(context, groupJid, sender);
    return;
  }
  if (sub === "join" || sub === "gabung") {
    await handleJoinLobby(context, groupJid, sender);
    return;
  }
  if (sub === "keluar" || sub === "leave") {
    await handleLeaveLobby(context, groupJid, sender);
    return;
  }
  if (sub === "mulai" || sub === "start") {
    await handleStartGame(context, groupJid, sender);
    return;
  }
  if (sub === "vote") {
    await handleVote(context, groupJid, sender);
    return;
  }
  if (sub === "lanjut" || sub === "siang" || sub === "skip" || sub === "next") {
    await handleAdvancePhase(context, groupJid, sender);
    return;
  }
  if (sub === "status") {
    await handleStatus(context, groupJid);
    return;
  }
  if (sub === "stop" || sub === "batal" || sub === "cancel") {
    await handleStopSession(context, groupJid, sender);
    return;
  }

  await context.reply(buildGuideMessage(werewolfService.getSession(groupJid)));
}
