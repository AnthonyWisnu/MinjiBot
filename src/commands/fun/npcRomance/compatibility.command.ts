import {
  formatNpcRelationLabel,
  NPC_COMPAT_THRESHOLD,
  NPC_PROPOSE_COST,
  NPC_ROLL_COOLDOWN_MS,
  npcRomanceService,
} from "../../../services/fun/npcRomance.service";
import { avatarService } from "../../../services/media/avatar.service";
import { photoMemeService } from "../../../services/media/photoMeme.service";
import type { CommandContext } from "../../../types/command";
import type { NpcPartnerRelation } from "../../../services/rpg/rpgState";
import { formatCompactRupiah, formatRemainingDuration } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./npcRomanceContext";

function formatCompatibilityHelp(): string {
  return [
    uiHeader("KECOCOKAN KARAKTER NPC"),
    "Cek kecocokanmu dengan karakter anime, manga, atau game favorit.",
    "",
    uiSection("Contoh"),
    uiBullet("*.cocoknpc Frieren*"),
    uiBullet("*.cocoknpc Raiden Shogun*"),
    uiBullet("*.cocoknpc Gojo Satoru*"),
    uiBullet("*.cocoknpc Kafka*"),
    "",
    `_Skor >= ${String(NPC_COMPAT_THRESHOLD)}% bisa langsung ditembak lewat *.tembaknpc*._`,
    "_Lihat katalog game: *.kataloggame*_",
  ].join("\n");
}

function buildCompatibilityStatusLines(res: {
  claimedByOtherJid?: string | null;
  claimedByOtherRelation?: NpcPartnerRelation | null;
  alreadyOwnedBySelf?: boolean;
  lockedByMemberPartner?: boolean;
  canPropose?: boolean;
}): string[] {
  if (res.claimedByOtherJid) {
    const rel = formatNpcRelationLabel(res.claimedByOtherRelation ?? "pacar");
    return [uiField("Status", `Sudah dimiliki (${rel} ${tagOf(res.claimedByOtherJid)})`)];
  }
  if (res.alreadyOwnedBySelf) {
    return [uiField("Status", "Pasanganmu sendiri (ajak *.kencan*)")];
  }
  if (res.lockedByMemberPartner) {
    return [uiField("Status", "Terkunci (kamu sudah punya pasangan member asli)")];
  }
  if (res.canPropose) {
    return [
      uiBoldField("Status", `Cocok >= ${String(NPC_COMPAT_THRESHOLD)}%, siap ditembak`),
      uiField("Aksi", `Ketik *.tembaknpc* dalam 15 menit (${formatCompactRupiah(NPC_PROPOSE_COST)})`),
    ];
  }
  return [
    uiField("Status", `Belum tembus 90% (tunggu ${formatRemainingDuration(NPC_ROLL_COOLDOWN_MS)})`),
  ];
}

export async function executeNpcCompatibilityRoll(
  context: CommandContext,
  overrideQuery?: string,
): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const query = (overrideQuery ?? context.argsText).trim();
  if (!query) {
    await context.reply(formatCompatibilityHelp());
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await npcRomanceService.rollCompatibility(context.chatJid, sender, query);
    const mentions = [sender];
    if (res.claimedByOtherJid) mentions.push(res.claimedByOtherJid);

    const statusLines = buildCompatibilityStatusLines(res);
    const caption = [
      uiHeader("KECOCOKAN KARAKTER NPC"),
      uiField("Pemain", tagOf(sender)),
      uiBoldField("Karakter", res.character.name),
      uiField("Asal", res.character.sourceTitle),
      uiBoldField("Skor", `${String(res.score)}%`),
      "",
      `_${res.verdict}_`,
      ...statusLines,
    ].join("\n");

    const rawSocket = ((context as { socket?: unknown }).socket ?? {}) as {
      sendMessage?: (
        chatJid: string,
        content: { image: Buffer; caption: string; mentions?: string[] },
        options?: { quoted?: unknown },
      ) => Promise<unknown>;
    };

    if (typeof rawSocket.sendMessage === "function") {
      try {
        const avatarA = await avatarService.getAvatarWithFallback(
          context.socket,
          sender,
          context.senderAltJids,
        );
        const pushName = context.message.pushName?.trim();
        const nameA = pushName && pushName.length > 0 ? pushName : (sender.split("@")[0] ?? "Kamu");
        const card = await photoMemeService.renderShipCard({
          avatarA,
          avatarB: res.character.imageBuffer,
          nameA,
          nameB: res.character.name,
          percentage: res.score,
          verdict: res.verdict,
        });
        await rawSocket.sendMessage(
          context.chatJid,
          { image: card, caption, mentions },
          { quoted: context.message },
        );
        return;
      } catch {
        // Fallback ke balasan teks jika rendering kartu gagal
      }
    }

    await context.reply(caption, { mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari kecocokan karakter NPC."));
  }
}
