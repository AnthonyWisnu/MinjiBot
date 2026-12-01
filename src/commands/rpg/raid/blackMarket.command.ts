import {
  BLACK_MARKET_CATALOG,
  raidFarmBuffBountyService,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatBlackMarketOverviewMessage,
  formatBuffAktifMessage,
  formatBuyBuffMessage,
  formatUseBuffMessage,
} from "./blackMarket.formatter";
import { parseBuyBuffRequests, parseUseBuffArgs } from "./blackMarket.parser";
import { ensureActiveGroup, resolveSender } from "./raidContext";

async function handleBlackMarket(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const ov = await raidFarmBuffBountyService.getBlackMarketOverview(context.chatJid, senderJid);
    await context.reply(formatBlackMarketOverviewMessage(ov));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka Black Market."));
  }
}

async function handleBeliBuff(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  const parsed = parseBuyBuffRequests(context.argsText);
  if ("error" in parsed) {
    if (parsed.error === "empty") {
      const ids = BLACK_MARKET_CATALOG.map((b) => b.id).join(", ");
      await context.reply(
        [
          "Format: *.belibuff <item> [jml]* | *.belibuff all [jml]*",
          "Multi : *.belibuff jamukuat 2 perisaibaja 2*",
          `Item  : ${ids}`,
        ].join("\n"),
      );
      return;
    }
    await context.reply(parsed.error);
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.buyBlackMarketBuffBatch(
      context.chatJid,
      senderJid,
      parsed.requests,
    );
    await context.reply(formatBuyBuffMessage(res));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli buff Black Market."));
  }
}

async function handleBuffAktif(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const ov = await raidFarmBuffBountyService.getBlackMarketOverview(context.chatJid, senderJid);
    await context.reply(formatBuffAktifMessage(ov));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memeriksa buff aktif."));
  }
}

async function handleGunakan(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  const parsed = parseUseBuffArgs(context.args);
  if ("error" in parsed) {
    if (parsed.error === "empty") {
      const ids = BLACK_MARKET_CATALOG.map((b) => b.id).join(", ");
      await context.reply(
        [
          "Format: *.gunakan <item> [jml|all]* | *.gunakan all [jml|all]*",
          `Item  : ${ids}`,
          "Contoh: *.gunakan jamukuat 3* | *.gunakan all*",
        ].join("\n"),
      );
      return;
    }
    await context.reply(parsed.error);
    return;
  }

  try {
    const res = await raidFarmBuffBountyService.useBlackMarketBuffBatch(
      context.chatJid,
      senderJid,
      parsed.target,
      parsed.count,
    );
    await context.reply(formatUseBuffMessage(res, parsed.target));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengaktifkan buff."));
  }
}

export const blackMarketCommands: CommandDefinition[] = [
  { name: "blackmarket", aliases: ["bm", "pasargelap"], execute: handleBlackMarket },
  { name: "belibuff", aliases: ["buybuff", "belibm"], execute: handleBeliBuff },
  { name: "buffaktif", aliases: ["buff", "cekbuff"], execute: handleBuffAktif },
  { name: "gunakan", aliases: ["pakaibuff", "usebuff"], execute: handleGunakan },
];
