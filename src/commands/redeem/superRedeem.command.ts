import { parseCreateGlobalRedeemArgs } from "../../services/redeem/globalRedeem.parser";
import { globalRedeemService } from "../../services/redeem/globalRedeem.service";
import type { GlobalRedeemBroadcastReport } from "../../services/redeem/globalRedeem.types";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatUserSafeError } from "../../utils/userSafeError";
import { isSuperOwner } from "../member/admin/adminContext";
import { resolveSender } from "../rpg/expansion/expansionContext";
import {
  formatBroadcastReportReply,
  formatGlobalCodeCreatedReply,
  formatGlobalCodeInfoReply,
  formatGlobalCodeListReply,
  formatSuperRedeemHelp,
} from "./superRedeem.formatter";

export interface SuperRedeemCommandDeps {
  service?: typeof globalRedeemService;
}

function isHelpSubcommand(sub: string): boolean {
  return !sub || sub === "help" || sub === "panduan" || sub === "bantuan";
}

function shouldTreatAsCreateShorthand(args: readonly string[]): boolean {
  if (args.length < 2) return false;
  const second = (args[1] ?? "").trim().toLowerCase();
  return second.includes(":") || second.includes("=") || ["mystery", "acak", "nobc", "nohidetag"].includes(second);
}

/** Handler perintah Super Owner (.koderedeem) untuk membuat dan broadcast kode redeem event. */
export async function handleSuperRedeem(
  context: CommandContext,
  deps: SuperRedeemCommandDeps = {},
): Promise<void> {
  if (!isSuperOwner(context)) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Super Owner.");
    return;
  }

  const service = deps.service ?? globalRedeemService;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  if (isHelpSubcommand(sub)) {
    await context.reply(formatSuperRedeemHelp());
    return;
  }

  try {
    if (sub === "list" || sub === "daftar") {
      const records = await service.listCodes(15);
      await context.reply(formatGlobalCodeListReply(records));
      return;
    }

    if (sub === "info" || sub === "cek") {
      const targetCode = context.args[1];
      if (!targetCode) {
        await context.reply("Format: .koderedeem info <KODE>");
        return;
      }
      const record = await service.getCodeInfo(targetCode);
      await context.reply(formatGlobalCodeInfoReply(record));
      return;
    }

    if (sub === "stop" || sub === "hapus" || sub === "nonaktif" || sub === "tutup") {
      const targetCode = context.args[1];
      if (!targetCode) {
        await context.reply("Format: .koderedeem stop <KODE>");
        return;
      }
      const updated = await service.deactivateCode(targetCode);
      await context.reply(`Kode redeem event *${updated.code}* berhasil dinonaktifkan.`);
      return;
    }

    if (sub === "bc" || sub === "broadcast" || sub === "sebar") {
      const targetCode = context.args[1];
      if (!targetCode) {
        await context.reply("Format: .koderedeem bc <KODE> [nohidetag]");
        return;
      }
      const extras = context.args.slice(2).map((a) => a.toLowerCase());
      const useHidetag = !extras.includes("nohidetag") && !extras.includes("hidetag:off");
      const report = await service.broadcastEventCode({
        socket: context.socket,
        code: targetCode,
        useHidetag,
      });
      await context.reply(formatBroadcastReportReply(report));
      return;
    }

    const createArgs =
      sub === "buat" || sub === "create"
        ? context.args.slice(1)
        : shouldTreatAsCreateShorthand(context.args)
          ? context.args
          : null;

    if (!createArgs) {
      await context.reply(formatSuperRedeemHelp());
      return;
    }

    const sender = await resolveSender(context).catch(() => context.senderUserJid);
    const parsed = parseCreateGlobalRedeemArgs(createArgs, sender);
    const outcome = await service.createEventCode(parsed);

    let report: GlobalRedeemBroadcastReport | null = null;
    let broadcastError: string | undefined;
    if (outcome.autoBroadcast) {
      try {
        report = await service.broadcastEventCode({
          socket: context.socket,
          code: outcome.record.code,
          useHidetag: outcome.useHidetag,
        });
      } catch (err: unknown) {
        broadcastError = formatUserSafeError(err, "Gagal broadcast ke grup target.");
      }
    }

    await context.reply(
      formatGlobalCodeCreatedReply(outcome.record, outcome.rewards, report, broadcastError),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses kode redeem event."));
  }
}

export const superRedeemCommands: CommandDefinition[] = [
  {
    name: "koderedeem",
    aliases: ["sacode", "kodeevent", "buatkodeevent"],
    execute: handleSuperRedeem,
  },
];
