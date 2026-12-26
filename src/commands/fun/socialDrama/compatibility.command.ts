import { socialDramaService } from "../../../services/fun/socialDrama.service";
import { avatarService } from "../../../services/media/avatar.service";
import { photoMemeService } from "../../../services/media/photoMeme.service";
import type { CommandContext } from "../../../types/command";
import { uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { executeNpcCompatibilityRoll } from "../npcRomance.command";
import { ensureDramaGroup, resolvePairTargets, tagOf } from "./socialDramaContext";

export async function handleCekCocok(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".cekcocok"))) return;
  try {
    const pair = await resolvePairTargets(context);
    if (!pair) {
      if (context.argsText.trim().length > 0) {
        await executeNpcCompatibilityRoll(context);
        return;
      }
      await context.reply(
        uiUsage("TES KECOCOKAN", ".cekcocok @anggota1 @anggota2", [
          ".cekcocok @anggota1 @anggota2",
          ".cekcocok Frieren (karakter NPC)",
        ]),
      );
      return;
    }
    const [a, b] = pair;
    const compat = socialDramaService.computeCompatibility(a, b);
    await context.reply(
      [
        uiHeader("TES KECOCOKAN"),
        uiField("Pasangan", `${tagOf(a)} & ${tagOf(b)}`),
        uiField("Skor", compat.bar),
        uiField("Hasil", compat.verdict),
      ].join("\n"),
      { mentions: [a, b] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung kecocokan."));
  }
}

export async function handleShip(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".ship"))) return;
  try {
    const pair = await resolvePairTargets(context);
    if (!pair) {
      if (context.argsText.trim().length > 0) {
        await executeNpcCompatibilityRoll(context);
        return;
      }
      await context.reply(
        uiUsage("KARTU SHIP", ".ship @anggota1 @anggota2", [
          ".ship @anggota1 @anggota2",
          ".ship Frieren (karakter NPC)",
        ]),
      );
      return;
    }
    const [a, b] = pair;
    const compat = socialDramaService.computeCompatibility(a, b);
    const [avatarA, avatarB] = await Promise.all([
      avatarService.getAvatarWithFallback(context.socket, a),
      avatarService.getAvatarWithFallback(context.socket, b),
    ]);

    const card = await photoMemeService.renderShipCard({
      avatarA,
      avatarB,
      nameA: tagOf(a),
      nameB: tagOf(b),
      percentage: compat.percentage,
      verdict: compat.verdict,
    });

    await context.socket.sendMessage(
      context.chatJid,
      {
        image: card,
        mimetype: "image/png",
        caption: `*SHIP:* ${tagOf(a)} x ${tagOf(b)} (*${String(compat.percentage)}%*)`,
        mentions: [a, b],
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat kartu Ship."));
  }
}
