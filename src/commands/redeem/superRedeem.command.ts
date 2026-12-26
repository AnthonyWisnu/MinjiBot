import { parseCreateGlobalRedeemArgs } from "../../services/redeem/globalRedeem.parser";
import { globalRedeemService } from "../../services/redeem/globalRedeem.service";
import type { CreateGlobalRedeemInput, GlobalRedeemBroadcastReport } from "../../services/redeem/globalRedeem.types";
import {
  parseEditGlobalRedeemArgs,
  parseGlobalRedeemFormText,
} from "../../services/redeem/globalRedeemForm.parser";
import { globalRedeemWizardService } from "../../services/redeem/globalRedeemWizard.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { getIdentityCandidateJids } from "../../utils/jid";
import { uiUsage } from "../../utils/mobileUi";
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
import {
  formatGlobalCodeEditedReply,
  formatSuperRedeemCatalogReply,
  formatSuperRedeemCopyForm,
} from "./superRedeemCatalog.formatter";

export interface SuperRedeemCommandDeps {
  service?: typeof globalRedeemService;
  wizard?: typeof globalRedeemWizardService;
}

function shouldTreatAsCreateShorthand(args: readonly string[]): boolean {
  if (args.length < 2) return false;
  const second = (args[1] ?? "").trim().toLowerCase();
  return (
    second.includes(":") || second.includes("=") ||
    ["mystery", "acak", "bc", "nobc", "hidetag", "nohidetag", "preview", "cek"].includes(second)
  );
}

async function createAndMaybeBroadcast(
  context: CommandContext,
  service: typeof globalRedeemService,
  parsed: CreateGlobalRedeemInput,
): Promise<void> {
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
}

/** Handler perintah Super Owner (.koderedeem) untuk wizard, form, edit, list, dan broadcast kode event. */
export async function handleSuperRedeem(
  context: CommandContext,
  deps: SuperRedeemCommandDeps = {},
): Promise<void> {
  if (!isSuperOwner(context)) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Pemilik Bot.");
    return;
  }
  const service = deps.service ?? globalRedeemService;
  const wizard = deps.wizard ?? globalRedeemWizardService;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  if (!sub || ["help", "panduan", "bantuan"].includes(sub)) {
    await context.reply(formatSuperRedeemHelp());
    return;
  }
  if (sub === "form" || sub === "template") {
    await context.reply(formatSuperRedeemCopyForm());
    return;
  }
  if (sub === "katalog" || sub === "item" || sub === "items") {
    await context.reply(formatSuperRedeemCatalogReply());
    return;
  }

  const sender = await resolveSender(context).catch(() => context.senderUserJid);
  const ownerCandidates = getIdentityCandidateJids(sender, [context.senderUserJid, ...context.senderAltJids]);
  if (sub === "wizard" || ((sub === "buat" || sub === "create") && context.args.length === 1)) {
    await context.reply(wizard.startWizard(context.chatJid, ownerCandidates, sender));
    return;
  }

  try {
    if (sub === "list" || sub === "daftar") {
      await context.reply(formatGlobalCodeListReply(await service.listCodes(15)));
      return;
    }
    if (sub === "info" || sub === "cek") {
      if (!context.args[1]) {
        await context.reply(uiUsage("INFO KODE REDEEM", ".koderedeem info <KODE>", [".koderedeem info WEEKEND"]));
        return;
      }
      await context.reply(formatGlobalCodeInfoReply(await service.getCodeInfo(context.args[1])));
      return;
    }
    if (sub === "edit" || sub === "ubah") {
      const patch = parseEditGlobalRedeemArgs(context.args[1], context.args.slice(2));
      const updated = await service.editEventCode(patch);
      await context.reply(formatGlobalCodeEditedReply(updated.record, updated.rewards));
      return;
    }
    if (["stop", "hapus", "nonaktif", "tutup"].includes(sub)) {
      if (!context.args[1]) {
        await context.reply(uiUsage("NONAKTIFKAN KODE", ".koderedeem stop <KODE>", [".koderedeem stop WEEKEND"]));
        return;
      }
      const updated = await service.deactivateCode(context.args[1]);
      await context.reply(`Kode redeem event *${updated.code}* berhasil dinonaktifkan.`);
      return;
    }
    if (["bc", "broadcast", "sebar"].includes(sub)) {
      if (!context.args[1]) {
        await context.reply(
          uiUsage("BROADCAST KODE", ".koderedeem bc <KODE> [hidetag]", [".koderedeem bc WEEKEND"]),
        );
        return;
      }
      const extras = context.args.slice(2).map((a) => a.toLowerCase());
      const useHidetag =
        !extras.includes("nohidetag") &&
        !extras.includes("hidetag:off") &&
        (extras.includes("hidetag") || extras.includes("hidetag:on"));
      const report = await service.broadcastEventCode({
        socket: context.socket,
        code: context.args[1],
        useHidetag,
      });
      await context.reply(formatBroadcastReportReply(report));
      return;
    }

    if (context.argsText.includes("\n")) {
      const { input, skipPreview } = parseGlobalRedeemFormText(context.argsText, sender);
      if (!skipPreview) {
        await context.reply(wizard.startPreview(context.chatJid, ownerCandidates, input));
        return;
      }
      await createAndMaybeBroadcast(context, service, input);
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

    const wantsPreview = createArgs.some((a) => ["preview", "cek"].includes(a.toLowerCase()));
    const parsed = parseCreateGlobalRedeemArgs(createArgs, sender);
    if (wantsPreview) {
      await context.reply(wizard.startPreview(context.chatJid, ownerCandidates, parsed));
      return;
    }
    await createAndMaybeBroadcast(context, service, parsed);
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
