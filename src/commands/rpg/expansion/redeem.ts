import { AppUserError } from "../../../errors/appUserError";
import { globalRedeemService } from "../../../services/redeem/globalRedeem.service";
import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { parseBigIntAmountOrAll } from "../../../utils/currency";
import { getIdentityCandidateJids } from "../../../utils/jid";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { isSuperOwner } from "../../member/admin/adminContext";
import {
  formatGlobalCodeListReply,
  formatGlobalRedeemSuccessReply,
} from "../../redeem/superRedeem.formatter";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";
import {
  formatCombinedRedeemListReply,
  formatGroupRedeemCreatedReply,
  formatGroupRedeemSuccessReply,
} from "./redeem.formatter";

export interface RedeemCommandDeps {
  expansionService?: Pick<typeof rpgExpansionService, "redeemCode" | "listRedeemCodes">;
  globalService?: Pick<typeof globalRedeemService, "redeemCode" | "listActiveCodesForGroup" | "listCodes">;
}

export async function handleBuatKode(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const allowed = context.role === "SUPER_OWNER" || context.role === "TENANT_OWNER";
  if (!allowed) {
    await context.reply("Hanya Pemilik Grup atau Pemilik Bot yang dapat membuat kode redeem.");
    return;
  }

  const rawCode = context.args[0];
  const rawLimit = context.args[1];
  const rawMoney = context.args[2];
  const extras = context.args.slice(3).map((arg) => arg.toLowerCase());
  const rawMaxClaims = extras[0] && /^\d+$/.test(extras[0]) ? extras.shift() : undefined;

  if (!rawCode || !rawLimit || !rawMoney) {
    await context.reply(
      uiUsage("BUAT KODE REDEEM", ".buatkode <kode> <limit> <uang> [kuota] [kas|dompet]", [
        ".buatkode BAGIBAGI 5 25jt 30",
      ]),
    );
    return;
  }
  if (
    extras.some((arg) => !["kas", "dompet", "event"].includes(arg)) ||
    (extras.includes("kas") && extras.includes("dompet"))
  ) {
    await context.reply(
      "Pilih sumber hadiah *kas* atau *dompet*. Tambahkan *event* khusus untuk grup non-kompetisi.",
    );
    return;
  }

  const rewardLimit = Number.parseInt(rawLimit, 10);
  const parsedMoney = rawMoney === "0" ? 0n : parseBigIntAmountOrAll(rawMoney);
  const maxClaims = rawMaxClaims ? Number.parseInt(rawMaxClaims, 10) : 20;

  if (!Number.isInteger(rewardLimit) || parsedMoney === null || parsedMoney === "all") {
    await context.reply(
      "Format angka salah.\nContoh: .buatkode BAGIBAGI 5 25jt 30 (atau 0 jika tanpa limit/uang)",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const created = await rpgExpansionService.createRedeemCode(
      context.chatJid,
      sender,
      rawCode,
      rewardLimit,
      parsedMoney,
      maxClaims,
      {
        funding: extras.includes("kas") ? "treasury" : "wallet",
        nonGlobalEvent: extras.includes("event"),
        isSuperOwner: context.role === "SUPER_OWNER",
      },
    );

    await context.reply(formatGroupRedeemCreatedReply(created));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat kode redeem."));
  }
}

export async function handleRedeem(
  context: CommandContext,
  deps: RedeemCommandDeps = {},
): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawCode = context.args[0];
  if (!rawCode) {
    await context.reply(uiUsage("TUKAR KODE REDEEM", ".redeem <kode>", [".redeem SULTAN2026"]));
    return;
  }

  const expansion = deps.expansionService ?? rpgExpansionService;
  const globalSvc = deps.globalService ?? globalRedeemService;

  try {
    const sender = await resolveSender(context);
    try {
      const res = await expansion.redeemCode(context.chatJid, sender, rawCode);
      await context.reply(formatGroupRedeemSuccessReply(tagOf(sender), res), {
        mentions: [sender],
      });
      return;
    } catch (err: unknown) {
      if (!(err instanceof AppUserError) || !err.message.includes("tidak ditemukan di grup ini")) {
        throw err;
      }
    }

    const candidateJids = getIdentityCandidateJids(sender, [
      context.senderUserJid,
      ...context.senderAltJids,
    ]);
    const globalRes = await globalSvc.redeemCode(context.chatJid, sender, rawCode, {
      candidateJids,
    });
    await context.reply(formatGlobalRedeemSuccessReply(tagOf(sender), globalRes), {
      mentions: [sender],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menukar kode redeem."));
  }
}

export async function handleListKode(
  context: CommandContext,
  deps: RedeemCommandDeps = {},
): Promise<void> {
  const expansion = deps.expansionService ?? rpgExpansionService;
  const globalSvc = deps.globalService ?? globalRedeemService;
  try {
    if (!context.isGroup) {
      if (isSuperOwner(context)) {
        await context.reply(formatGlobalCodeListReply(await globalSvc.listCodes(15)));
        return;
      }
      await context.reply("Perintah ini hanya bisa digunakan di dalam grup aktif.");
      return;
    }
    if (!(await ensureActiveGroup(context))) return;

    const sender = await resolveSender(context).catch(() => context.senderUserJid);
    const viewerCandidates = getIdentityCandidateJids(sender, [
      context.senderUserJid,
      ...context.senderAltJids,
    ]);
    const [groupList, globalList] = await Promise.all([
      expansion.listRedeemCodes(context.chatJid),
      globalSvc.listActiveCodesForGroup(context.chatJid),
    ]);
    if (groupList.length === 0 && globalList.length === 0) {
      await context.reply(
        "Belum ada kode redeem aktif di grup ini. Owner bisa membuatnya lewat .buatkode atau .koderedeem.",
      );
      return;
    }

    await context.reply(formatCombinedRedeemListReply(groupList, globalList, viewerCandidates));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar kode redeem."));
  }
}
