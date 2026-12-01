import type { CommandContext } from "../../../types/command";

export async function sendMediaOrText(
  context: CommandContext,
  imageBuffer: Buffer | null,
  caption: string,
): Promise<void> {
  if (imageBuffer) {
    await context.socket.sendMessage(
      context.chatJid,
      { image: imageBuffer, caption },
      { quoted: context.message },
    );
    return;
  }
  await context.reply(caption);
}
