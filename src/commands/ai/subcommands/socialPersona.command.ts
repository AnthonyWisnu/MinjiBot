import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { memberProfileViewService } from "../../../services/member/memberProfileView.service";
import { parseRpgState } from "../../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { runOpenRouterWithLimit } from "./aiRunner";

async function handleRoastOrPuji(
  context: CommandContext,
  mode: "roast" | "puji",
): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply(`Perintah .${mode} hanya bisa digunakan di grup aktif.`);
    return;
  }

  try {
    const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
    const targetJid = rawTarget
      ? await identityResolverService.resolveCanonicalUserJid(
          context.socket,
          context.chatJid,
          rawTarget,
        )
      : await identityResolverService.resolveCanonicalUserJid(
          context.socket,
          context.chatJid,
          context.senderUserJid,
          context.senderAltJids,
        );

    const view =
      (await memberProfileViewService.getTargetProfile(context.chatJid, targetJid)) ??
      (await memberProfileViewService.getOwnProfile(context.chatJid, targetJid));

    const p = view.profile;
    const rpg = parseRpgState(p.rpgState);
    const totalAssets = p.moneyBalance + p.bankBalance;
    const statusAsmara = rpg.spouseJid
      ? "Sudah Menikah"
      : p.partnerJid
        ? "Punya Pacar"
        : "Jomblo";

    const profileSummary = [
      `Target: @${targetJid.split("@")[0] ?? targetJid}`,
      `Rank/Level: ${view.rank} (Lv.${String(p.level)})`,
      `Total Kekayaan: ${formatCompactRupiah(totalAssets)}`,
      `Poin: ${String(p.pointsBalance)}, Limit: ${String(p.limitBalance)}`,
      `Daily Streak: ${String(p.currentStreak)} hari`,
      `Menang/Main Game: ${String(p.totalGamesWon)}/${String(p.totalGamesPlayed)}`,
      `Status Asmara: ${statusAsmara}`,
      `Gelar: ${rpg.customTitle ?? "Belum punya gelar"}`,
      `Total Chat Grup: ${String(p.messageCount)} pesan`,
    ].join(" | ");

    await runOpenRouterWithLimit(context, {
      persona: mode,
      prompt:
        mode === "roast"
          ? `Buatkan roasting kocak yang ramah & aman buat teman grup dengan profil ini: ${profileSummary}`
          : `Buatkan pujian lebay yang lucu & bikin senyum buat teman grup dengan profil ini: ${profileSummary}`,
      headerTitle: mode === "roast" ? "*── [ MINJI ROASTING ] ──*" : "*── [ MINJI PUJIAN ] ──*",
      mentions: [targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal memproses .${mode}.`));
  }
}

export const socialPersonaCommands: CommandDefinition[] = [
  {
    name: "roast",
    execute: (context) => handleRoastOrPuji(context, "roast"),
  },
  {
    name: "puji",
    execute: (context) => handleRoastOrPuji(context, "puji"),
  },
];
