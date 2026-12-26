import { normalizeToolType } from "../../../services/rpg/rpgCatalog";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { ToolType } from "../../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCraftResultMessage,
  formatEnchantOverviewMessage,
  formatEnchantRollResult,
  formatForgeCatalogMessage,
  formatRepairResultMessage,
  formatUpgradeResultMessage,
} from "./forge.formatter";
import { ensureActiveRpgGroup, resolveRpgSender } from "./rpgInfiniteContext";

function parseUpgradeStepToken(raw: string | undefined): number | "max" | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "max" || norm === "maks" || norm === "all" || norm === "semua") return "max";
  if (!/^\d+$/.test(norm)) return null;
  const parsed = Number.parseInt(norm, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

async function handleForge(context: CommandContext, mode: "craft" | "upgrade"): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawArg0 = (context.args[0] ?? "").trim().toLowerCase();
  const rawArg1 = (context.args[1] ?? "").trim().toLowerCase();
  const isCraftAll = mode === "craft" && (rawArg0 === "all" || rawArg0 === "semua");

  let tool = normalizeToolType(rawArg0);
  let upgradeSteps: number | "max" = 1;
  if (mode === "upgrade") {
    if (tool && rawArg1) {
      const parsed = parseUpgradeStepToken(rawArg1);
      if (parsed === null) {
        await context.reply("Jumlah upgrade harus angka positif atau 'max'. Contoh: .upgrade sword 3 atau .upgrade sword max");
        return;
      }
      upgradeSteps = parsed;
    } else if (!tool && rawArg1) {
      const toolSecond = normalizeToolType(rawArg1);
      const parsedFirst = parseUpgradeStepToken(rawArg0);
      if (toolSecond && parsedFirst !== null) {
        tool = toolSecond;
        upgradeSteps = parsedFirst;
      }
    }
  }

  if (!isCraftAll && !tool) {
    if (mode === "upgrade") {
      try {
        const sender = await resolveRpgSender(context);
        const inv = await rpgInfiniteService.getInventory(context.chatJid, sender);
        await context.reply(formatForgeCatalogMessage(mode, inv.tools));
        return;
      } catch {
        // Fallback ke katalog default jika gagal resolve profil pengirim
      }
    }
    await context.reply(formatForgeCatalogMessage(mode));
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    if (mode === "craft") {
      const craftTarget: ToolType | "all" | null = isCraftAll ? "all" : tool;
      if (!craftTarget) return;
      const res = await rpgInfiniteService.craftToolsBatch(context.chatJid, sender, craftTarget);
      await context.reply(formatCraftResultMessage(res));
      return;
    }
    if (!tool) return;
    const res = await rpgInfiniteService.upgradeToolBatch(context.chatJid, sender, tool, upgradeSteps);
    await context.reply(formatUpgradeResultMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal memproses .${mode}.`));
  }
}

async function handleRepair(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  let target: ToolType | "all" = "all";
  if (rawArg && rawArg !== "all" && rawArg !== "semua") {
    const parsedTool = normalizeToolType(rawArg);
    if (!parsedTool) {
      await context.reply(
        uiUsage("PERBAIKI ALAT", ".repair [sword|armor|pickaxe|fishingrod|all]", [
          ".repair all",
          ".repair sword",
        ]),
      );
      return;
    }
    target = parsedTool;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.repairTools(context.chatJid, sender, target);
    await context.reply(formatRepairResultMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memperbaiki alat."));
  }
}

async function handleEnchant(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroupIfActive(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  try {
    const sender = await resolveRpgSender(context);
    if (!rawArg || rawArg === "list" || rawArg === "info" || rawArg === "daftar") {
      const ov = await rpgInfiniteService.getEnchantOverview(context.chatJid, sender);
      await context.reply(formatEnchantOverviewMessage(ov));
      return;
    }
    const arg1 = (context.args[1] ?? "").trim().toLowerCase();
    const useStone = arg1 === "batu" || arg1 === "batutempa" || arg1 === "stone" || arg1 === "alkemis";
    const tool = normalizeToolType(rawArg);
    if (!tool) {
      await context.reply("Alat tidak dikenal! Pilih: sword, armor, pickaxe, atau fishingrod.\nContoh: .enchant sword batu");
      return;
    }
    const res = await rpgInfiniteService.enchantTool(context.chatJid, sender, tool, useStone);
    await context.reply(formatEnchantRollResult(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menempakan enchant alat."));
  }
}

async function ensureActiveGroupIfActive(context: CommandContext): Promise<boolean> {
  return ensureActiveRpgGroup(context);
}

export const forgeCommands: CommandDefinition[] = [
  { name: "craft", execute: (ctx) => handleForge(ctx, "craft") },
  { name: "upgrade", execute: (ctx) => handleForge(ctx, "upgrade") },
  { name: "enchant", aliases: ["tempa", "tempaalat"], execute: handleEnchant },
  { name: "repair", aliases: ["perbaikialat"], execute: handleRepair },
];
