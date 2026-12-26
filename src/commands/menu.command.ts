import { avatarService } from "../services/media/avatar.service";
import { menuService } from "../services/menu/menu.service";
import type { CommandContext, CommandDefinition } from "../types/command";
import { uiBoldField, uiField, uiHeader } from "../utils/mobileUi";

export { createFeatureSearchCommands } from "./menu/featureSearch.command";

export const menuCommands: CommandDefinition[] = [
  { name: "menu", execute: handleMenu },
  { name: "ownermenu", execute: handleOwnerMenu },
  { name: "tenantmenu", execute: handleTenantMenu },
  { name: "featuremenu", execute: handleFeatureMenu },
  { name: "whoami", execute: handleWhoami },
];

async function handleMenu(context: CommandContext): Promise<void> {
  const menuText = await menuService.buildMenu(context);
  const avatar = await avatarService.getAvatarWithFallback(
    context.socket,
    context.senderUserJid,
    context.senderAltJids,
  );

  try {
    if (typeof context.socket.sendMessage === "function" && avatar.length > 0) {
      await context.socket.sendMessage(
        context.chatJid,
        {
          image: avatar,
          caption: menuText,
          mentions: [context.senderUserJid],
        },
        { quoted: context.message },
      );
      return;
    }
  } catch {
    // Fall back to text reply if media message sending encounters an issue
  }

  await context.reply(menuText, { mentions: [context.senderUserJid] });
}

async function handleOwnerMenu(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;
  await context.reply(menuService.buildOwnerMenu());
}

async function handleTenantMenu(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;
  await context.reply(menuService.buildTenantOwnerMenu());
}

async function handleFeatureMenu(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;
  await context.reply(menuService.buildFeatureMenu());
}

async function handleWhoami(context: CommandContext): Promise<void> {
  if (
    context.role !== "SUPER_OWNER" &&
    context.role !== "TENANT_OWNER" &&
    context.role !== "TENANT_ADMIN"
  ) {
    await context.reply("Perintah *.whoami* hanya untuk Admin atau Pemilik Grup.");
    return;
  }

  const roleLabels: Record<string, string> = {
    SUPER_OWNER: "Pemilik Bot",
    TENANT_OWNER: "Pemilik Grup",
    TENANT_ADMIN: "Admin Grup",
    MEMBER: "Anggota",
  };

  await context.reply(
    [
      uiHeader("INFO AKUN"),
      uiField("Chat", context.chatJid),
      uiField("Pengirim", context.senderUserJid),
      uiBoldField("Peran", roleLabels[context.role] ?? context.role),
      uiField("Di Grup", context.isGroup ? "Ya" : "Tidak"),
    ].join("\n"),
  );
}

async function ensureSuperOwner(context: CommandContext): Promise<boolean> {
  if (context.role === "SUPER_OWNER") return true;
  await context.reply("Perintah ini hanya dapat digunakan oleh Pemilik Bot.");
  return false;
}
