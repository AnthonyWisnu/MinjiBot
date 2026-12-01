import {
  FARM_CROP_CATALOG,
  raidFarmBuffBountyService,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCommodityMarketMessage,
  formatFarmOverviewMessage,
  formatHarvestFarmMessage,
  formatPlantCropMessage,
  formatSellAllHarvestMessage,
  formatWaterFarmMessage,
} from "./farm.formatter";
import { ensureActiveGroup, resolveSender } from "./raidContext";

async function handleLadang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const ov = await raidFarmBuffBountyService.getFarmOverview(context.chatJid, senderJid);
    await context.reply(formatFarmOverviewMessage(ov));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka ladang."));
  }
}

async function handleTanam(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  const cropId = context.args[0];
  if (!cropId) {
    const ids = FARM_CROP_CATALOG.map((c) => c.id).join(", ");
    await context.reply(
      `Format: *.tanam <bibit> [jumlah]*\nBibit tersedia: ${ids}\nContoh: *.tanam kopi 3*`,
    );
    return;
  }

  const qty = context.args[1] ? Number.parseInt(context.args[1], 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah petak tanam harus berupa angka positif.");
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.plantCrop(
      context.chatJid,
      senderJid,
      cropId,
      qty,
    );
    await context.reply(formatPlantCropMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menanam bibit."));
  }
}

async function handleSiram(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await raidFarmBuffBountyService.waterFarm(context.chatJid, senderJid);
    await context.reply(formatWaterFarmMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyiram ladang."));
  }
}

async function handlePanenLadang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await raidFarmBuffBountyService.harvestFarm(context.chatJid, senderJid);
    await context.reply(formatHarvestFarmMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memanen ladang."));
  }
}

async function handlePasarHarga(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const { quotes, nextRefreshMs } = raidFarmBuffBountyService.getCommodityMarket();
  await context.reply(formatCommodityMarketMessage(quotes, nextRefreshMs));
}

async function handleJualSemua(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await raidFarmBuffBountyService.sellAllHarvest(context.chatJid, senderJid);
    await context.reply(formatSellAllHarvestMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjual hasil panen."));
  }
}

export const farmCommands: CommandDefinition[] = [
  { name: "ladang", aliases: ["kebun", "farm"], execute: handleLadang },
  { name: "tanam", aliases: ["plant", "tanambibit"], execute: handleTanam },
  { name: "siram", aliases: ["waterfarm", "siramkebun"], execute: handleSiram },
  { name: "panenladang", aliases: ["harvest", "panenkebun"], execute: handlePanenLadang },
  { name: "pasarharga", aliases: ["hargakomoditas", "hargapasar"], execute: handlePasarHarga },
  { name: "jualsemua", aliases: ["jualpanen", "sellharvest"], execute: handleJualSemua },
];
