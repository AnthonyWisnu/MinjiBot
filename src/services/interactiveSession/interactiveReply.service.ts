import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import { parseRawMessageContext } from "../../bot/messageParser";
import { env } from "../../config/env";
import { featureGuard } from "../../guards/featureGuard";
import { roleGuard } from "../../guards/roleGuard";
import { tenantGuard } from "../../guards/tenantGuard";
import { isGroupJid, isStatusBroadcastJid, getIdentityCandidateJids } from "../../utils/jid";
import { gameService } from "../game/game.service";
import { globalRedeemWizardService } from "../redeem/globalRedeemWizard.service";
import { handleQuizReply, handleTicTacToeReply } from "./coreGameReplyHandlers.helper";
import {
  handleCasinoTableReply,
  handleQuickQuizReply,
  handleSambungKataReply,
} from "./miniGameReplyHandlers.helper";

export class InteractiveReplyService {
  constructor(
    private readonly game = gameService,
    private readonly role = roleGuard,
    private readonly tenant = tenantGuard,
    private readonly feature = featureGuard,
    private readonly redeemWizard = globalRedeemWizardService,
  ) {}

  async handleIncomingReply(socket: WASocket, message: WAMessage): Promise<boolean> {
    if (message.key.fromMe) return false;
    const chatJid = message.key.remoteJid;
    if (!chatJid || isStatusBroadcastJid(chatJid)) return false;

    const rawContext = parseRawMessageContext(socket, message);
    if (!rawContext?.text || rawContext.text.startsWith(env.COMMAND_PREFIX)) return false;

    const senderCandidates = getIdentityCandidateJids(rawContext.senderUserJid, rawContext.senderAltJids);
    const hasWizard = this.redeemWizard.hasSession(chatJid, senderCandidates);
    if (hasWizard && (!rawContext.isGroup || Boolean(rawContext.quoted))) {
      const isWizardSuperOwner =
        senderCandidates.some((jid) => this.role.isSuperOwner(jid)) ||
        (await this.role.resolveRole({
          chatJid: rawContext.chatJid,
          senderJid: rawContext.senderJid,
          senderAltJids: rawContext.senderAltJids,
          isGroup: rawContext.isGroup,
        })) === "SUPER_OWNER";
      if (isWizardSuperOwner) {
        return this.redeemWizard.handleIncomingReply({
          socket,
          chatJid,
          senderCandidates,
          text: rawContext.text,
          sendReply: async (replyText) => {
            await socket.sendMessage(chatJid, { text: replyText }, { quoted: message });
          },
        });
      }
    }

    if (!isGroupJid(chatJid)) return false;

    const quoted = rawContext.quoted;
    if (!quoted) return false;

    const deps = { game: this.game, role: this.role, tenant: this.tenant, feature: this.feature };

    if (await handleQuizReply(deps, socket, message, rawContext, quoted)) return true;
    if (await handleTicTacToeReply(deps, socket, message, rawContext, quoted)) return true;
    if (await handleQuickQuizReply(deps, socket, message, rawContext, quoted)) return true;
    if (await handleSambungKataReply(deps, socket, message, rawContext, quoted)) return true;
    if (await handleCasinoTableReply(deps, socket, message, rawContext, quoted)) return true;

    return false;
  }
}

export const interactiveReplyService = new InteractiveReplyService();
