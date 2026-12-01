import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  extractOptionalVisionImage,
  resolveAiPrompt,
  runOpenRouterWithLimit,
} from "./aiRunner";

async function handleAssistantOrVision(context: CommandContext): Promise<void> {
  try {
    const imageDataUrl = await extractOptionalVisionImage(context);
    const prompt =
      resolveAiPrompt(context) ||
      (imageDataUrl ? "Jelaskan isi gambar ini dengan ringkas dan jelas." : "");

    if (!prompt) {
      await context.reply(
        "Tulis pertanyaan untuk AI (atau kirim/reply foto dengan *.ai <pertanyaan>*).\nContoh: *.ai jelaskan kenapa langit berwarna biru*",
      );
      return;
    }

    await runOpenRouterWithLimit(context, {
      persona: imageDataUrl ? "vision" : "assistant",
      prompt,
      imageDataUrl,
      headerTitle: imageDataUrl ? "*── [ MINJI AI VISION ] ──*" : "*── [ MINJI AI ] ──*",
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses foto untuk AI Vision."));
  }
}

async function handleSimi(context: CommandContext): Promise<void> {
  const prompt = resolveAiPrompt(context);
  if (!prompt) {
    await context.reply("Ketik pesan untuk ngobrol sama Simi.\nContoh: *.simi halo minji lagi apa?*");
    return;
  }
  await runOpenRouterWithLimit(context, { persona: "simi", prompt });
}

export const chatCommands: CommandDefinition[] = [
  {
    name: "ai",
    aliases: ["tanya", "gpt", "minji"],
    execute: handleAssistantOrVision,
  },
  {
    name: "simi",
    aliases: ["simsimi"],
    execute: handleSimi,
  },
];
