import {
  formatNpcRelationLabel,
  npcRomanceService,
} from "../../../services/fun/npcRomance.service";
import { avatarService } from "../../../services/media/avatar.service";
import { waifuCardService } from "../../../services/media/waifuCard.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatPutusNpc,
  formatWaifukuEmpty,
  formatWaifukuList,
  formatWaifuSlotBought,
  formatWaifuSlotPrices,
} from "./harem.formatter";
import { ensureActiveGroup, resolveSender } from "./npcRomanceContext";

export async function handleWaifuSlot(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const arg = (context.args[0] ?? "").trim().toLowerCase();
    if (arg === "info" || arg === "harga") {
      await context.reply(formatWaifuSlotPrices());
      return;
    }

    const res = await npcRomanceService.buyExtraSlot(context.chatJid, sender);
    await context.reply(formatWaifuSlotBought(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli slot pasangan NPC."));
  }
}

export interface WaifukuCommandDeps {
  romanceService?: Pick<
    typeof npcRomanceService,
    "getOverview" | "setPrimaryPartner" | "buyExtraSlot"
  >;
  cardService?: Pick<typeof waifuCardService, "renderCard">;
  avatars?: Pick<typeof avatarService, "fetchUserAvatar">;
}

export async function handleWaifuku(
  context: CommandContext,
  deps: WaifukuCommandDeps = {},
): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const romanceSvc = deps.romanceService ?? npcRomanceService;
  const cardSvc = deps.cardService ?? waifuCardService;
  const avatarSvc = deps.avatars ?? avatarService;

  try {
    const sender = await resolveSender(context);
    const sub = (context.args[0] ?? "").trim().toLowerCase();

    if (sub === "utama" || sub === "primary" || sub === "set") {
      const targetQuery = context.args.slice(1).join(" ").trim();
      if (!targetQuery) {
        await context.reply("Format: `.waifuku utama <nomor/nama>`\nContoh: `.waifuku utama 2`");
        return;
      }
      const primary = await romanceSvc.setPrimaryPartner(context.chatJid, sender, targetQuery);
      await context.reply(
        `*${primary.name}* (${formatNpcRelationLabel(primary.relation)}) kini dijadikan *Pasangan Utama* dan tampil di *.profile*!`,
      );
      return;
    }

    if (sub === "belislot" || sub === "slot") {
      const slicedArgs = context.args.slice(1);
      await handleWaifuSlot({
        ...context,
        args: slicedArgs,
        argsText: slicedArgs.join(" "),
      });
      return;
    }

    const ov = await romanceSvc.getOverview(context.chatJid, sender);
    if (ov.partners.length === 0) {
      await context.reply(formatWaifukuEmpty(sender, ov), {
        mentions: ov.lockedByMemberJid ? [sender, ov.lockedByMemberJid] : [sender],
      });
      return;
    }

    const caption = formatWaifukuList(sender, ov);
    const ownerAvatar = await avatarSvc
      .fetchUserAvatar(context.socket, sender, [context.senderUserJid, ...context.senderAltJids])
      .catch(() => null);
    const pushName = context.message.pushName?.trim();
    const ownerName =
      pushName && pushName.length > 0 ? pushName : (sender.split("@")[0] ?? "Member");

    try {
      const cardBuffer = await cardSvc.renderCard({
        ownerName,
        ownerLevel: ov.ownerLevel,
        maxSlots: ov.maxSlots,
        primaryKey: ov.primary?.characterKey ?? null,
        partners: ov.partners,
        ownerAvatarBuffer: ownerAvatar,
      });
      await context.socket.sendMessage(
        context.chatJid,
        { image: cardBuffer, caption, mentions: [sender] },
        { quoted: context.message },
      );
    } catch {
      await context.reply(caption, { mentions: [sender] });
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat daftar pasangan NPC."));
  }
}

export async function handlePutusNpc(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await npcRomanceService.breakupNpcPartner(
      context.chatJid,
      sender,
      context.argsText.trim() || undefined,
    );
    await context.reply(formatPutusNpc(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengakhiri hubungan NPC."));
  }
}
