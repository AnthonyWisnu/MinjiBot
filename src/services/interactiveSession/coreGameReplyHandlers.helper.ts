import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import type { FeatureGuard } from "../../guards/featureGuard";
import type { RoleGuard } from "../../guards/roleGuard";
import type { TenantGuard } from "../../guards/tenantGuard";
import type { CommandContext } from "../../types/command";
import type { GameService } from "../game/game.service";
import { identityResolverService } from "../identity/identityResolver.service";

export interface ReplyGuardDeps {
  game: GameService;
  role: RoleGuard;
  tenant: TenantGuard;
  feature: FeatureGuard;
}

export async function authorizeInteractiveGame(
  deps: Pick<ReplyGuardDeps, "role" | "tenant" | "feature">,
  rawContext: CommandContext,
  commandName: string,
): Promise<boolean> {
  const hasSocket = Boolean(rawContext.socket as unknown);
  if (rawContext.isGroup && hasSocket) {
    const canonical = await identityResolverService.resolveCanonicalUserJid(
      rawContext.socket,
      rawContext.chatJid,
      rawContext.senderUserJid,
      rawContext.senderAltJids,
    );
    if (canonical && canonical !== rawContext.senderUserJid) {
      rawContext.senderAltJids = [...new Set([rawContext.senderUserJid, ...rawContext.senderAltJids])];
      rawContext.senderUserJid = canonical;
    }
  }
  rawContext.commandName = commandName;
  rawContext.role = await deps.role.resolveRole({
    chatJid: rawContext.chatJid,
    senderJid: rawContext.senderJid,
    senderAltJids: rawContext.senderAltJids,
    isGroup: rawContext.isGroup,
  });
  const tenantAccess = await deps.tenant.checkGroupCommandAccess(rawContext);
  if (!tenantAccess.allowed) return false;
  if (tenantAccess.tenantGroup) rawContext.tenantGroup = tenantAccess.tenantGroup;
  return (await deps.feature.checkCommandFeature(rawContext)).allowed;
}

export async function handleQuizReply(
  deps: ReplyGuardDeps,
  socket: WASocket,
  message: WAMessage,
  rawContext: CommandContext,
  quoted: NonNullable<CommandContext["quoted"]>,
): Promise<boolean> {
  const session = deps.game.getActiveQuiz(rawContext.chatJid);
  if (!session) return false;

  const isQuotingQuiz =
    (session.messageId !== undefined && quoted.id === session.messageId) ||
    Boolean(quoted.text?.includes(session.question.prompt));
  if (!isQuotingQuiz) return false;

  const trimmedDirect = rawContext.text.trim();
  if (session.type === "katla" && !/^[a-zA-Z]+$/.test(trimmedDirect)) return false;
  if ((session.type === "bom" || session.type === "tebakangka") && !/^\d+$/.test(trimmedDirect)) return false;

  try {
    if (!(await authorizeInteractiveGame(deps, rawContext, session.type))) return false;
    const replyPayload = await deps.game.answerQuizFromDirectTextRich(rawContext, trimmedDirect);
    if (!replyPayload) return false;

    const sent = await socket.sendMessage(
      rawContext.chatJid,
      {
        text: replyPayload.text,
        ...(replyPayload.mentions && replyPayload.mentions.length > 0 ? { mentions: replyPayload.mentions } : {}),
      },
      { quoted: message },
    );
    if (sent?.key.id) deps.game.setQuizMessageId(rawContext.chatJid, sent.key.id);
    return true;
  } catch (error: unknown) {
    logger.error(
      { error, chatJid: rawContext.chatJid, senderJid: rawContext.senderJid, gameType: session.type },
      "Evaluasi jawaban kuis via reply gagal",
    );
    return false;
  }
}

export async function handleTicTacToeReply(
  deps: ReplyGuardDeps,
  socket: WASocket,
  message: WAMessage,
  rawContext: CommandContext,
  quoted: NonNullable<CommandContext["quoted"]>,
): Promise<boolean> {
  const session = deps.game.getActiveTicTacToe(rawContext.chatJid);
  if (!session) return false;

  if (session.state === "waiting") {
    const isQuotingChallenge =
      (session.messageId !== undefined && quoted.id === session.messageId) ||
      Boolean(quoted.text?.includes("Tantangan dikirim"));
    if (!isQuotingChallenge) return false;

    try {
      rawContext.args = [];
      rawContext.argsText = "";
      if (!(await authorizeInteractiveGame(deps, rawContext, "tictactoe"))) return false;

      const replyPayload = await deps.game.playTicTacToeRich(rawContext);
      if (!replyPayload.text) return false;

      const sent = await socket.sendMessage(
        rawContext.chatJid,
        {
          text: replyPayload.text,
          ...(replyPayload.mentions && replyPayload.mentions.length > 0 ? { mentions: replyPayload.mentions } : {}),
        },
        { quoted: message },
      );
      if (sent?.key.id) deps.game.setTicTacToeMessageId(rawContext.chatJid, sent.key.id);
      return true;
    } catch (error: unknown) {
      logger.error({ error, chatJid: rawContext.chatJid, senderJid: rawContext.senderJid }, "Accept TicTacToe via reply gagal");
      return false;
    }
  }

  const trimmedText = rawContext.text.trim();
  if (!/^\d+$/.test(trimmedText)) return false;

  const isQuotingBoard =
    (session.messageId !== undefined && quoted.id === session.messageId) ||
    Boolean(
      quoted.text &&
        (quoted.text.includes("Giliran:") ||
          quoted.text.includes("Game dimulai") ||
          quoted.text.includes("Langkah diterima")),
    );
  if (!isQuotingBoard) return false;

  try {
    rawContext.args = [trimmedText];
    rawContext.argsText = trimmedText;
    if (!(await authorizeInteractiveGame(deps, rawContext, "tictactoe"))) return false;

    const replyPayload = await deps.game.playTicTacToeRich(rawContext);
    if (!replyPayload.text) return false;

    const sent = await socket.sendMessage(
      rawContext.chatJid,
      {
        text: replyPayload.text,
        ...(replyPayload.mentions && replyPayload.mentions.length > 0 ? { mentions: replyPayload.mentions } : {}),
      },
      { quoted: message },
    );
    if (sent?.key.id) deps.game.setTicTacToeMessageId(rawContext.chatJid, sent.key.id);
    return true;
  } catch (error: unknown) {
    logger.error(
      { error, chatJid: rawContext.chatJid, senderJid: rawContext.senderJid, move: trimmedText },
      "Move TicTacToe via reply gagal",
    );
    return false;
  }
}
