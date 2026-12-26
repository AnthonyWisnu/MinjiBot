import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiHeader, uiUsage } from "../../../utils/mobileUi";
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
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage(
          "MINJI AI",
          ".ai <pertanyaan>",
          [".ai jelaskan kenapa langit berwarna biru"],
          "Bisa juga kirim atau balas foto dengan *.ai <pertanyaan>*.",
        ),
      );
      return;
    }

    await runOpenRouterWithLimit(context, {
      persona: imageDataUrl ? "vision" : "assistant",
      prompt,
      imageDataUrl,
      headerTitle: imageDataUrl ? uiHeader("ANALISIS FOTO AI") : uiHeader("MINJI AI"),
    });
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memproses foto saat ini. Coba lagi sebentar."));
  }
}

async function handleSimi(context: CommandContext): Promise<void> {
  const prompt = resolveAiPrompt(context);
  if (!prompt) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("SIMI", ".simi <pesan>", [".simi halo minji lagi apa?"]));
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
