import { teamWarService } from "../../../services/game/teamWar.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { formatAttackOutcomeReply } from "./teamWar.formatter";
import { resolveSender } from "./teamWar.helpers";

export async function handleAttack(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah .attack hanya bisa digunakan di grup aktif.");
    return;
  }

  try {
    const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
    if (!rawTarget) {
      await context.reply("Tag atau reply lawan yang ingin diserang! Contoh: *.attack @lawan*");
      return;
    }

    const attackerJid = await resolveSender(context);
    const targetJid = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      rawTarget,
    );

    const outcome = await teamWarService.attackEnemy(context.chatJid, attackerJid, targetJid);
    const reply = formatAttackOutcomeReply(outcome);
    await context.reply(reply.text, { mentions: reply.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melancarkan serangan."));
  }
}
