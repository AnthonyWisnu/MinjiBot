import { chatMemoryService } from "../../../services/ai/chatMemory.service";
import { AI_MAX_CONTEXT_CHARS } from "../../../services/ai/openRouter.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { runOpenRouterWithLimit } from "./aiRunner";

async function handleRingkasChat(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah *.ringkas* hanya bisa digunakan di dalam grup aktif.");
    return;
  }

  const reqCount = context.args[0] ? Number.parseInt(context.args[0], 10) : 30;
  const count = Number.isInteger(reqCount) ? Math.max(5, Math.min(40, reqCount)) : 30;
  const { transcript, messageCount } = chatMemoryService.formatTranscript(context.chatJid, count);

  if (messageCount < 3) {
    await context.reply(
      "Belum cukup obrolan teks terbaru yang terekam di grup ini (minimal 3 chat sejak bot aktif).",
    );
    return;
  }

  await runOpenRouterWithLimit(context, {
    persona: "ringkas",
    prompt: `Ringkas ${String(messageCount)} pesan terakhir grup berikut:\n\n${transcript}`,
    maxPromptChars: AI_MAX_CONTEXT_CHARS,
    headerTitle: `RINGKASAN ${String(messageCount)} CHAT`,
  });
}

async function handleTanyaChat(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah *.tanyachat* hanya bisa digunakan di dalam grup aktif.");
    return;
  }

  const question = context.argsText.trim();
  if (!question) {
    await context.reply(
      uiUsage("TANYA OBROLAN GRUP", ".tanyachat <pertanyaan tentang obrolan tadi>", [
        ".tanyachat tadi bahas makan di mana?",
      ]),
    );
    return;
  }

  const { transcript, messageCount } = chatMemoryService.formatTranscript(context.chatJid, 40);
  if (messageCount === 0) {
    await context.reply("Belum ada obrolan teks terbaru yang terekam di grup ini.");
    return;
  }

  await runOpenRouterWithLimit(context, {
    persona: "tanyachat",
    prompt: `Pertanyaan: ${question}\n\nTranskrip obrolan terakhir:\n${transcript}`,
    maxPromptChars: AI_MAX_CONTEXT_CHARS,
    headerTitle: "TANYA OBROLAN GRUP",
  });
}

export const groupMemoryCommands: CommandDefinition[] = [
  {
    name: "ringkas",
    aliases: ["tldr"],
    execute: handleRingkasChat,
  },
  {
    name: "tanyachat",
    execute: handleTanyaChat,
  },
];
