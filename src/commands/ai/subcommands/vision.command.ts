import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiHeader, uiUsage } from "../../../utils/mobileUi";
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
      context.markFailed?.("rejected");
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
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal membaca gambar saat ini. Coba lagi sebentar."));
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
        uiHeader("BACA TEKS FOTO"),
        uiUsage("BACA TEKS", ".baca (kirim/balas foto)", [".baca"], "Kirim atau balas foto/screenshot yang berisi teks."),
      ),
  },
  {
    name: "jelaskanfoto",
    execute: (context) =>
      handleVisionOnly(
        context,
        "vision",
        "Jelaskan secara jelas dan ringkas apa isi gambar ini.",
        uiHeader("ANALISIS FOTO"),
        uiUsage("JELASKAN FOTO", ".jelaskanfoto [pertanyaan]", [".jelaskanfoto apa isi grafik ini?"], "Kirim atau balas foto yang ingin dijelaskan."),
      ),
  },
];
