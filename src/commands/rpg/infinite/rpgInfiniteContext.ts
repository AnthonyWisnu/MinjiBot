import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { SHOP_ITEM_MAP } from "../../../services/rpg/rpgCatalog";
import type { CommandContext } from "../../../types/command";

export async function ensureActiveRpgGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

export async function resolveRpgSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export function formatItemList(items: Record<string, number>): string {
  const entries = Object.entries(items).filter(([, qty]) => qty > 0);
  if (entries.length === 0) return "-";
  return entries
    .map(([id, qty]) => {
      const label = SHOP_ITEM_MAP.get(id)?.label ?? id;
      return `${label} x${String(qty)}`;
    })
    .join(", ");
}
