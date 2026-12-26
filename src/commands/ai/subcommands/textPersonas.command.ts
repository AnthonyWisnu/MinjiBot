import {
  AI_MAX_CONTEXT_CHARS,
  AI_MAX_PROMPT_CHARS,
  type AiPersona,
} from "../../../services/ai/openRouter.service";
import type { CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { resolveAiPrompt, runOpenRouterWithLimit } from "./aiRunner";

function createTextPersonaCommand(
  name: string,
  persona: AiPersona,
  headerTitle: string,
  usage: string,
  aliases?: string[],
  maxPromptChars = AI_MAX_PROMPT_CHARS,
): CommandDefinition {
  return {
    name,
    aliases,
    execute: async (context) => {
      const prompt = resolveAiPrompt(context, maxPromptChars);
      if (!prompt) {
        await context.reply(usage);
        return;
      }
      await runOpenRouterWithLimit(context, {
        persona,
        prompt,
        headerTitle,
        maxPromptChars,
      });
    },
  };
}

export const textPersonaCommands: CommandDefinition[] = [
  createTextPersonaCommand(
    "pantunai",
    "pantunai",
    "PANTUN AI",
    uiUsage("PANTUN AI", ".pantunai <topik>", [".pantunai gajian telat"]),
  ),
  createTextPersonaCommand(
    "cerpen",
    "cerpen",
    "CERPEN AI",
    uiUsage("CERPEN AI", ".cerpen <tema>", [".cerpen kucing jadi presiden"]),
  ),
  createTextPersonaCommand(
    "curhat",
    "curhat",
    "RUANG CURHAT",
    uiUsage("RUANG CURHAT", ".curhat <ceritamu>", [".curhat capek banget kerja hari ini"]),
  ),
  createTextPersonaCommand(
    "debat",
    "debat",
    "LAWAN DEBAT AI",
    uiUsage("LAWAN DEBAT AI", ".debat <topik>", [".debat bubur diaduk lebih enak"]),
  ),
  createTextPersonaCommand(
    "koding",
    "koding",
    "ASISTEN KODING",
    uiUsage("ASISTEN KODING", ".koding <pertanyaan>", [".koding bedanya let dan const di JS"]),
  ),
  createTextPersonaCommand(
    "perbaiki",
    "perbaiki",
    "PERBAIKAN TEKS",
    uiUsage(
      "PERBAIKAN TEKS",
      ".perbaiki <teks>",
      [".perbaiki besok kita meeting jam 9 pagi ya"],
      "Bisa juga membalas pesan yang ingin dirapikan.",
    ),
    undefined,
    1_400,
  ),
  createTextPersonaCommand(
    "summarize",
    "summarize",
    "RINGKASAN TEKS",
    uiUsage(
      "RINGKASAN TEKS",
      ".summarize <teks panjang>",
      [".summarize <tempel teks panjang di sini>"],
      "Bisa juga membalas pesan panjang dengan *.summarize*.",
    ),
    undefined,
    AI_MAX_CONTEXT_CHARS,
  ),
  createTextPersonaCommand(
    "ide",
    "ide",
    "BRAINSTORM IDE",
    uiUsage("BRAINSTORM IDE", ".ide <topik>", [".ide bisnis modal kecil untuk mahasiswa"]),
  ),
];
