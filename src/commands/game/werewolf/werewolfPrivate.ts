import { werewolfService } from "../../../services/game/werewolf.service";
import type { CommandContext } from "../../../types/command";
import { uiBullet, uiHeader } from "../../../utils/mobileUi";
import { formatNightResolutionMessage } from "./werewolf.formatter";
import { collectPlayerJids, parseSlotNumber } from "./werewolf.helpers";

export async function handlePrivateWerewolf(context: CommandContext): Promise<void> {
  const sub = (context.args[0] ?? "").trim().toLowerCase();
  const actionMap: Record<string, "bunuh" | "terawang" | "lindungi"> = {
    bunuh: "bunuh",
    kill: "bunuh",
    terawang: "terawang",
    see: "terawang",
    cek: "terawang",
    lindungi: "lindungi",
    guard: "lindungi",
    jaga: "lindungi",
  };

  const action = Object.hasOwn(actionMap, sub) ? actionMap[sub] : undefined;
  if (!action) {
    await context.reply(
      [
        uiHeader("AKSI MALAM WEREWOLF"),
        "Kirim perintah sesuai peranmu saat fase Malam:",
        uiBullet("*.ww bunuh <nomor>* · Werewolf"),
        uiBullet("*.ww terawang <nomor>* · Seer"),
        uiBullet("*.ww lindungi <nomor>* · Guardian"),
      ].join("\n"),
    );
    return;
  }

  const slot = parseSlotNumber(context.args[1]);
  if (!slot) {
    await context.reply(`Masukkan nomor pemain yang valid. Contoh: *.ww ${action} 2*`);
    return;
  }

  const candidateJids = [context.senderUserJid, context.senderJid, ...context.senderAltJids].filter(
    Boolean,
  );

  const result = await werewolfService.performNightAction(candidateJids, action, slot);
  await context.reply(result.dmReply);

  if (result.autoResolvedDay) {
    const groupText = formatNightResolutionMessage(result.autoResolvedDay);
    await context.socket.sendMessage(result.autoResolvedDay.groupJid, {
      text: groupText,
      mentions: collectPlayerJids(result.autoResolvedDay.session),
    });
  }
}
