import {
  baileysNativeService,
  buildOwnerVCard,
  buildVCard,
} from "../../../services/group/baileysNative.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function sendVCardMessage(
  context: CommandContext,
  card: { displayName: string; vcard: string },
): Promise<void> {
  await context.socket.sendMessage(
    context.chatJid,
    {
      contacts: {
        displayName: card.displayName,
        contacts: [{ displayName: card.displayName, vcard: card.vcard }],
      },
    },
    { quoted: context.message },
  );
}

async function handleLokasi(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    await context.reply(uiUsage("LOKASI", ".lokasi <nama tempat/kota>", [".lokasi Monas Jakarta"]));
    return;
  }

  try {
    const loc = await baileysNativeService.geocodeLocation(query);
    await context.socket.sendMessage(
      context.chatJid,
      {
        location: {
          degreesLatitude: loc.latitude,
          degreesLongitude: loc.longitude,
          name: loc.name,
          address: loc.address,
        },
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari koordinat lokasi."));
  }
}

async function handleKontakOwner(context: CommandContext): Promise<void> {
  try {
    await sendVCardMessage(context, buildOwnerVCard());
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengirim kartu kontak Owner."));
  }
}

async function handleBuatKontak(context: CommandContext): Promise<void> {
  const raw = context.argsText.trim();
  const [namePart, phonePart] = raw.split("|").map((s) => s.trim());
  if (!namePart || !phonePart) {
    await context.reply(
      uiUsage("BUAT KONTAK", ".buatkontak <nama> | <nomor>", [
        ".buatkontak Admin Grup | 081234567890",
      ]),
    );
    return;
  }

  try {
    await sendVCardMessage(context, buildVCard(namePart, phonePart));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat kartu kontak vCard."));
  }
}

export const nativeContactLocationCommands: CommandDefinition[] = [
  { name: "lokasi", aliases: ["maps", "peta", "loc"], execute: handleLokasi },
  {
    name: "kontakowner",
    aliases: ["owner", "ownercontact", "vcardowner"],
    execute: handleKontakOwner,
  },
  { name: "buatkontak", aliases: ["vcard", "kontak"], execute: handleBuatKontak },
];
