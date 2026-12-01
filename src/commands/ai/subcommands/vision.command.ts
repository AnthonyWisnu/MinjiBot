import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { extractOptionalVisionImage, runOpenRouterWithLimit } from "./aiRunner";

async function handleVisionOnly(
  context: CommandContext,
  persona: "ocr" | "vision",
  defaultPrompt: string,
  headerTitle: string,
  usageMsg: string,
): Promise<void> {
  try {
    const imageDataUrl = await extractOptionalVisionImage(context);
    if (!imageDataUrl) {
      await context.reply(usageMsg);
      return;
    }
    const prompt = context.argsText.trim() || defaultPrompt;
    await runOpenRouterWithLimit(context, {
      persona,
      prompt,
      imageDataUrl,
      headerTitle,
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membaca gambar dengan AI."));
  }
}

export const visionCommands: CommandDefinition[] = [
  {
    name: "ocr",
    aliases: ["baca"],
    execute: (context) =>
      handleVisionOnly(
        context,
        "ocr",
        "Baca dan salin seluruh teks yang ada pada gambar ini secara rapi.",
        "*── [ OCR BACA TEKS FOTO ] ──*",
        "Kirim atau reply foto/screenshot dengan perintah *.ocr* atau *.baca*.",
      ),
  },
  {
    name: "jelaskanfoto",
    execute: (context) =>
      handleVisionOnly(
        context,
        "vision",
        "Jelaskan secara jelas dan ringkas apa isi gambar ini.",
        "*── [ ANALISIS FOTO AI ] ──*",
        "Kirim atau reply foto dengan perintah *.jelaskanfoto [pertanyaan]*.",
      ),
  },
];
