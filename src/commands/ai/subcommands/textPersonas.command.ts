import {
  AI_MAX_CONTEXT_CHARS,
  AI_MAX_PROMPT_CHARS,
  type AiPersona,
} from "../../../services/ai/openRouter.service";
import type { CommandDefinition } from "../../../types/command";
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
    "*── [ PANTUN AI ] ──*",
    "Format: *.pantunai <topik>*\nContoh: *.pantunai gajian telat*",
  ),
  createTextPersonaCommand(
    "cerpen",
    "cerpen",
    "*── [ CERPEN AI ] ──*",
    "Format: *.cerpen <tema>*\nContoh: *.cerpen kucing jadi presiden*",
  ),
  createTextPersonaCommand(
    "curhat",
    "curhat",
    "*── [ RUANG CURHAT ] ──*",
    "Format: *.curhat <ceritamu>*\nContoh: *.curhat capek banget kerja hari ini*",
  ),
  createTextPersonaCommand(
    "debat",
    "debat",
    "*── [ LAWAN DEBAT AI ] ──*",
    "Format: *.debat <topik/pernyataan>*\nContoh: *.debat bubur diaduk lebih enak*",
  ),
  createTextPersonaCommand(
    "koding",
    "koding",
    "*── [ ASISTEN KODING ] ──*",
    "Format: *.koding <pertanyaan>*\nContoh: *.koding bedanya let dan const di JS*",
  ),
  createTextPersonaCommand(
    "perbaiki",
    "perbaiki",
    "*── [ PERBAIKAN TEKS ] ──*",
    "Format: *.perbaiki <teks>* (atau reply pesan yang ingin dirapikan).",
    undefined,
    1_400,
  ),
  createTextPersonaCommand(
    "summarize",
    "summarize",
    "*── [ RINGKASAN TEKS ] ──*",
    "Format: *.summarize <teks panjang>* (atau reply pesan panjang).",
    undefined,
    AI_MAX_CONTEXT_CHARS,
  ),
  createTextPersonaCommand(
    "ide",
    "ide",
    "*── [ BRAINSTORM IDE ] ──*",
    "Format: *.ide <topik>*\nContoh: *.ide bisnis modal kecil untuk mahasiswa*",
  ),
];
