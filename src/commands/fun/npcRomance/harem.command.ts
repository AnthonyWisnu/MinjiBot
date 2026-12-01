import {
  formatNpcRelationLabel,
  npcRomanceService,
} from "../../../services/fun/npcRomance.service";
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

export async function handleWaifuku(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const sub = (context.args[0] ?? "").trim().toLowerCase();

    if (sub === "utama" || sub === "primary" || sub === "set") {
      const targetQuery = context.args.slice(1).join(" ").trim();
      if (!targetQuery) {
        await context.reply("Format: `.waifuku utama <nomor/nama>`\nContoh: `.waifuku utama 2`");
        return;
      }
      const primary = await npcRomanceService.setPrimaryPartner(
        context.chatJid,
        sender,
        targetQuery,
      );
      await context.reply(
        `*${primary.name}* (${formatNpcRelationLabel(primary.relation)}) kini dijadikan *Pasangan Utama* dan tampil di *.profile*!`,
      );
      return;
    }

    if (sub === "belislot" || sub === "slot") {
      await handleWaifuSlot(context);
      return;
    }

    const ov = await npcRomanceService.getOverview(context.chatJid, sender);
    if (ov.partners.length === 0) {
      await context.reply(formatWaifukuEmpty(sender, ov), {
        mentions: ov.lockedByMemberJid ? [sender, ov.lockedByMemberJid] : [sender],
      });
      return;
    }

    await context.reply(formatWaifukuList(sender, ov), { mentions: [sender] });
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
